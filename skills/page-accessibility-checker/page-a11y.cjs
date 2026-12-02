#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { parseArgs } = require('node:util');
const { randomUUID } = require('node:crypto');
const {
  validStatuses,
  parseList,
  parseViewport,
  parseHeaders,
  parseStandard,
  validateReport,
  filterReport,
  formatSummary,
  formatFilteredText,
  diffReports,
  formatDiff,
  formatBatch
} = require('./report-tools.cjs');
const { explainReport, formatExplainMarkdown } = require('./explain-report.cjs');
require('../../extension/audit-checks.js');
const scanChecks = globalThis.wcagChecks.filter(check => !check.optional);
const themeWorkflow =
  'For the Windows theme comparison (theme), use Compare Night sky in the toolbar.';
const practiceURL = 'http://localhost/account/settings';
const defaultViewport = { width: 1280, height: 720 };

const usage = `Usage:
  page-a11y checks
  page-a11y login URL [--save-auth FILE.json] [--profile-dir DIR] [--wait-for SELECTOR] [--timeout SECONDS]
  page-a11y interact URL --workflow FILE.cjs [--storage-state FILE.json] [--profile-dir DIR]
                         [--headed] [--report FILE]
  page-a11y scan URL [--state NAME] [--checks ID,ID] [--prepare FILE.cjs] [--report FILE]
                     [--viewport WIDTHxHEIGHT] [--standard aa|aaa] [--no-reuse]
                     [--wait-for SELECTOR] [--header "Name: Value"]
                     [--storage-state FILE.json] [--profile-dir DIR]
                     [--format text|json|summary] [--status fail,review,untested]
                     [--fail-on fail|review] [--headed]
  page-a11y practice [same options as scan]
  page-a11y batch CONFIG.json [--storage-state FILE.json] [--profile-dir DIR]
                              [--format summary|json|text] [--status fail,review,untested]
                              [--fail-on fail|review] [--report FILE] [--headed]
  page-a11y summary FILE.json [--status fail,review,untested] [--checks ID,ID]
                              [--format summary|json|text] [--fail-on fail|review] [--report FILE]
  page-a11y explain FILE.json [--status fail,review,untested] [--checks ID,ID]
                              [--format markdown|json] [--report FILE]
  page-a11y diff BEFORE.json AFTER.json [--format text|json|summary] [--status fail,review,untested]
                                        [--fail-on regression|fail|review] [--report FILE]
  page-a11y mcp [--allow-prepare]

Scans the prepared page in an isolated Chrome for Testing profile (or a dedicated
--profile-dir). All checks listed by page-a11y checks run by default. ${themeWorkflow}
login opens a visible browser so you can sign in (including SSO/2FA) and save cookies
and localStorage (--save-auth) or persist a dedicated test profile (--profile-dir).
--storage-state loads a saved Playwright storageState JSON file before navigation.
--prepare loads a trusted local CommonJS module exporting an async function(page).
--viewport sets the browser viewport (e.g. 375x812). --standard selects AA or AAA
contrast thresholds. --no-reuse measures every contrast occurrence separately.
--wait-for waits for a visible selector before preparing/scanning. --header adds
an HTTP request header (repeatable). batch runs multiple targets in one browser.
mcp starts a local stdio MCP server for AI clients (Antigravity, Claude, Cursor, Codex).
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
  if (raw === undefined || raw === null) return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(',');
  const ids = [...new Set(list.map(id => String(id).trim()).filter(Boolean))];
  if (ids.includes('theme')) throw new Error(themeWorkflow);
  if (ids.some(id => !scanChecks.some(check => check.id === id)))
    throw new Error('Unknown check. Run page-a11y checks for valid IDs.');
  return ids;
}

function loadPrepare(filePath, baseDir = process.cwd()) {
  if (filePath === undefined || filePath === null) return null;
  const fn = require(path.resolve(baseDir, filePath));
  if (typeof fn !== 'function') throw new Error('--prepare must export a function(page).');
  return fn;
}

function normalizeBatchTargets(raw, baseDir = process.cwd(), { validateReportPath = null } = {}) {
  const defaults = Array.isArray(raw) ? {} : raw?.defaults || {};
  const list = Array.isArray(raw) ? raw : raw?.targets;
  if (!Array.isArray(list) || !list.length)
    throw new Error('Batch config must be a non-empty array or an object with a targets array.');
  const defaultHeaders = parseHeaders(defaults.headers);
  return list.map((item, index) => {
    if (!item || typeof item !== 'object')
      throw new Error(`Batch target #${index + 1} must be an object.`);
    const practice = Boolean(item.practice);
    const url = new URL(practice ? practiceURL : item.url);
    if (!['http:', 'https:'].includes(url.protocol))
      throw new Error(`Batch target #${index + 1}: use an HTTP or HTTPS page URL.`);
    const state = String(item.state ?? defaults.state ?? `Target ${index + 1}`).trim();
    if (!state || state.length > 100)
      throw new Error(`Batch target #${index + 1}: specify a page state of 1 to 100 characters.`);
    const ids = parseCheckIds(item.checks !== undefined ? item.checks : defaults.checks);
    const standard = parseStandard(item.standard !== undefined ? item.standard : defaults.standard);
    const reuse = item.reuse !== undefined ? Boolean(item.reuse) : defaults.reuse !== false;
    const viewport = parseViewport(item.viewport !== undefined ? item.viewport : defaults.viewport);
    const waitFor = item.waitFor ?? defaults.waitFor ?? null;
    if (waitFor !== null && (typeof waitFor !== 'string' || !waitFor.trim()))
      throw new Error(`Batch target #${index + 1}: waitFor must be a non-empty selector string.`);
    const headers = { ...defaultHeaders, ...parseHeaders(item.headers) };
    const prepare = loadPrepare(
      item.prepare !== undefined ? item.prepare : defaults.prepare,
      baseDir
    );
    const reportTarget = item.report ?? item.reportPath ?? null;
    let reportPath = null;
    if (reportTarget) {
      reportPath = validateReportPath
        ? validateReportPath(reportTarget)
        : path.resolve(baseDir, reportTarget);
      if (!validateReportPath) fs.accessSync(path.dirname(reportPath), fs.constants.W_OK);
    }
    return {
      url,
      practice,
      state,
      ids,
      standard,
      reuse,
      viewport,
      waitFor,
      headers,
      prepare,
      reportPath
    };
  });
}

