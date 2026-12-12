// Opt-in live W3C Before and After Demonstration benchmark. Uses an isolated
// Chrome profile and the extension's actual toolbar and Copy report menu.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser, openPageToolbar, scanDocument } = require('./agent-browser.cjs');
const extension = path.resolve(process.argv[2] || 'extension');
const output = path.resolve(process.argv[3] || '.cache/w3c-bad');
const origin = 'https://www.w3.org';
const sizes = [
  [1280, 800],
  [756, 413]
];
// Regression sentinels for the public pages. Count evidence locations so
// collapsing repeated issues cannot conceal a lost detection.
const examples = {
  home: { image: 33, link: 7, field: 1, text: 2 },
  news: { image: 39, link: 4, field: 1 },
  tickets: { image: 26, link: 4, field: 1, text: 8 },
  survey: { image: 24, link: 4, field: 13 },
  template: { image: 28, link: 4, field: 1, text: 2 }
};

function save(file, value) {
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
}

async function resize(page, width, height) {
  const cdp = await page.context().newCDPSession(page);
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  try {
    for (let i = 0; i < 4; i++) {
      const [w, h] = await page.evaluate(() => [innerWidth, innerHeight]);
      if (width === w && height === h) return;
      const { bounds } = await cdp.send('Browser.getWindowBounds', { windowId });
      await cdp.send('Browser.setWindowBounds', {
        windowId,
        bounds: { width: bounds.width + width - w, height: bounds.height + height - h }
      });
      await page.evaluate(
        () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))
      );
    }
    throw new Error('Chrome did not reach the requested viewport');
  } finally {
    await cdp.detach();
  }
}

// Run this after the exports, in a fresh document without panel controls.
// Correlate real keyboard loss with the selectors in the exported evidence.
async function keyboard(page, selectors) {
  await page.reload({ waitUntil: 'load' });
  await page.evaluate(paths => {
    const targets = paths.map(selector => document.querySelector(selector));
    window.focusTrace = [];
    document.addEventListener(
      'blur',
      e => {
        if (e.target instanceof HTMLElement && e.target.hasAttribute('onfocus'))
          window.focusTrace.push({
            location: targets.indexOf(e.target),
            tag: e.target.localName,
            parent: e.target.parentElement?.id
          });
      },
      true
    );
  }, selectors);
  const losses = [];
  for (let i = 1; i <= 26; i++) {
    await page.keyboard.press('Tab');
    const loss = await page.evaluate(() => {
      const events = window.focusTrace.splice(0);
      return document.activeElement === document.body ? events.at(-1) : null;
    });
    if (loss) losses.push({ tab: i, ...loss });
  }
  return losses;
}

async function copyReports(page, file, text, results) {
  const panel = page.getByRole('complementary', { name: 'Accessibility results' });
  const action = panel.getByRole('button', { name: 'Copy report', exact: true });
  const lengths = {};
  for (const name of ['Developer report', 'Detailed audit', 'JSON']) {
    await action.click();
    await panel.getByRole('menuitem', { name, exact: true }).click();
    await panel
      .getByRole('status')
      .filter({ hasText: /copied\./i })
      .waitFor();
    const copied = (await page.evaluate(() => navigator.clipboard.readText())).replace(
      /\r\n/g,
      '\n'
    );
    lengths[name] = copied.length;
    if (name === 'Detailed audit')
      assert.ok(copied === text, 'Detailed text differs from the toolbar report');
    if (name === 'JSON') assert.deepEqual(JSON.parse(copied), results);
    if (name === 'Developer report') {
      save(file + '.developer.txt', copied);
      assert.ok(copied.includes(results.url));
      if (results.summary.fail) assert.match(copied, /Control removes keyboard focus/);
    }
  }
  return lengths;
}

