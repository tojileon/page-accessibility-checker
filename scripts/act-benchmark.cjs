// Score the checker against the W3C ACT Rules test cases and compare with the
// recorded baseline in tests/act-baseline.json.
//
//   npm run benchmark:act              compare with the baseline; exit 1 on a regression
//   npm run benchmark:act -- --update  record the current outcomes as the baseline
//   --rules id,id                      only these ACT rules
//
// The test cases come from the w3c/wcag-act-rules repository at a pinned commit,
// checked out once into .cache/act-rules. Pages are served from that checkout,
// so runs need no network and give the same result each time.
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright-core');
const { identifyCases, semanticVerdict, spacingVerdict, verdictOf } = require('./act-scoring.cjs');
const scriptGroup = require('./script-group.cjs');
const { withBrowser, openPageToolbar, scanDocument } = require('./agent-browser.cjs');

const root = path.resolve(__dirname, '..');
const extension = path.join(root, 'extension');
const repository = 'https://github.com/w3c/wcag-act-rules.git';
// Change this commit, then run with --update, to benchmark newer test cases.
const commit = '4ce3d61b6f7b04cbf2df0082a3446e97248b9124';
const checkout = path.join(root, '.cache/act-rules');
const baselineFile = path.join(root, 'tests/act-baseline.json');
const base = 'https://www.w3.org/WAI/content-assets/wcag-act-rules/';

// ACT rule → the extension checks that test it, run inside the page.
const semantic = {
  '674b10': ['widget'],
  '5f99a7': ['widget'],
  kb1m8s: ['widget'],
  ff89c9: ['tree', 'widget'],
  bc4a75: ['tree', 'widget'],
  '6a7281': ['widget'],
  '5c01ea': ['widget'],
  '4e8ab6': ['widget'],
  '6cfa84': ['widget'],
  '307n5z': ['widget'],
  '2t702h': ['widget'],
  '73f2c2': ['input-purpose'],
  '97a4e1': ['button'],
  m6b1q3: ['button'],
  '59796f': ['button'],
  cf77f2: ['bypass'],
  oj04fd: ['focus'],
  de46e4: ['language'],
  bf051a: ['language'],
  b5c3f8: ['language'],
  '2779a5': ['title'],
  cae760: ['frame'],
  '23a2a8': ['image'],
  '8fc3b6': ['image'],
  '7d6734': ['image'],
  e086e5: ['field'],
  c487ae: ['link'],
  a25f45: ['table'],
  d0f69e: ['table'],
  ffd0e9: ['heading'],
  bc659a: ['timing'],
  bisz58: ['timing'],
  b4f0c3: ['zoom'],
  '0ssw9k': ['keyboard'],
  '2ee8b8': ['label-name']
};
// Text contrast runs through the real toolbar; text spacing through the manual tool.
const contrast = ['afw4f7'];
const spacing = ['24afc2', '78fd32', '9e45ec'];

const { values } = parseArgs({
  options: {
    update: { type: 'boolean' },
    verbose: { type: 'boolean' },
    rules: { type: 'string' }
  }
});
const only = values.rules?.split(',').map(r => r.trim());

const types = {
  '.html': 'text/html',
  '.xhtml': 'application/xhtml+xml',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
  '.pdf': 'application/pdf',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.vtt': 'text/vtt',
  '.woff2': 'font/woff2'
};
// w3.org declares UTF-8 for its text files. Without it, a page with no meta
// charset would be decoded as Windows-1252 and its symbols misread.
function contentType(file) {
  const type = types[path.extname(file).toLowerCase()] || 'application/octet-stream';
  return /^text\/|\/(json|xml|xhtml\+xml|svg\+xml|javascript)$/.test(type)
    ? type + '; charset=utf-8'
    : type;
}
const local = url =>
  path.join(checkout, 'content-assets', new URL(url).pathname.replace('/WAI/content-assets/', ''));