function loadStorageState(filePath, baseDir = process.cwd()) {
  if (filePath === undefined || filePath === null) return null;
  const resolved = path.resolve(baseDir, filePath);
  const data = readJsonFile(resolved, 'storage state');
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new Error('Invalid storage state: expected a Playwright storageState JSON object.');
  if (data.cookies !== undefined && !Array.isArray(data.cookies))
    throw new Error('Invalid storage state: cookies must be an array.');
  if (data.origins !== undefined && !Array.isArray(data.origins))
    throw new Error('Invalid storage state: origins must be an array.');
  return data;
}

function parseBatchConfig(configPath) {
  const resolved = path.resolve(configPath);
  const configDir = path.dirname(resolved);
  const raw = readJsonFile(resolved, 'batch config');
  const defaults = Array.isArray(raw) ? {} : raw?.defaults || {};
  const storageStatePath = Array.isArray(raw)
    ? null
    : (raw?.storageState ?? defaults.storageState ?? null);
  const profileDirPath = Array.isArray(raw)
    ? null
    : (raw?.profileDir ?? defaults.profileDir ?? null);
  return {
    targets: normalizeBatchTargets(raw, configDir),
    storageState: storageStatePath ? loadStorageState(storageStatePath, configDir) : null,
    profileDir: profileDirPath ? path.resolve(configDir, profileDirPath) : null
  };
}

