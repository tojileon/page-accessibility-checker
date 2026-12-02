#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { randomUUID } = require('node:crypto');
require('../../extension/audit-checks.js');
const scanChecks = globalThis.wcagChecks.filter(check => !check.optional);
const themeWorkflow =
  'For the Windows theme comparison (theme), use Compare Night sky in the toolbar.';
const practiceURL = 'http://localhost/account/settings';

const usage = `Usage:
  page-a11y checks
  page-a11y interact URL --workflow FILE.cjs [--headed] [--report FILE]
  page-a11y scan URL [--state NAME] [--checks ID,ID] [--prepare FILE.cjs] [--report FILE]
                     [--format text|json] [--fail-on fail|review]
  page-a11y practice [same options as scan]

Scans the prepared page in an isolated Chrome for Testing profile. All checks
listed by page-a11y checks run by default. ${themeWorkflow}
--prepare loads a trusted local CommonJS module exporting
an async function(page), after navigation. The report goes to stdout by default.
--format json writes the same results as data. --fail-on exits with code 2 after
writing the report when it has confirmed failures (fail) or failures or findings
that need review (review). Exit code 1 means the scan itself did not complete.
Use --headed for a visible browser. Set CHROME_BIN to select a Chrome for Testing executable.`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      headed: { type: 'boolean' },
      state: { type: 'string' },
      report: { type: 'string' },
      checks: { type: 'string' },
      prepare: { type: 'string' },
      workflow: { type: 'string' },
      format: { type: 'string' },
      'fail-on': { type: 'string' }
    }
  });
  const [command, input] = positionals;
  if (values.help || !command) return console.log(usage);
  if (command === 'checks' && positionals.length === 1 && !Object.keys(values).length) {
    console.error(themeWorkflow);
    return console.log(
      scanChecks.map(check => [check.id, check.label, check.criterion].join('\t')).join('\n')
    );
  }
  const practice = command === 'practice';
  const interactive = command === 'interact';
  if (
    !(
      (practice && positionals.length === 1) ||
      ((command === 'scan' || interactive) && positionals.length === 2)
    )
  )
    throw new Error(usage);
  if (
    interactive &&
    (!values.workflow ||
      values.checks !== undefined ||
      values.state !== undefined ||
      values.prepare !== undefined)
  )
    throw new Error(
      'Use interact URL --workflow FILE.cjs [--report FILE]. Configure the page and toolbar in the workflow.'
    );
  if (interactive && (values.format !== undefined || values['fail-on'] !== undefined))
    throw new Error('--format and --fail-on apply to scan and practice.');
  const format = values.format ?? 'text';
  if (!['text', 'json'].includes(format)) throw new Error('Use --format text or --format json.');
  const failOn = values['fail-on'];
  if (failOn !== undefined && !['fail', 'review'].includes(failOn))
    throw new Error('Use --fail-on fail or --fail-on review.');
  if (!interactive && values.workflow !== undefined)
    throw new Error('--workflow requires interact.');
  const workflow = interactive && require(path.resolve(values.workflow));
  if (interactive && typeof workflow !== 'function')
    throw new Error('--workflow must export a function({page, openToolbar}).');
  const url = new URL(practice ? practiceURL : input);
  if (!['http:', 'https:'].includes(url.protocol))
    throw new Error('Use an HTTP or HTTPS page URL.');
  const state = (values.state ?? 'Default state').trim();
  if (!state || state.length > 100) throw new Error('Specify a page state of 1 to 100 characters.');
  const ids =
    values.checks === undefined ? [] : [...new Set(values.checks.split(',').map(id => id.trim()))];
  if (ids.includes('theme')) throw new Error(themeWorkflow);
  if (ids.some(id => !scanChecks.some(check => check.id === id)))
    throw new Error('Unknown check. Run page-a11y checks for valid IDs.');
  const prepare = values.prepare === undefined ? null : require(path.resolve(values.prepare));
  if (values.prepare !== undefined && typeof prepare !== 'function')
    throw new Error('--prepare must export a function(page).');
  const destination = values.report === undefined ? null : path.resolve(values.report);
  if (destination) fs.accessSync(path.dirname(destination), fs.constants.W_OK);
  const { withBrowser, openPageToolbar, scanDocument } = require('../../scripts/agent-browser.cjs');
  const outcome = await withBrowser(
    async (browser, extension) => {
      const page = browser.contexts()[0].pages()[0];
      if (practice)
        await page.route(practiceURL, route =>
          route.fulfill({
            contentType: 'text/html',
            path: path.join(__dirname, 'practice.html')
          })
        );
      const response = await page.goto(url.href, { waitUntil: 'load' });
      if (response && !response.ok())
        console.error('Scanning HTTP ' + response.status() + ' response at ' + page.url());
      if (prepare) await prepare(page);
      const session = await browser.newBrowserCDPSession();
      const open = () => openPageToolbar(session, extension, page);
      try {
        if (interactive) {
          const result = await workflow({ page, openToolbar: open });
          if (typeof result !== 'string' || !result.trim())
            throw new Error('Return the observed result text from the workflow.');
          return { text: result };
        }
        return await scanDocument(open, page.url(), state, ids);
      } finally {
        await session.detach();
      }
    },
    undefined,
    { headed: values.headed }
  );
  const report = format === 'json' ? JSON.stringify(outcome.results, null, 2) + '\n' : outcome.text;
  if (!destination) process.stdout.write(report.endsWith('\n') ? report : report + '\n');
  else save(destination, report);
  const summary = outcome.results?.summary;
  const found = failOn && summary && (summary.fail || (failOn === 'review' && summary.review));
  if (found) {
    console.error(
      summary.fail +
        ' confirmed failures and ' +
        summary.review +
        ' findings needing review (--fail-on ' +
        failOn +
        ').'
    );
    process.exitCode = 2;
  }
}

function save(destination, report) {
  const temporary = destination + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, report, { flag: 'wx', mode: 0o600 });
    fs.renameSync(temporary, destination);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  console.log('Saved ' + destination);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
