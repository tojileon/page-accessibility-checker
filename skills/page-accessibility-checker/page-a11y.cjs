#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { randomUUID } = require('node:crypto');
const {
  validStatuses,
  parseList,
  validateReport,
  filterReport,
  formatSummary,
  formatFilteredText,
  diffReports,
  formatDiff
} = require('./report-tools.cjs');
require('../../extension/audit-checks.js');
const scanChecks = globalThis.wcagChecks.filter(check => !check.optional);
const themeWorkflow =
  'For the Windows theme comparison (theme), use Compare Night sky in the toolbar.';
const practiceURL = 'http://localhost/account/settings';

const usage = `Usage:
  page-a11y checks
  page-a11y interact URL --workflow FILE.cjs [--headed] [--report FILE]
  page-a11y scan URL [--state NAME] [--checks ID,ID] [--prepare FILE.cjs] [--report FILE]
                     [--format text|json|summary] [--status fail,review,untested]
                     [--fail-on fail|review]
  page-a11y practice [same options as scan]
  page-a11y summary FILE.json [--status fail,review,untested] [--checks ID,ID]
                              [--format summary|json|text] [--fail-on fail|review] [--report FILE]
  page-a11y diff BEFORE.json AFTER.json [--format text|json|summary] [--status fail,review,untested]
                                        [--fail-on regression|fail|review] [--report FILE]

Scans the prepared page in an isolated Chrome for Testing profile. All checks
listed by page-a11y checks run by default. ${themeWorkflow}
--prepare loads a trusted local CommonJS module exporting
an async function(page), after navigation. The report goes to stdout by default.
--format json writes structured data; --format summary writes a compact agent summary.
--status filters displayed findings (fail, review, untested). --fail-on exits with code 2
after writing output when thresholds fail (fail, review, or regression for diff).
Exit code 1 means the command did not complete.
Use --headed for a visible browser. Set CHROME_BIN to select a Chrome for Testing executable.`;

function readJsonFile(filePath, label) {
  const resolved = path.resolve(filePath);
  let raw;
  try {
    raw = fs.readFileSync(resolved, 'utf8');
  } catch (error) {
    throw new Error(`Cannot read ${label} (${filePath}): ${error.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid JSON in ${label} (${filePath}): ${error.message}`);
  }
}

function writeOutput(destination, content) {
  if (!destination) process.stdout.write(content.endsWith('\n') ? content : content + '\n');
  else save(destination, content);
}