// A sparse, shallow checkout of only the test cases and their assets.
function prepare() {
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { stdio: 'ignore' });
  const head = () => {
    try {
      return execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], {
        encoding: 'utf8'
      }).trim();
    } catch {
      return '';
    }
  };
  if (head() === commit) return;
  if (!fs.existsSync(path.join(checkout, '.git'))) {
    console.log('Downloading the ACT test cases from ' + repository + ' (about 110 MB)…');
    fs.mkdirSync(checkout, { recursive: true });
    git('init', '--quiet');
    git('remote', 'add', 'origin', repository);
    git('sparse-checkout', 'set', 'content-assets/wcag-act-rules');
  }
  git('fetch', '--quiet', '--depth', '1', '--filter=blob:none', 'origin', commit);
  git('checkout', '--quiet', '--force', commit);
}

function testcases() {
  prepare();
  const file = path.join(checkout, 'content-assets/wcag-act-rules/testcases.json');
  return JSON.parse(fs.readFileSync(file, 'utf8')).testcases;
}

// Serve ACT pages and assets from the checkout. Block other hosts, and the main
// frame navigating away, as meta refresh test pages try to.
async function route(page) {
  let current = '';
  await page.route('**/*', async request => {
    const req = request.request();
    const url = req.url().split('#')[0];
    if (req.isNavigationRequest() && req.frame() === page.mainFrame() && url !== current)
      return request.abort();
    const file = url.startsWith(base) && local(url);
    if (!file || !fs.existsSync(file)) return request.abort();
    return request.fulfill({
      body: fs.readFileSync(file),
      contentType: contentType(file)
    });
  });
  return async url => {
    // Leave the previous page first, so its meta refresh cannot interrupt this one,
    // and allow no main-frame navigation once this page has loaded.
    current = '';
    await page.goto('about:blank');
    current = url;
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    current = '';
  };
}

const progress = (...parts) =>
  values.verbose && console.error(new Date().toISOString().slice(11, 19), ...parts);

async function runSemantic(cases) {
  const files = [
    'vendor/axe.min.js',
    'audit-axe.js',
    'results-shell.js',
    'language.js',
    'audit-checks.js',
    ...scriptGroup('auditPanel', extension),
    'audit-controls.js',
    'audit-fields.js',
    'audit-structure.js',
    'audit-focus.js',
    'audit-content.js'
  ].map(file => fs.readFileSync(path.join(extension, file), 'utf8'));
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  const results = new Map();
  let next = 0;
  async function worker() {
    while (next < cases.length) {
      const t = cases[next++];
      // A fresh page per case, so no page's timers or navigation reach the next.
      const page = await browser.newPage();
      const open = await route(page);
      try {
        // Keep the original meta elements intact, including instant redirects.
        // Cancel navigation before Chrome discards the fixture document.
        if (semantic[t.ruleId].includes('timing'))
          await page.addInitScript(() => {
            if (location.protocol === 'https:')
              navigation.addEventListener('navigate', event => event.preventDefault());
          });
        await open(t.url);
        for (const source of files) await page.evaluate(src => (0, eval)(src), source);
        const findings = await page.evaluate(async ids => {
          const audit = globalThis.wcagAudit;
          audit.begin(ids, 'ACT');
          await audit.semantic(ids);
          // Score the scan itself. Standalone XML/SVG documents cannot host
          // the HTML panel, which is tested separately in the toolbar suite.
          audit.finish(ids, 'ACT', { display: false });
          return audit
            .snapshot()
            .states[0].checks.flatMap(c =>
              c.findings.map(f => ({ rule: f.rule, status: f.status }))
            );
        }, semantic[t.ruleId]);
        progress(
          t.ruleId,
          t.testcaseTitle,
          findings.filter(f => f.status !== 'pass')
        );
        results.set(t.caseKey, semanticVerdict(t.ruleId, findings));
      } catch (error) {
        failures.push(t.ruleId + ' ' + t.testcaseTitle + ': ' + error.message.split('\n')[0]);
        results.set(t.caseKey, 'error');
      } finally {
        await page.close();
      }
    }
  }
  try {
    await Promise.all(Array.from({ length: 6 }, worker));
  } finally {
    await browser.close();
  }
  return results;
}

