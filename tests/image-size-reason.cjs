// A cross-origin image outside the 12–96 px the screenshot check measures must say so,
// rather than report a generic crop reason. Solid marks are measured in any Chrome build.
const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const dir = path.join(__dirname, '../extension');
const html = `<!doctype html><html lang="en"><title>Image sizes</title><style>
  body{margin:0;background:white;font:16px Arial}
  button{display:block;border:0;padding:4px;margin:8px;background:white}
</style>
<button aria-label="Large"><img alt="" width="200" height="120" src="http://img.test/mark.svg"></button>
<button aria-label="Small"><img alt="" width="10" height="10" src="http://img.test/mark.svg"></button>
<button aria-label="Tiny"><img alt="" width="10" height="10" src="http://img.test/split.svg"></button>
<button aria-label="Fits"><img alt="" width="32" height="32" src="http://img.test/mark.svg"></button></html>`;
// Two inks with no single foreground, so a small image of it cannot be measured.
const split =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="white"/><rect x="4" y="4" width="12" height="24" fill="#c0392b"/><rect x="16" y="4" width="12" height="24" fill="#2471a3"/></svg>';
const mark =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="white"/><rect x="7" y="7" width="18" height="18" fill="#333333"/></svg>';

async function run() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.route('http://localhost/sizes', route =>
      route.fulfill({ contentType: 'text/html', body: html })
    );
    await page.route('http://img.test/*.svg', route =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: route.request().url().endsWith('split.svg') ? split : mark
      })
    );
    await page.goto('http://localhost/sizes');
    await page.evaluate(() => Promise.all(Array.from(document.images, i => i.decode())));
    for (const file of [
      'comparison.js',
      'reports.js',
      ...scriptGroup('rendered', dir),
      'svg-ink.js'
    ])
      await page.addScriptTag({ path: path.join(dir, file) });
    const shot = 'data:image/png;base64,' + (await page.screenshot()).toString('base64');
    await page.evaluate(shot => {
      globalThis.pageContrast.scanInput = {
        options: { mode: 'scan', level: 'AA' },
        image: shot,
        stableRect: () => true
      };
    }, shot);
    const lines = await page.evaluate(readScanner(dir));
    const result = name => {
      const line = lines.find(l => /^\d+\. (.*) \| /.exec(l)?.[1] === name);
      assert.ok(line, name + ' is in the results: ' + lines.map(l => l.split('\n')[0]).join(', '));
      return line;
    };
    const generic = /No stable unobstructed image crop|outside the supported viewport crop/;

    const large = result('Large');
    assert.match(large, /Screenshot verification: The image is over 96 px wide or tall/);
    assert.doesNotMatch(large, generic);
    // A small solid mark is measured from its rendered pixels, in every Chrome build.
    const small = result('Small');
    assert.match(small, /Rendered icon core · Current: 12\.635:1 \(#333333 on #ffffff\)/, small);
    const tiny = result('Tiny');
    assert.match(tiny, /Screenshot verification: The image is under 12 px wide or tall/, tiny);
    assert.doesNotMatch(tiny, generic);
    const fits = result('Fits');
    assert.doesNotMatch(fits, /px wide or tall/);
    assert.match(fits, /Screenshot image interior · Current: 12\.635:1/, fits);
    console.log(
      'Image size reasons: images outside the 12–96 px screenshot range say so, and small and in-range solid marks are measured.'
    );
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exit(1);
});