async function runTarget(browser, extension, page, spec, { reset = false } = {}) {
  const { openPageToolbar, scanDocument } = require('../../scripts/agent-browser.cjs');
  const size = spec.viewport || defaultViewport;
  await page.setViewportSize({ width: size.width, height: size.height });
  // Scope custom headers strictly to the target's origin so credentials (Authorization,
  // Cookie, API keys) are never leaked to third-party subresources or cross-origin redirects.
  const headerEntries = Object.entries(spec.headers || {});
  let headerRoute = null;
  let practiceRoute = null;
  if (headerEntries.length) {
    const allowedOrigin = spec.url.origin;
    headerRoute = async route => {
      const request = route.request();
      let reqOrigin = null;
      try {
        reqOrigin = new URL(request.url()).origin;
      } catch {}
      if (reqOrigin !== allowedOrigin) return route.continue();
      const merged = { ...request.headers() };
      for (const [name, value] of headerEntries) merged[name.toLowerCase()] = value;
      await route.continue({ headers: merged });
    };
    await page.route('**/*', headerRoute);
  }
  if (spec.practice) {
    practiceRoute = route =>
      route.fulfill({
        contentType: 'text/html',
        path: path.join(__dirname, 'practice.html')
      });
    await page.route(practiceURL, practiceRoute);
  }
  try {
    const response = await page.goto(spec.url.href, { waitUntil: 'load' });
    if (response && !response.ok())
      console.error('Scanning HTTP ' + response.status() + ' response at ' + page.url());
    if (spec.waitFor)
      await page.waitForSelector(spec.waitFor, { state: 'visible', timeout: 15000 });
    if (spec.prepare) await spec.prepare(page);
    const session = await browser.newBrowserCDPSession();
    const open = () => openPageToolbar(session, extension, page);
    try {
      return await scanDocument(open, page.url(), spec.state, spec.ids, {
        standard: spec.standard,
        reuse: spec.reuse,
        reset
      });
    } finally {
      await session.detach();
    }
  } finally {
    if (practiceRoute) await page.unroute(practiceURL, practiceRoute).catch(() => {});
    if (headerRoute) await page.unroute('**/*', headerRoute).catch(() => {});
  }
}

