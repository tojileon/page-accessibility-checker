// A capture that falls back to source analysis must say why in both reports.
const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

async function run() {
  const dir = path.join(__dirname, '../extension');
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.setContent(`<!doctype html><html lang="en"><title>Capture notes</title>
      <style>button{background:white;color:#999;font:16px Arial;border:0}</style>
      <main><button>Low contrast</button><img alt="Late" width="32" height="32" src="http://img.test/late.png"></main></html>`);
    for (const file of [
      'language.js',
      'audit-checks.js',
      ...scriptGroup('auditPanel', dir),
      'audit-content.js',
      'comparison.js',
      'reports.js',
      ...scriptGroup('rendered', dir),
      'svg-ink.js',
      ...scriptGroup('resultsOverlay', dir)
    ])
      await page.addScriptTag({ path: path.join(dir, file) });
    const scan = readScanner(dir);
    // An undecodable capture and a note staged by the toolbar both reach the summary.
    const stage = auditChecks =>
      page.evaluate(auditChecks => {
        globalThis.pageContrast.scanInput = {
          options: { mode: 'scan', level: 'AA', auditChecks },
          image: 'data:image/png;base64,AAAA',
          stableRect: () => true,
          captureNotes: ['Image tile capture failed: test refusal'],
          // The tile screenshots saw no images, so the image above appeared afterwards.
          imageTiles: new WeakMap(),
          tileCandidates: new WeakSet(),
          tileScrolled: true
        };
      }, auditChecks);

    await stage(undefined);
    const lines = await page.evaluate(scan);
    assert.ok(lines.some(line => line.startsWith('1. Low contrast | Fail')));
    const summary = await page.evaluate(() => globalThis.pageContrast.scanSummary);
    assert.match(summary, /Source analysis only/);
    assert.match(summary, /Capture note: Image tile capture failed: test refusal/);
    assert.match(summary, /Capture note: Viewport capture could not be read: /);
    assert.match(summary, /Capture note: Page changed during the scan: 1 image appeared after/);
    assert.match(summary, /pages that load more as you scroll add images then/);
    await page.evaluate(() => globalThis.pageContrast.cleanup());

    await page.evaluate(() => globalThis.wcagAudit.begin(['text'], 'Default state'));
    await stage(['text']);
    assert.equal(await page.evaluate(scan), true);
    await page.evaluate(() => globalThis.wcagAudit.finish(['text'], 'Default state'));
    const report = await page.evaluate(() =>
      globalThis.wcagPanel.currentReport(location.href, 'Default state')
    );
    const details = report.split('SCAN DETAILS')[1];
    assert.match(details, /\n {2}Capture note: Image tile capture failed: test refusal/);
    assert.match(details, /\n {2}Capture note: Viewport capture could not be read: /);
    assert.match(
      details,
      /\n {2}Capture note: Page changed during the scan: [^\n]*load more as you scroll/
    );
    console.log('Capture fallbacks are recorded in the contrast summary and developer report.');
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exit(1);
});