async function scan(browser, addon, session, page, folder, phase, part) {
  const label = phase + '-' + part;
  const file = path.join(folder, label);
  const url = origin + '/WAI/demos/bad/' + phase + '/' + part + '.html';
  const response = await page.goto(url, { waitUntil: 'load', timeout: 45000 });
  assert.ok(response.ok() && page.url() === url, 'Unexpected response for ' + url);
  await page.evaluate(() => document.fonts.ready);
  const title = await page.title();
  const before = phase === 'before';
  assert.match(title, before ? /\[Inaccessible/i : /\[Accessible/i);
  const meta = await page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    blurHandlers: document.querySelectorAll('[onfocus*="blur"]').length,
    missingImages: [...document.images].filter(i => !i.naturalWidth).map(i => i.getAttribute('src'))
  }));
  const started = performance.now();
  const { results, text } = await scanDocument(
    () => openPageToolbar(session, addon, page),
    url,
    label,
    []
  );
  const scanMs = Math.round(performance.now() - started);
  save(file + '.json', results);
  save(file + '.txt', text);
  const exports = await copyReports(page, file, text, results);
  const failures = results.findings.filter(f => f.status === 'fail');
  const reviews = results.findings.filter(f => f.status === 'review');
  const focus = failures.filter(f => f.rule === 'focus-indicator-lost').flatMap(f => f.locations);
  const losses = await keyboard(
    page,
    focus.map(l => l.selector)
  );
  const locations = items => items.flatMap(f => f.locations).length;
  const counts = {};
  for (const f of failures) counts[f.check] = (counts[f.check] || 0) + f.locations.length;
  const record = {
    url,
    title,
    chrome: browser.version(),
    scanMs,
    ...meta,
    exports,
    checks: results.checks.length,
    ...results.summary,
    failedLocations: counts,
    reviewLocations: locations(reviews),
    contrastReviews: reviews.filter(f => ['text', 'graphic'].includes(f.check)).length,
    contrastReviewLocations: locations(reviews.filter(f => ['text', 'graphic'].includes(f.check))),
    keyboardLosses: losses
  };
  save(file + '.meta.json', record);
  assert.equal(record.checks, 23);
  assert.equal(record.untested, 0);
  for (const f of failures) assert.ok(f.locations.length && f.fix && f.verify, f.title);
  if (before) {
    for (const [id, min] of Object.entries({ ...examples[part], language: 1 }))
      assert.ok(counts[id] >= min, id + ' expected at least ' + min + ' locations');
    assert.ok(meta.blurHandlers > 0);
    assert.equal(focus.length, meta.blurHandlers, 'Lost focus handler coverage');
    assert.ok(focus.every(l => l.selector));
    assert.ok(
      losses.length > 0 && losses.every(l => l.location >= 0),
      'Tab loss missing from exported evidence'
    );
    if (part === 'home') assert.ok(losses.length >= 12);
    if (part === 'tickets')
      assert.ok(
        results.findings.some(f => f.check === 'table'),
        'Missing table evidence'
      );
  } else {
    assert.equal(record.fail, 0, 'Investigate new failures on corrected page');
    assert.equal(losses.length, 0);
  }
  console.log(
    label,
    record.fail,
    'failure groups,',
    record.review,
    'review groups,',
    losses.length,
    'Tab losses'
  );
  return record;
}

// Check saved reports as well as the UI. Compare with the original review
// workload at each size. Grouping must retain every occurrence, and fewer
// rows alone do not establish that more text was successfully measured.
function verifyReports(folder) {
  const { developer } = require('../extension/audit-tickets.js');
  for (const [width, height] of sizes) {
    let reviewRows = 0;
    let textPasses = 0;
    let reviewLocations = 0;
    for (const name of Object.keys(examples)) {
      for (const phase of ['before', 'after']) {
        const file = path.join(folder, width + 'x' + height, phase + '-' + name);
        const data = JSON.parse(fs.readFileSync(file + '.json', 'utf8'));
        const copied = fs.readFileSync(file + '.developer.txt', 'utf8');
        assert.ok(developer(data) === copied, 'Developer export mismatch on ' + file);
        const detailed = fs.readFileSync(file + '.txt', 'utf8');
        for (const f of data.findings) {
          for (const loc of f.locations) {
            if (loc.evidence)
              assert.ok(detailed.includes(loc.evidence), 'Missing location evidence in ' + file);
          }
        }
        if (phase === 'after') {
          reviewLocations += data.findings
            .filter(f => f.status === 'review')
            .flatMap(f => f.locations).length;
          reviewRows += data.summary.review;
          textPasses += data.checks.find(c => c.id === 'text').passed;
        }
      }
    }
    // Match the last candidate's workload by viewport. Keep a separate
    // location and verified pass check so grouping alone cannot pass.
    const previous = width === 1280 ? [87, 199, 603] : [88, 273, 529];
    assert.ok(reviewRows < previous[0], 'Review grouping regressed at ' + width);
    assert.ok(reviewLocations < previous[1], 'No reduction in manual checks at ' + width);
    assert.ok(textPasses > previous[2], 'No gain in verified text measurements at ' + width);
  }
}

async function run() {
  const matrix = [];
  const errors = [];
  for (const [width, height] of sizes) {
    const folder = path.join(output, width + 'x' + height);
    fs.mkdirSync(folder, { recursive: true });
    await withBrowser(async (browser, addon) => {
      const context = browser.contexts()[0],
        page = context.pages()[0];
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
      page.setDefaultTimeout(12000);
      const session = await browser.newBrowserCDPSession();
      await resize(page, width, height);
      for (const part of Object.keys(examples)) {
        for (const phase of ['before', 'after']) {
          try {
            const record = await scan(browser, addon, session, page, folder, phase, part);
            assert.deepEqual([record.width, record.height], [width, height]);
            matrix.push(record);
          } catch (e) {
            const message = [width, part, phase, e.message.slice(0, 380)].join(' ');
            errors.push(message);
            console.error(message);
          }
        }
      }
    }, extension);
  }
  save(path.join(output, 'summary.json'), { matrix, errors });
  assert.equal(errors.length, 0, errors.join('\n'));
  assert.equal(matrix.length, 20);
  verifyReports(output);
  console.log('20 W3C example scans and 60 clipboard exports passed.');
}
if (require.main === module)
  run().catch(e => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = { verifyReports };