async function runBatch({
  targets,
  storageState = null,
  profileDir = null,
  headed = false,
  statuses = [],
  format = 'summary',
  saveMode = false
}) {
  const {
    withBrowser,
    applyStorageCookies,
    applyOriginStorage
  } = require('../../scripts/agent-browser.cjs');
  const rawTexts = [];
  const unfilteredSummaries = [];
  const results = await withBrowser(
    async (browser, extension) => {
      const context = browser.contexts()[0];
      let page = context.pages()[0] || (await context.newPage());
      if (storageState) await applyStorageCookies(context, storageState);
      const hasOriginStorage = Boolean(storageState?.origins?.length);
      let appliedOrigin = null;
      const items = [];
      for (let i = 0; i < targets.length; i++) {
        const spec = targets[i];
        if (hasOriginStorage && spec.url.origin !== appliedOrigin) {
          if (i > 0) {
            const nextPage = await context.newPage();
            await page.close();
            page = nextPage;
          }
          await applyOriginStorage(page, storageState, spec.url.origin);
          appliedOrigin = spec.url.origin;
        } else if (i > 0) {
          await page.goto('about:blank');
        }
        const viewportLabel =
          (spec.viewport || defaultViewport).label ||
          `${defaultViewport.width}x${defaultViewport.height}`;
        try {
          const outcome = await runTarget(browser, extension, page, spec, { reset: i > 0 });
          const filtered = filterReport(outcome.results, { statuses });
          rawTexts.push(statuses.length ? formatFilteredText(filtered) : outcome.text);
          unfilteredSummaries.push(outcome.results.summary);
          if (spec.reportPath) {
            // Always persist full unfiltered results@1 for .json so diff works reliably.
            const targetContent = spec.reportPath.endsWith('.json')
              ? JSON.stringify(outcome.results, null, 2) + '\n'
              : format === 'summary'
                ? formatSummary(filtered)
                : statuses.length
                  ? formatFilteredText(filtered)
                  : outcome.text;
            save(spec.reportPath, targetContent, saveMode);
          }
          items.push({
            index: i,
            url: outcome.results.url,
            pageState: spec.state,
            viewport: viewportLabel,
            standard: spec.standard,
            reuse: spec.reuse,
            report: filtered
          });
        } catch (error) {
          rawTexts.push('');
          unfilteredSummaries.push(null);
          items.push({
            index: i,
            url: spec.url.href,
            pageState: spec.state,
            viewport: viewportLabel,
            standard: spec.standard,
            reuse: spec.reuse,
            error: error.message
          });
        }
      }
      return items;
    },
    undefined,
    { headed, profileDir }
  );
  const summary = {
    targets: results.length,
    failedTargets: unfilteredSummaries.filter(s => s?.fail > 0).length,
    errors: results.filter(r => Boolean(r.error)).length,
    fail: unfilteredSummaries.reduce((sum, s) => sum + (s?.fail || 0), 0),
    review: unfilteredSummaries.reduce((sum, s) => sum + (s?.review || 0), 0),
    untested: unfilteredSummaries.reduce((sum, s) => sum + (s?.untested || 0), 0)
  };
  const batch = {
    schema: 'page-accessibility-checker/batch@1',
    ...(statuses.length ? { filter: { status: statuses } } : {}),
    summary,
    results
  };
  return { batch, rawTexts };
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
      viewport: { type: 'string' },
      standard: { type: 'string' },
      'no-reuse': { type: 'boolean' },
      'wait-for': { type: 'string' },
      header: { type: 'string', multiple: true },
      'storage-state': { type: 'string' },
      'profile-dir': { type: 'string' },
      'save-auth': { type: 'string' },
      timeout: { type: 'string' },
      headless: { type: 'boolean' },
      'allow-prepare': { type: 'boolean' },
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
  if (command === 'mcp') {
    const allowedKeys = Object.keys(values).filter(k => k !== 'allow-prepare');
    if (positionals.length !== 1 || allowedKeys.length)
      throw new Error('Use page-a11y mcp [--allow-prepare] (communicates over stdio).');
    return require('./mcp-server.cjs').startServer({
      allowPrepare: Boolean(values['allow-prepare'])
    });
  }
  if (values['allow-prepare']) throw new Error('--allow-prepare applies only to mcp.');
  const hasLoginOnlyFlags =
    values['save-auth'] !== undefined || values.timeout !== undefined || Boolean(values.headless);
  const hasAuthFlags = values['storage-state'] !== undefined || values['profile-dir'] !== undefined;

  if (command === 'login') {
    if (positionals.length !== 2) throw new Error(usage);
    if (
      values.checks !== undefined ||
      values.state !== undefined ||
      values.prepare !== undefined ||
      values.workflow !== undefined ||
      values.report !== undefined ||
      values.format !== undefined ||
      values.status !== undefined ||
      values['fail-on'] !== undefined ||
      values.viewport !== undefined ||
      values.standard !== undefined ||
      values['no-reuse'] ||
      Boolean(values.header?.length) ||
      values['storage-state'] !== undefined
    )
      throw new Error(
        'Use login URL [--save-auth FILE.json] [--profile-dir DIR] [--wait-for SELECTOR] [--timeout SECONDS].'
      );
    const url = new URL(input);
    if (!['http:', 'https:'].includes(url.protocol))
      throw new Error('Use an HTTP or HTTPS page URL.');
    const saveAuthPath =
      values['save-auth'] === undefined ? null : path.resolve(values['save-auth']);
    const profileDir =
      values['profile-dir'] === undefined ? null : path.resolve(values['profile-dir']);
    if (!saveAuthPath && !profileDir)
      throw new Error('Specify --save-auth FILE.json, --profile-dir DIR, or both.');
    if (saveAuthPath) fs.accessSync(path.dirname(saveAuthPath), fs.constants.W_OK);
    const waitFor = values['wait-for'] ?? null;
    if (waitFor !== null && !waitFor.trim())
      throw new Error('Specify a non-empty CSS selector for --wait-for.');
    const timeoutSeconds = values.timeout === undefined ? 300 : Number(values.timeout);
    if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0)
      throw new Error('Specify a positive number of seconds for --timeout.');
    const timeoutMs = Math.round(timeoutSeconds * 1000);
    const { withBrowser } = require('../../scripts/agent-browser.cjs');
    let saved = false;
    await withBrowser(
      async browser => {
        const context = browser.contexts()[0];
        const page = context.pages()[0] || (await context.newPage());
        await page.goto(url.href, { waitUntil: 'load' });
        if (waitFor) {
          await page.waitForSelector(waitFor, { state: 'visible', timeout: timeoutMs });
        } else {
          console.error(
            `Browser opened at ${url.href}. Sign in, then press Enter here to save your session.`
          );
          const outcome = await new Promise((resolve, reject) => {
            const rl = readline.createInterface({ input: process.stdin });
            const timer = setTimeout(() => {
              cleanup();
              reject(new Error(`Timed out after ${timeoutSeconds}s waiting for login.`));
            }, timeoutMs);
            const onDisconnect = () => {
              cleanup();
              resolve('disconnected');
            };
            const onLine = () => {
              cleanup();
              resolve('confirmed');
            };
            function cleanup() {
              clearTimeout(timer);
              browser.off('disconnected', onDisconnect);
              rl.off('line', onLine);
              rl.close();
            }
            browser.once('disconnected', onDisconnect);
            rl.once('line', onLine);
          });
          if (outcome === 'disconnected') {
            if (saveAuthPath) {
              throw new Error(
                'Browser closed before auth state could be saved. Press Enter in the terminal while the browser is still open.'
              );
            }
            return;
          }
        }
        if (saveAuthPath) {
          const storage = await context.storageState();
          save(saveAuthPath, JSON.stringify(storage, null, 2) + '\n');
          console.error('Keep auth files private and out of Git.');
          saved = true;
        }
      },
      undefined,
      { headed: !values.headless, profileDir }
    );
    if (profileDir) console.log('Saved profile ' + profileDir);
    if (!saved && !profileDir) throw new Error('Login session was not saved.');
    return;
  }

  if (hasLoginOnlyFlags)
    throw new Error('--save-auth, --timeout and --headless apply only to login.');
  const destination = values.report === undefined ? null : path.resolve(values.report);
  if (destination) fs.accessSync(path.dirname(destination), fs.constants.W_OK);
  const hasScanOnlyFlags =
    values.viewport !== undefined ||
    values.standard !== undefined ||
    values['no-reuse'] ||
    values['wait-for'] !== undefined ||
    Boolean(values.header?.length);

  if (command === 'diff') {
    if (positionals.length !== 3) throw new Error(usage);
    if (
      values.checks !== undefined ||
      values.state !== undefined ||
      values.prepare !== undefined ||
      values.workflow !== undefined ||
      values.headed ||
      hasAuthFlags ||
      hasScanOnlyFlags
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
      values.headed ||
      hasAuthFlags ||
      hasScanOnlyFlags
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

  if (command === 'explain') {
    if (positionals.length !== 2) throw new Error(usage);
    if (
      values.state !== undefined ||
      values.prepare !== undefined ||
      values.workflow !== undefined ||
      values.headed ||
      values['fail-on'] !== undefined ||
      hasAuthFlags ||
      hasScanOnlyFlags
    )
      throw new Error(
        'Use explain FILE.json [--status ...] [--checks ...] [--format markdown|json] [--report FILE].'
      );
    const format = values.format ?? 'markdown';
    if (!['markdown', 'json'].includes(format))
      throw new Error('Use --format markdown or --format json.');
    const statuses = parseList(values.status, validStatuses, '--status');
    const ids = parseCheckIds(values.checks);
    const loaded = readJsonFile(input, 'report');
    const explained = explainReport(loaded, { statuses, checks: ids });
    const output =
      format === 'json'
        ? JSON.stringify(explained, null, 2) + '\n'
        : formatExplainMarkdown(explained);
    writeOutput(destination, output);
    return;
  }

  if (command === 'batch') {
    if (positionals.length !== 2) throw new Error(usage);
    if (
      values.checks !== undefined ||
      values.state !== undefined ||
      values.prepare !== undefined ||
      values.workflow !== undefined ||
      hasScanOnlyFlags
    )
      throw new Error(
        'Use batch CONFIG.json [--format summary|json|text] [--status ...] [--fail-on fail|review] [--report FILE] [--headed]. Configure targets inside CONFIG.json.'
      );
    const format = values.format ?? 'summary';
    if (!['text', 'json', 'summary'].includes(format))
      throw new Error('Use --format summary, --format json or --format text.');
    const failOn = values['fail-on'];
    if (failOn !== undefined && !['fail', 'review'].includes(failOn))
      throw new Error('Use --fail-on fail or --fail-on review.');
    const statuses = parseList(values.status, validStatuses, '--status');
    const config = parseBatchConfig(input);
    const targets = config.targets;
    const storageState =
      values['storage-state'] !== undefined
        ? loadStorageState(values['storage-state'])
        : config.storageState;
    const profileDir =
      values['profile-dir'] !== undefined ? path.resolve(values['profile-dir']) : config.profileDir;
    const { batch, rawTexts } = await runBatch({
      targets,
      storageState,
      profileDir,
      headed: values.headed,
      statuses,
      format,
      saveMode: !destination
    });
    const { summary } = batch;
    const output =
      format === 'json'
        ? JSON.stringify(batch, null, 2) + '\n'
        : formatBatch(batch, format, rawTexts);
    writeOutput(destination, output);
    if (summary.errors > 0) {
      console.error(`${summary.errors} of ${summary.targets} batch targets did not complete.`);
      process.exitCode = 1;
    } else if (failOn && (summary.fail || (failOn === 'review' && summary.review))) {
      console.error(
        `${summary.fail} confirmed failures and ${summary.review} findings needing review across ${summary.targets} targets (--fail-on ${failOn}).`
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
      values.status !== undefined ||
      hasScanOnlyFlags)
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
  const viewport = parseViewport(values.viewport);
  const standard = parseStandard(values.standard);
  const reuse = !values['no-reuse'];
  const waitFor = values['wait-for'] ?? null;
  if (waitFor !== null && !waitFor.trim())
    throw new Error('Specify a non-empty CSS selector for --wait-for.');
  const headers = parseHeaders(values.header);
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
  const prepare = loadPrepare(values.prepare);
  const storageState = loadStorageState(values['storage-state']);
  const profileDir =
    values['profile-dir'] === undefined ? null : path.resolve(values['profile-dir']);
  const {
    withBrowser,
    openPageToolbar,
    applyStorageState
  } = require('../../scripts/agent-browser.cjs');
  const outcome = await withBrowser(
    async (browser, extension) => {
      const context = browser.contexts()[0];
      const page = context.pages()[0] || (await context.newPage());
      if (storageState) await applyStorageState(context, page, storageState, url.origin);
      if (interactive) {
        const response = await page.goto(url.href, { waitUntil: 'load' });
        if (response && !response.ok())
          console.error('Scanning HTTP ' + response.status() + ' response at ' + page.url());
        const session = await browser.newBrowserCDPSession();
        const open = () => openPageToolbar(session, extension, page);
        try {
          const result = await workflow({ page, openToolbar: open });
          if (typeof result !== 'string' || !result.trim())
            throw new Error('Return the observed result text from the workflow.');
          return { text: result };
        } finally {
          await session.detach();
        }
      }
      return await runTarget(browser, extension, page, {
        url,
        practice,
        state,
        ids,
        standard,
        reuse,
        viewport,
        waitFor,
        headers,
        prepare
      });
    },
    undefined,
    { headed: values.headed, profileDir }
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

function save(destination, report, toStderr = false) {
  const temporary = destination + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, report, { flag: 'wx', mode: 0o600 });
    fs.renameSync(temporary, destination);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  if (toStderr !== 'silent') (toStderr ? console.error : console.log)('Saved ' + destination);
}

module.exports = {
  scanChecks,
  themeWorkflow,
  practiceURL,
  defaultViewport,
  readJsonFile,
  parseCheckIds,
  loadPrepare,
  loadStorageState,
  normalizeBatchTargets,
  runTarget,
  runBatch,
  save
};

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
