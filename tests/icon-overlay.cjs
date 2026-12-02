// Match the two reported source colors and verify their boxes independently of the measurements.
const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const dir = path.resolve(process.argv[2] || path.join(__dirname, '../extension'));
async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage();
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="18"><path fill="#cecece" d="M1 8l7-7 7 7zM1 10h14l-7 7z"/></svg>';
    const icon =
      '<img width="16" height="18" src="data:image/svg+xml,' + encodeURIComponent(svg) + '">';
    await page.setContent(`<style>body{background:white}td{position:relative;width:110px;height:44px;background:#f8f8f8}
      td:first-child{background:#f1f1f1}.empty{display:inline-block;width:0;height:0;position:relative}
      .empty img{position:absolute;left:24px;top:-9px}.clip{overflow:hidden;width:10px;height:10px;position:relative}
      </style><table><tr><td><a href="#" aria-label="First arrow">${icon}</a></td>
      <td><a id="right" class="empty" href="#" aria-label="Other arrow">${icon}</a></td></tr></table>
      <div class="clip"><button class="empty" style="padding:0;border:0" aria-label="Clipped">${icon}</button></div>`);
    await page.evaluate(() => Promise.all(Array.from(document.images, img => img.decode())));
    for (const file of ['comparison', 'reports', 'reuse', 'svg-ink'])
      await page.addScriptTag({ path: path.join(dir, file + '.js') });
    // Older release fixtures have the overlay built into scan.js.
    for (const file of scriptGroup('resultsOverlay', dir))
      if (fs.existsSync(path.join(dir, file)))
        await page.addScriptTag({ path: path.join(dir, file) });
    const scan = readScanner(dir);
    for (const reuse of [false, true]) {
      await page.evaluate(reuse => {
        globalThis.pageContrast = {
          ...globalThis.pageContrast,
          scanInput: { options: { mode: 'scan', reuse } }
        };
      }, reuse);
      const rows = await page.evaluate(scan);
      assert.match(rows[0], /First arrow \| Fail\n[^\n]*1\.393:1/);
      assert.match(rows[1], /Other arrow \| Fail\n[^\n]*1\.482:1/);
      const badge = page.getByRole('button', { name: '2 Fail', exact: true, includeHidden: true });
      const viaImage = page.locator('#right img');
      assert.equal((await page.locator('#right').boundingBox()).width, 0);
      if (process.argv.includes('--previous')) {
        assert.equal(await badge.isVisible(), false);
        console.log('1.13.0 reproduced: both Fail rows, no second box.');
        return;
      }
      assert.ok(await badge.isVisible(), 'The painted child must anchor the missing box');
      const box = page.locator('.outline').nth(1);
      assert.deepEqual(await box.boundingBox(), await viaImage.boundingBox());
      assert.equal(await page.locator('.outline').nth(2).isVisible(), false);
      await box.click();
      assert.match(await page.getByRole('dialog').innerText(), /Other arrow[\s\S]*1\.482:1/);
      await page.keyboard.press('Escape');
      const toggle = page.getByLabel('Show box for 2. Other arrow', { exact: true });
      await toggle.uncheck();
      assert.equal(await badge.isVisible(), false);
      await toggle.check();
      assert.equal(await badge.isVisible(), true);
    }
    console.log(
      'Both ratios, painted bounds, in-place details, selective visibility and clipping passed with reuse on and off.'
    );
  } finally {
    await browser.close();
  }
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
