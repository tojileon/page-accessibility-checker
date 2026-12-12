// Compare the new per-check path with the retained scanner on the same DOM.
// The legacy report remains the oracle for measured ratios and verdicts.
const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require('playwright-core');

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html lang="en"><title>Preferences</title>
      <style>body,button,input{color:#999;background:white;font:16px Arial}
      .generated::before{content:'Required';color:#999}</style>
      <main><h1>Preferences</h1><p>Plain text with <b>emphasis</b></p>
      <button style="background:black;color:#666" aria-label="Close">X</button>
      <button style="background:black;color:#555" aria-label="Dismiss"><span>×</span></button>
      <button style="background:black;color:#666" aria-label="X key">X</button>
      <button>Save</button><button>Save</button>
      <button aria-label="Menu"><svg width="18" height="18" viewBox="0 0 18 18"><rect width="18" height="18" fill="#aaa"/></svg></button>
      <button class="generated" aria-label="Required"></button>
      <label>Email <input type="email" placeholder="name@example.com"></label>
      <table><tr><td>Table value</td></tr></table></main></html>`);
    const directory = path.resolve(__dirname, '../extension');
    const source = readScanner(directory);
    for (const file of [
      'reports.js',
      'reuse.js',
      'comparison.js',
      'svg-ink.js',
      ...scriptGroup('rendered', directory)
    ]) {
      await page.addScriptTag({ path: path.join(directory, file) });
    }
    const legacy = await page.evaluate(source);
    const issues = values =>
      [...new Set(values.filter(line => /^(Fail|Pass|Review needed) — /.test(line)))].sort();
    const expected = issues(legacy.flatMap(item => item.split('\n').slice(1)));
    async function scan(ids) {
      await page.evaluate(ids => {
        window.observations = [];
        window.wcagAudit = {
          contrast(id, owner, name, check) {
            window.observations.push({ id, line: check.status + ' — ' + check.line });
          }
        };
        globalThis.pageContrast = {
          ...globalThis.pageContrast,
          scanInput: { options: { mode: 'scan', level: 'AA', reuse: true, auditChecks: ids } }
        };
      }, ids);
      assert.equal(await page.evaluate(source), true);
      return page.evaluate(() => window.observations);
    }
    const both = await scan(['text', 'graphic']);
    assert.deepEqual(issues(both.map(o => o.line)), expected);
    for (const id of ['text', 'graphic']) {
      const selected = await scan([id]);
      assert.ok(selected.every(o => o.id === id));
      assert.deepEqual(
        issues(selected.map(o => o.line)),
        issues(both.filter(o => o.id === id).map(o => o.line))
      );
    }
    assert.ok(both.some(o => o.id === 'text' && o.line.includes('Generated text')));
    assert.ok(both.some(o => o.id === 'graphic' && o.line.includes('Icon fill')));
    for (const status of ['Pass', 'Fail'])
      assert.ok(
        both.some(
          o =>
            o.id === 'graphic' &&
            o.line.startsWith(status + ' — Button symbol') &&
            o.line.includes('3:1')
        ),
        JSON.stringify(both.filter(o => o.line.includes('symbol')))
      );
    assert.ok(
      both.some(
        o =>
          o.id === 'text' &&
          o.line.startsWith('Fail — Label') &&
          o.line.includes('#666666 on #000000')
      )
    );
    assert.ok(!both.some(o => o.id === 'text' && o.line.includes('Button symbol')));
    console.log(
      'Legacy, combined and individually selected contrast checks agree on the fixture’s text and graphic evidence.'
    );
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