function parseCheckIds(raw) {
  if (raw === undefined) return [];
  const ids = [...new Set(raw.split(',').map(id => id.trim()))];
  if (ids.includes('theme')) throw new Error(themeWorkflow);
  if (ids.some(id => !scanChecks.some(check => check.id === id)))
    throw new Error('Unknown check. Run page-a11y checks for valid IDs.');
  return ids;
}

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
      status: { type: 'string' },
      'fail-on': { type: 'string' }
    }
  });
  const [command, input, secondInput] = positionals;
  if (values.help || !command) return console.log(usage);
  if (command === 'checks' && positionals.length === 1 && !Object.keys(values).length) {
    console.error(themeWorkflow);
    return console.log(
      scanChecks.map(check => [check.id, check.label, check.criterion].join('\t')).join('\n')
    );
  }
  const destination = values.report === undefined ? null : path.resolve(values.report);
  if (destination) fs.accessSync(path.dirname(destination), fs.constants.W_OK);

  if (command === 'diff') {
    if (positionals.length !== 3) throw new Error(usage);
    if (
      values.checks !== undefined ||
      values.state !== undefined ||
      values.prepare !== undefined ||
      values.workflow !== undefined ||
      values.headed
    )
      throw new Error(
        'Use diff BEFORE.json AFTER.json [--format text|json|summary] [--status ...] [--fail-on regression|fail|review] [--report FILE].'
      );
    const format = values.format ?? 'text';
    if (!['text', 'json', 'summary'].includes(format))
      throw new Error('Use --format text, --format json or --format summary.');
    const failOn = values['fail-on'];
    if (failOn !== undefined && !['regression', 'fail', 'review'].includes(failOn))
      throw new Error('Use --fail-on regression, --fail-on fail or --fail-on review.');
    const statuses = parseList(values.status, validStatuses, '--status');
    const before = readJsonFile(input, 'baseline report');
    const after = readJsonFile(secondInput, 'updated report');
    const diff = diffReports(before, after, { statuses });
    const output =
      format === 'json'
        ? JSON.stringify(diff, null, 2) + '\n'
        : formatDiff(diff, format === 'summary');
    writeOutput(destination, output);
    const s = diff.summary;
    const triggered =
      (failOn === 'regression' && s.newFail > 0) ||
      (failOn === 'fail' && s.remainingFail > 0) ||
      (failOn === 'review' && s.remainingFail + s.remainingReview > 0);
    if (triggered) {
      console.error(
        `${s.newFail} new failures and ${s.remainingFail} remaining failures, ${s.remainingReview} remaining reviews (--fail-on ${failOn}).`
      );
      process.exitCode = 2;
    }
    return;
  }

  if (command === 'summary') {
    if (positionals.length !== 2) throw new Error(usage);
    if (
      values.state !== undefined ||
      values.prepare !== undefined ||
      values.workflow !== undefined ||
      values.headed
    )
      throw new Error(
        'Use summary FILE.json [--status ...] [--checks ...] [--format summary|json|text] [--fail-on fail|review] [--report FILE].'
      );
    const format = values.format ?? 'summary';
    if (!['text', 'json', 'summary'].includes(format))
      throw new Error('Use --format summary, --format json or --format text.');
    const failOn = values['fail-on'];
    if (failOn !== undefined && !['fail', 'review'].includes(failOn))
      throw new Error('Use --fail-on fail or --fail-on review.');
    const statuses = parseList(values.status, validStatuses, '--status');
    const ids = parseCheckIds(values.checks);
    const loaded = validateReport(readJsonFile(input, 'report'), 'report');
    const filtered = filterReport(loaded, { statuses, checks: ids });
    const output =
      format === 'json'
        ? JSON.stringify(filtered, null, 2) + '\n'
        : format === 'summary'
          ? formatSummary(filtered)
          : formatFilteredText(filtered);
    writeOutput(destination, output);
    const summary = loaded.summary;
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
    return;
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
      values.prepare !== undefined ||
      values.status !== undefined)
  )
    throw new Error(
      'Use interact URL --workflow FILE.cjs [--report FILE]. Configure the page and toolbar in the workflow.'
    );
  if (interactive && (values.format !== undefined || values['fail-on'] !== undefined))
    throw new Error('--format and --fail-on apply to scan and practice.');
  const format = values.format ?? 'text';
  if (!['text', 'json', 'summary'].includes(format))
    throw new Error('Use --format text, --format json or --format summary.');
  const failOn = values['fail-on'];
  if (failOn !== undefined && !['fail', 'review'].includes(failOn))
    throw new Error('Use --fail-on fail or --fail-on review.');
  const statuses = parseList(values.status, validStatuses, '--status');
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
  const ids = parseCheckIds(values.checks);
  const prepare = values.prepare === undefined ? null : require(path.resolve(values.prepare));
  if (values.prepare !== undefined && typeof prepare !== 'function')
    throw new Error('--prepare must export a function(page).');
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
  const filteredResults = outcome.results
    ? filterReport(outcome.results, { statuses })
    : outcome.results;
  const report = interactive
    ? outcome.text
    : format === 'json'
      ? JSON.stringify(filteredResults, null, 2) + '\n'
      : format === 'summary'
        ? formatSummary(filteredResults)
        : statuses.length
          ? formatFilteredText(filteredResults)
          : outcome.text;
  writeOutput(destination, report);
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
