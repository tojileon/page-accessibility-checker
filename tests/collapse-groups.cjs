// The collapsed tree disclosure is a JSF image inside a labelled tree row.
const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const dir = path.resolve(__dirname, '../extension');
async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 930, height: 620 } });
    await page.route('**/collapsed.svg.xhtml*', r =>
      r.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="15"><path fill="#a7a7a7" d="M4 2l6 5.5L4 13z"/></svg>'
      })
    );
    const rows = Array.from(
      { length: 24 },
      (_, i) =>
        '<div role="treeitem" aria-expanded="' +
        (i === 22) +
        '" class="' +
        (i === 23 ? 'dark' : '') +
        '"><img width="13" height="15" src="/javax.faces.resource/collapsed.svg.xhtml?ln=tree"> Field ' +
        i +
        '</div>'
    );
    await page.route('http://tree.test/page', r =>
      r.fulfill({
        contentType: 'text/html',
        body:
          '<style>body{background:white;font:16px Arial}.pane{height:160px;overflow:auto}.pane>div{height:30px}.dark{background:#333;color:white}</style><main class="pane">' +
          rows.join('') +
          '</main>'
      })
    );
    await page.goto('http://tree.test/page');
    await page.evaluate(() => Promise.all(Array.from(document.images, i => i.decode())));
    for (const file of [
      'comparison.js',
      ...scriptGroup('rendered', dir),
      'svg-ink.js',
      'reuse.js',
      ...scriptGroup('resultsOverlay', dir)
    ])
      await page.addScriptTag({ path: path.join(dir, file) });
    const scan = readScanner(dir);
    async function inspect(reuse) {
      await page.evaluate(reuse => {
        globalThis.pageContrast = {
          ...globalThis.pageContrast,
          scanInput: { options: { mode: 'scan', reuse } }
        };
      }, reuse);
      return page.evaluate(scan);
    }
    const lines = await inspect(true);
    assert.equal(lines.length, 24);
    const group = page.locator('details.icon-group').filter({ hasText: 'collapsed ×22' });
    assert.equal(await group.count(), 1, 'Group by icon, backdrop and state');
    await page.getByRole('button', { name: 'collapsed ×22', exact: true }).click();
    const local = page.getByRole('dialog');
    assert.equal(await local.getByLabel('Occurrence').locator('option').count(), 22);
    assert.equal(await group.getByRole('button', { name: /^\d+\. Field \d+$/ }).count(), 22);
    assert.equal(await group.getByRole('button', { name: /^Show on page:/ }).count(), 1);
    assert.equal(await page.locator('.badge:visible').count(), 1);
    assert.equal(await page.locator('.outline:visible').count(), 1);
    const icon = await page.locator('.pane img').first().boundingBox();
    const box = await page.locator('.outline:visible').boundingBox();
    assert.deepEqual(box, icon, 'Outline the repeated glyph itself');
    await local.getByLabel('Occurrence').selectOption({ index: 11 });
    assert.match(await local.locator('#localOwner').innerText(), /12\. Field 11/);
    await local.getByRole('button', { name: 'Close result' }).click();
    await group.getByRole('button', { name: '18. Field 17', exact: true }).click();
    assert.ok((await page.locator('.pane').evaluate(n => n.scrollTop)) > 0);
    assert.deepEqual(
      await page.locator('.outline:visible').boundingBox(),
      await page.locator('.pane img').nth(17).boundingBox()
    );
    await page.getByText('Display options and scan details', { exact: true }).click();
    await page.getByRole('button', { name: 'Show all control boxes' }).click();
    assert.ok((await page.locator('.outline:visible').count()) > 1);
    await page.getByRole('button', { name: 'Group repeated icons' }).click();
    assert.equal(await page.locator('.outline:visible').count(), 1);
    await page.getByRole('button', { name: 'Hide boxes' }).click();
    assert.equal(await page.locator('.outline:visible').count(), 0);
    assert.deepEqual(await inspect(false), lines);
    assert.equal(await page.locator('details.icon-group').count(), 0);
    assert.ok((await page.locator('.outline:visible').count()) > 1);
    console.log(
      '24 tree rows, 22 matched collapsed.svg icons in one glyph box, changed state/backdrop separate; all occurrence links, scrolling, box toggles and identical on/off findings passed.'
    );
  } finally {
    await browser.close();
  }
}
run().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
