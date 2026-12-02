// Table View regression: nested tree actions, JSF resource URLs, and 3:1 icons.
// PLAYWRIGHT_CORE and CHROME_BIN match the other Chromium tests in this directory.
// Optionally set CONTRAST_CROPS to privately compare the four original PNG crops.
const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const source = path.resolve(__dirname, '../extension');
const icons = {
  'level-select': {
    w: 18,
    h: 18,
    shape:
      '<rect x=".5" y=".5" width="17" height="17" rx="2" fill="white" stroke="#4275b7"/><path fill="#2b2b2b" d="M5 7h8l-4 5z"/>'
  },
  expander: {
    w: 13,
    h: 19,
    shape: '<path fill="#a7a7a7" d="M4 2l6 5.5L4 13z"/>'
  },
  'neutral-sort': {
    w: 24,
    h: 24,
    shape: '<path fill="#cecece" d="M6 10l6-7 6 7zm0 4h12l-6 7z"/>'
  },
  'table-menu': {
    w: 15,
    h: 24,
    shape:
      '<g fill="#919191"><circle cx="7.5" cy="5" r="2.5"/><circle cx="7.5" cy="12" r="2.5"/><circle cx="7.5" cy="19" r="2.5"/></g>'
  }
};

function image(name, alt = '') {
  const { w, h } = icons[name];
  const extension = process.env.CONTRAST_CROPS ? 'png' : 'svg';
  return (
    '<img alt="' +
    alt +
    '" width="' +
    w +
    '" height="' +
    h +
    '" src="/javax.faces.resource/' +
    name +
    '.' +
    extension +
    '.xhtml?ln=tree">'
  );
}

function fixture() {
  const rows = Array.from(
    { length: 10 },
    (_, n) =>
      '<div role="treeitem" aria-expanded="false" aria-label="Tree row ' +
      n +
      '">' +
      image('expander') +
      ' Field ' +
      n +
      ' <button class="levelSelectButton" aria-label="Level ' +
      n +
      '">' +
      image('level-select') +
      '</button></div>'
  ).join('');
  return (
    '<!doctype html><style>body{background:white;color:#111;font:16px Arial} ' +
    '[role=treeitem]{line-height:26px} img{vertical-align:middle} ' +
    'button{padding:3px;border:0;background:transparent} header{background:#f1f1f1;padding:7px} ' +
    'header button{line-height:0}</style><div role="tree">' +
    rows +
    '</div><header><button aria-label="Neutral sort">' +
    image('neutral-sort') +
    '</button><button aria-label="Field Control Menu" aria-expanded="false">' +
    image('table-menu') +
    '</button></header>'
  );
}

async function run() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 650 } });
    const base = 'http://localhost/contrast-fixture';
    await page.route(base, route => route.fulfill({ contentType: 'text/html', body: fixture() }));
    await page.route('**/javax.faces.resource/**', route => {
      const name = new URL(route.request().url()).pathname.split('/').pop().split('.')[0];
      if (process.env.CONTRAST_CROPS) {
        return route.fulfill({
          contentType: 'image/png',
          path: path.join(process.env.CONTRAST_CROPS, name + '.png')
        });
      }
      const { w, h, shape } = icons[name];
      return route.fulfill({
        contentType: 'image/svg+xml',
        body:
          '<svg xmlns="http://www.w3.org/2000/svg" width="' +
          w +
          '" height="' +
          h +
          '">' +
          shape +
          '</svg>'
      });
    });
    await page.goto(base);
    await page.evaluate(() => Promise.all(Array.from(document.images, node => node.decode())));
    const filename = file => path.join(source, file);
    for (const file of [
      'comparison.js',
      ...scriptGroup('rendered', source),
      'svg-ink.js',
      'reuse.js',
      ...scriptGroup('resultsOverlay', source)
    ]) {
      await page.addScriptTag({ path: filename(file) });
    }
    const scanner = readScanner(source);
    const capture = 'data:image/png;base64,' + (await page.screenshot()).toString('base64');
    async function scan(reuse) {
      await page.evaluate(
        ({ reuse, capture }) => {
          globalThis.pageContrast = {
            ...globalThis.pageContrast,
            scanInput: { options: { mode: 'scan', reuse }, image: capture, stableRect: () => true }
          };
        },
        { reuse, capture }
      );
      const rows = await page.evaluate(scanner);
      const counts = await page.locator('#reuseSummary').evaluate(node => ({
        images: Number(node.dataset.images),
        controls: Number(node.dataset.controls)
      }));
      return { rows, counts };
    }
    const uncached = await scan(false);
    const cached = await scan(true);
    const statuses = cached.rows.map(row => row.split('\n')[0].split(' | ')[1]);
    const counts = {};
    for (const status of statuses) counts[status] = (counts[status] || 0) + 1;
    console.log('Table View statuses:', counts, 'Reused checks:', cached.counts);
    assert.equal(cached.rows.length, 22);
    assert.deepEqual(cached.rows, uncached.rows, 'Reusing evidence changed the scan report');
    assert.deepEqual(uncached.counts, { images: 0, controls: 0 });
    assert.ok(
      cached.counts.images + cached.counts.controls >= 9,
      'Expected reuse for at least nine repetitions of a ten-row tree resource'
    );
    const rowFor = name => {
      const row = cached.rows.find(
        line =>
          line
            .split('\n')[0]
            .replace(/^\d+\. /, '')
            .split(' | ')[0] === name
      );
      assert.ok(row, 'Missing ' + name);
      return row;
    };
    const expect = (name, status, evidence) => {
      const row = rowFor(name);
      assert.match(row.split('\n')[0], new RegExp(' \\| ' + status + '$'), row);
      assert.match(row, evidence, row);
    };
    for (let n = 0; n < 10; n++) {
      expect('Level ' + n, 'Pass', /14\.159:1 \(#2b2b2b on #ffffff\)/);
      const treeRow = rowFor('Tree row ' + n);
      // Even the extreme pixel values in the thin raster outline fall below 3:1.
      assert.match(treeRow.split('\n')[0], / \| Fail$/, treeRow);
      assert.match(treeRow, /Fail[^\n]*2\.406:1/, treeRow);
      assert.doesNotMatch(
        treeRow,
        /Locate the state indicator|#2b2b2b/,
        'Associate the expander with its tree row and assess the separate level button on its own'
      );
    }
    // A proved upper bound rounds upward. The exact SVG ratio rounds to nearest.
    expect(
      'Neutral sort',
      'Fail',
      /(?:1\.393:1 \(#cecece on #f1f1f1\)|at most 1\.394:1[^\n]+#cecece[^\n]+#f1f1f1)/
    );
    expect('Field Control Menu', 'Fail', /2\.790:1 \(#919191 on #f1f1f1\)/);
    console.log('Checked 22 Table View controls. Reuse', cached.counts);
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
