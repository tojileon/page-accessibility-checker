// Use the same PLAYWRIGHT_CORE / CHROME_BIN options as table-view.cjs.
const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

async function run() {
  const scanner = readScanner();
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await page.setContent(`<!doctype html><style>
      body { background:white; color:black }
      button { font:16px Arial; background:transparent; color:#777; border:0; padding:2px 4px }
      .dark { background:#000 }
      .blank { background:#fff }
    </style><main></main>`);
    await page.evaluate(async () => {
      const main = document.querySelector('main');
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 16;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#999999';
      ctx.fillRect(4, 4, 8, 8);
      const src = canvas.toDataURL('image/png');
      function copies(html, count) {
        for (let i = 0; i < count; i++) main.insertAdjacentHTML('beforeend', html);
      }
      // Some repeats share every attribute. Others share one bitmap but render differently.
      copies('<button>Duplicate action</button>', 8);
      const icon = '<img alt="" width="16" height="16" src="' + src + '">';
      const iconButton = '<button aria-label="Field menu">' + icon + '</button>';
      copies(iconButton, 3);
      main.insertAdjacentHTML('beforeend', '<section class="dark">' + iconButton + '</section>');
      main.insertAdjacentHTML(
        'beforeend',
        '<button aria-label="Menu image" class="blank"><span style="color:black">More</span>' +
          icon +
          '</button>'
      );
      main.insertAdjacentHTML(
        'beforeend',
        '<button aria-label="Disabled menu" disabled>' + icon + '</button>'
      );
      main.insertAdjacentHTML(
        'beforeend',
        '<button aria-label="Selected page" aria-current="page">Page</button>'
      );
      main.insertAdjacentHTML(
        'beforeend',
        '<button aria-label="Selected page" aria-current="false">Page</button>'
      );
      main.insertAdjacentHTML(
        'beforeend',
        '<section class="dark"><button>Duplicate action</button></section>'
      );
      await Promise.all(Array.from(document.images, image => image.decode()));
    });

    await page.addScriptTag({ path: path.join(__dirname, '../extension/reuse.js') });
    for (const file of scriptGroup('resultsOverlay'))
      await page.addScriptTag({ path: path.join(__dirname, '../extension', file) });
    async function scan(reuse) {
      await page.evaluate(enabled => {
        globalThis.pageContrast = {
          ...globalThis.pageContrast,
          scanInput: { options: { mode: 'scan', reuse: enabled } }
        };
      }, reuse);
      const lines = await page.evaluate(scanner);
      const counts = await page.locator('#reuseSummary').evaluate(node => ({
        controls: Number(node.dataset.controls),
        images: Number(node.dataset.images)
      }));
      return { lines, counts };
    }
    const off = await scan(false);
    const on = await scan(true);
    assert.deepEqual(on.lines, off.lines, 'Reuse changed a finding or its evidence');
    assert.deepEqual(off.counts, { controls: 0, images: 0 }, 'Disabled reuse must report no hits');
    assert.ok(on.counts.controls > 0, 'Expected at least one repeat control cache hit');
    assert.ok(on.counts.images > 0, 'Expected at least one image-analysis cache hit');
    assert.equal(on.lines.length, 17);
    assert.match(
      on.lines[16],
      /Pass[^\n]*\n[\s\S]*4\.689:1/,
      'Identical text control inherits a different backdrop'
    );
    for (const row of on.lines.slice(8, 11)) assert.match(row, /2\.849:1/, 'Gray menu on white');
    assert.match(on.lines[11], /7\.371:1/, 'Same menu asset on black');
    assert.match(on.lines[13], /Disabled menu \| Exempt/);
    assert.match(on.lines[14], /aria-current=page/);
    assert.doesNotMatch(on.lines[15], /aria-current=page/);

    await page.getByRole('button', { name: /^Fail \d/ }).click();
    for (const checkbox of await page.locator('.finding:visible input').all())
      await checkbox.uncheck();
    await page
      .getByRole('checkbox', { name: 'Show box for 2. Duplicate action', exact: true })
      .check();
    const badges = page.locator('.badge:visible');
    assert.deepEqual(
      await badges.allTextContents(),
      ['2 Fail'],
      'Repeats must remain individually selectable'
    );
    await page.getByRole('button', { name: 'Hide boxes' }).click();
    assert.equal(await badges.count(), 0);
    await page.getByRole('button', { name: 'Show boxes' }).click();
    assert.deepEqual(await badges.allTextContents(), ['2 Fail']);

    await page
      .locator('section.dark')
      .first()
      .evaluate(n => {
        n.style.backgroundColor = 'white';
      });
    const changed = await scan(true);
    assert.match(changed.lines[11], /2\.849:1/, 'A rescan used stale backdrop evidence');
    console.log('Duplicate-control scan matched', on.lines.length, 'uncached rows.', on.counts);

    // JSF resource URLs and per-field names are common in the Table View.
    await page.route('http://fixture.test/table', route =>
      route.fulfill({
        contentType: 'text/html',
        body: '<style>body{background:white}main::after{content:" ";display:table;clear:both}button{background:white;color:#111;border:0}button[aria-expanded]::before{content:"▾";color:#999}button[aria-expanded=false]::before{content:"▸";color:#111}.dark{background:black}</style><main></main>'
      })
    );
    await page.route('**/resource.xhtml*', route =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><rect x="2" y="2" width="8" height="8" fill="#999"/></svg>'
      })
    );
    await page.goto('http://fixture.test/table');
    await page.evaluate(async () => {
      const main = document.querySelector('main');
      for (const name of ['Gender', 'Year', 'Geography', 'Region', 'Currency']) {
        const row = document.createElement('div');
        main.append(row);
        row.innerHTML =
          '<button id="field-' +
          name +
          '" aria-label="Expand ' +
          name +
          '" aria-expanded="true">' +
          name +
          '</button> <a role="button" aria-label="Field menu ' +
          name +
          '"><img src="/resource.xhtml?ln=icons&amp;name=meta_info.svg"></a>';
      }
      main.insertAdjacentHTML(
        'beforeend',
        '<button aria-label="Expand other" aria-expanded="false">Other</button> <button class="dark" aria-label="Field menu dark"><img src="/resource.xhtml?name=another-identifier"></button>'
      );
      for (const [id, inks, backdrop] of [
        ['faint', ['#dadada', '#eeeeee'], 'white'],
        ['mixed', ['#555555', '#bbbbbb'], '#888888']
      ]) {
        const c = document.createElement('canvas');
        c.width = c.height = 16;
        const ctx = c.getContext('2d');
        for (const [i, color] of inks.entries()) {
          ctx.fillStyle = color;
          ctx.fillRect(3 + i * 5, 4, 5, 8);
        }
        main.insertAdjacentHTML(
          'beforeend',
          '<button aria-label="' +
            id +
            '" style="background:' +
            backdrop +
            '"><img src="' +
            c.toDataURL() +
            '"></button>'
        );
      }
      await Promise.all(Array.from(document.images, image => image.decode()));
    });
    await page.addScriptTag({ path: path.join(__dirname, '../extension/reuse.js') });
    for (const file of scriptGroup('resultsOverlay'))
      await page.addScriptTag({ path: path.join(__dirname, '../extension', file) });
    const fieldsOff = await scan(false),
      fieldsOn = await scan(true);
    assert.deepEqual(fieldsOn.lines, fieldsOff.lines);
    assert.deepEqual(fieldsOff.counts, { controls: 0, images: 0 });
    assert.equal(
      fieldsOn.counts.controls,
      4,
      'Distinct field names with the same disclosure state and paint'
    );
    assert.equal(fieldsOn.counts.images, 4, 'Decoded repeated JSF resource');
    assert.match(fieldsOn.lines[1], /2\.849:1/);
    assert.match(fieldsOn.lines[11], /7\.371:1/);
    assert.match(fieldsOn.lines[12], /\| Fail[\s\S]*Current: at most 1\.398:1/);
    assert.match(
      fieldsOn.lines[13],
      /\| Review needed[\s\S]*Current decoded range against #888888/
    );
    console.log(
      'Table field and source-bound fixture matched',
      fieldsOn.lines.length,
      'uncached rows.',
      fieldsOn.counts
    );
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