async function runContrast(cases) {
  const results = new Map();
  if (!cases.length) return results;
  await withBrowser(async (browser, extensionPath) => {
    const page = browser.contexts()[0].pages()[0];
    const open = await route(page);
    const session = await browser.newBrowserCDPSession();
    try {
      for (const t of cases) {
        try {
          progress('contrast', t.testcaseTitle, 'open');
          await open(t.url);
          progress('contrast', t.testcaseTitle, 'scan');
          const toolbar = () => openPageToolbar(session, extensionPath, page);
          const { results: data } = await scanDocument(toolbar, page.url(), 'ACT', ['text']);
          results.set(t.caseKey, verdictOf(data.findings));
        } catch (error) {
          failures.push(t.ruleId + ' ' + t.testcaseTitle + ': ' + error.message.split('\n')[0]);
          results.set(t.caseKey, 'error');
        }
      }
    } finally {
      await session.detach();
    }
  });
  return results;
}

// The manual tool reports potential loss or incomplete coverage for human review.
async function runSpacing(cases) {
  const source = fs.readFileSync(path.join(extension, 'audit-guided.js'), 'utf8');
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  const results = new Map();
  try {
    for (const t of cases) {
      const page = await browser.newPage();
      const open = await route(page);
      try {
        await open(t.url);
        await page.evaluate(src => (0, eval)(src), source);
        const sample = await page.evaluate(() =>
          globalThis.wcagGuided.sampleSpacing(el => el.localName)
        );
        results.set(t.caseKey, spacingVerdict(sample));
      } catch (error) {
        failures.push(t.ruleId + ' ' + t.testcaseTitle + ': ' + error.message.split('\n')[0]);
        results.set(t.caseKey, 'error');
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  return results;
}

// How a verdict compares with ACT's expected result. Higher is better.
function outcome(expected, verdict) {
  if (verdict === 'error') return 'skipped';
  if (expected === 'failed') return { fail: 'caught', review: 'review', pass: 'missed' }[verdict];
  return { pass: 'pass', review: 'noise', fail: 'false-fail' }[verdict];
}
// Why cases were skipped, shown after the summary.
const failures = [];
const rank = { caught: 2, review: 1, missed: 0, pass: 2, noise: 1, 'false-fail': 0 };

async function main() {
  const supported = identifyCases(
    testcases().filter(
      t => semantic[t.ruleId] || contrast.includes(t.ruleId) || spacing.includes(t.ruleId)
    )
  );
  const all = supported.filter(t => !only || only.includes(t.ruleId));
  const verdicts = new Map([
    ...(await runSemantic(all.filter(t => semantic[t.ruleId]))),
    ...(await runContrast(all.filter(t => contrast.includes(t.ruleId)))),
    ...(await runSpacing(all.filter(t => spacing.includes(t.ruleId))))
  ]);
  const current = Object.fromEntries(
    all.map(t => [
      t.caseKey,
      {
        rule: t.ruleId,
        title: t.testcaseTitle,
        expected: t.expected,
        outcome: outcome(t.expected, verdicts.get(t.caseKey))
      }
    ])
  );

  // Summary per rule.
  const rules = new Map();
  for (const t of all) {
    const key = t.ruleId + ' ' + t.ruleName;
    if (!rules.has(key)) rules.set(key, {});
    const counts = rules.get(key);
    const o = current[t.caseKey].outcome;
    counts[o] = (counts[o] || 0) + 1;
  }
  const columns = ['caught', 'review', 'missed', 'pass', 'noise', 'false-fail', 'skipped'];
  console.log(['rule'.padEnd(58), ...columns.map(c => c.padStart(10))].join(''));
  const totals = {};
  for (const [rule, counts] of [...rules].sort()) {
    console.log(
      [
        rule.slice(0, 57).padEnd(58),
        ...columns.map(c => String(counts[c] || '').padStart(10))
      ].join('')
    );
    for (const c of columns) totals[c] = (totals[c] || 0) + (counts[c] || 0);
  }
  console.log(
    ['Total'.padEnd(58), ...columns.map(c => String(totals[c] || 0).padStart(10))].join('')
  );

  const skipped = Object.values(current).filter(c => c.outcome === 'skipped').length;
  if (failures.length) {
    // Group the reasons, without the rule and example, so the causes are visible.
    const reasons = new Map();
    for (const failure of failures) {
      const reason = failure.replace(/^\S+ [^:]+: /, '').slice(0, 110);
      reasons.set(reason, (reasons.get(reason) || 0) + 1);
    }
    console.log(
      '\nCases skipped because they could not run:\n' +
        [...reasons]
          .sort((a, b) => b[1] - a[1])
          .map(([reason, count]) => '  ' + count + ' × ' + reason)
          .join('\n')
    );
  }
  if (skipped === all.length) throw new Error('No test case could be loaded.');

  if (!values.update && !fs.existsSync(baselineFile))
    throw new Error('No baseline. Run with --update first.');
  const baseline = fs.existsSync(baselineFile)
    ? JSON.parse(fs.readFileSync(baselineFile, 'utf8')).cases
    : {};
  // A previously unique fixture can become shared when the pinned corpus changes.
  for (const t of supported) {
    if (t.caseKey !== t.testcaseId && baseline[t.testcaseId]?.rule === t.ruleId) {
      baseline[t.caseKey] = baseline[t.testcaseId];
      delete baseline[t.testcaseId];
    }
  }
  if (values.update) {
    const cases = { ...baseline };
    // Keep the recorded outcome of a case that could not be loaded this time.
    for (const [id, c] of Object.entries(current))
      if (c.outcome !== 'skipped' || !cases[id]) cases[id] = c;
    const sorted = Object.fromEntries(
      Object.entries(cases).sort(([a, x], [b, y]) =>
        (x.rule + x.title + a).localeCompare(y.rule + y.title + b)
      )
    );
    fs.writeFileSync(
      baselineFile,
      JSON.stringify({ source: repository + ' ' + commit, cases: sorted }, null, 2) + '\n'
    );
    console.log(
      '\nRecorded ' + Object.keys(sorted).length + ' outcomes in tests/act-baseline.json.'
    );
    return;
  }

  const worse = [];
  const better = [];
  const unrecorded = [];
  for (const [id, c] of Object.entries(current)) {
    const was = baseline[id];
    if (c.outcome === 'skipped') {
      if (was && was.outcome !== 'skipped') worse.push([c, was]);
      continue;
    }
    if (!was || was.outcome === 'skipped') unrecorded.push(c);
    else if (rank[c.outcome] < rank[was.outcome]) worse.push([c, was]);
    else if (rank[c.outcome] > rank[was.outcome]) better.push([c, was]);
  }
  const line = ([c, was]) => '  ' + c.rule + ' ' + c.title + ': ' + was.outcome + ' → ' + c.outcome;
  if (better.length)
    console.log('\nImproved (record with --update):\n' + better.map(line).join('\n'));
  if (unrecorded.length)
    console.log(
      '\n' +
        unrecorded.length +
        ' cases are not in the baseline yet, such as ' +
        unrecorded
          .slice(0, 5)
          .map(c => c.rule + ' ' + c.title + ' (' + c.outcome + ')')
          .join(', ') +
        '. Record them with --update.'
    );
  if (worse.length) {
    console.log('\nRegressions:\n' + worse.map(line).join('\n'));
    process.exitCode = 1;
  } else console.log('\nNo regressions against the baseline.');
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
