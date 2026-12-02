// Reconstruct the sibling disclosure, multi-ink field, and nested actions from
// the 1.7 scan. Supply the previous extracted extension to compare both builds.
const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const source = path.resolve(__dirname, '../extension');
const svg = body =>
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">' + body + '</svg>';
const assets = {
  'collapsed.svg': svg('<style>.ink{fill:#a7a7a7}</style><path class="ink" d="M5 2l9 8-9 8z"/>'),
  'expanded.svg': svg('<path fill="black" d="M2 5h16l-8 9z"/>'),
  'field.svg': svg(
    '<rect x="2" y="3" width="8" height="12" fill="#777"/><rect x="10" y="4" width="7" height="13" fill="#ddd"/>'
  ),
  'actions.svg': svg(
    '<style type="text/css">.menu{fill:#919191}</style><g class="menu"><circle cx="10" cy="4" r="2"/><circle cx="10" cy="10" r="2"/><circle cx="10" cy="16" r="2"/></g>'
  ),
  'level.svg': svg(
    '<rect x="1" y="1" width="18" height="18" fill="#fff" stroke="#4275b7"/><path fill="#2b2b2b" d="M4 8h12l-6 7z"/>'
  )
};
const img = file => '<img alt="" src="/assets/' + file + '">';
function fixture() {
  const rows = Array.from(
    { length: 12 },
    (_, i) =>
      '<li>' +
      img('collapsed.svg') +
      '<button ' +
      (i % 2 ? 'role="treeitem" ' : '') +
      'aria-expanded="false">' +
      img('field.svg') +
      'Field ' +
      i +
      '</button>' +
      '<button aria-label="Select level ' +
      i +
      '">' +
      img('level.svg') +
      '</button></li>'
  ).join('');
  return (
    '<style>body{background:white;font:16px Arial}ul{height:130px;overflow:auto}li{list-style:none;height:30px}img{vertical-align:middle}button{background:transparent;color:#111;border:0}' +
    '.gradient{background:linear-gradient(#eee,#f1f1f1)}</style><ul>' +
    rows +
    '<li>' +
    img('expanded.svg') +
    '<button aria-expanded="true">Open node</button></li>' +
    '<li>' +
    img('expanded.svg') +
    '<button aria-expanded="false">Wrong state</button></li>' +
    '<li><button aria-expanded="false">Parent</button><ul><li>' +
    img('collapsed.svg') +
    '</li></ul></li>' +
    '<li><button aria-expanded="false">Ambiguous</button>' +
    img('collapsed.svg') +
    img('collapsed.svg') +
    '</li>' +
    '</ul><button class="gradient" aria-label="Field menu">' +
    img('actions.svg') +
    '</button>'
  );
}
async function scanDir(browser, dir) {
  const page = await browser.newPage();
  try {
    await page.route('http://fixture.test/**', r => {
      const file = new URL(r.request().url()).pathname.split('/').pop();
      return r.fulfill(
        file
          ? { contentType: 'image/svg+xml', body: assets[file] }
          : { contentType: 'text/html', body: fixture() }
      );
    });
    await page.goto('http://fixture.test/');
    await page.evaluate(() => Promise.all(Array.from(document.images, n => n.decode())));
    for (const file of ['comparison.js', ...scriptGroup('rendered', dir), 'svg-ink.js', 'reuse.js'])
      await page.addScriptTag({ path: path.join(dir, file) });
    const scanner = readScanner(dir);
    async function scan(reuse) {
      await page.evaluate(reuse => {
        globalThis.pageContrast = {
          ...globalThis.pageContrast,
          scanInput: { options: { mode: 'scan', reuse } }
        };
      }, reuse);
      return page.evaluate(scanner);
    }
    const lines = await scan(true);
    assert.deepEqual(lines, await scan(false));
    return lines;
  } finally {
    await page.close();
  }
}
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN });
  try {
    function counts(lines) {
      const totals = {};
      for (const r of lines) {
        const key = r.split('\n')[0].split(' | ')[1];
        totals[key] = (totals[key] || 0) + 1;
      }
      return totals;
    }
    if (process.argv[2])
      console.log('1.7 fixture:', counts(await scanDir(browser, process.argv[2])));
    const lines = await scanDir(browser, source);
    const find = name =>
      lines.find(
        r =>
          r
            .split('\n')[0]
            .replace(/^\d+\. /, '')
            .split(' | ')[0] === name
      );
    for (let i = 0; i < 12; i++) {
      const row = find('Field ' + i);
      assert.match(row, /\| Fail\n/);
      assert.match(row, /Tree disclosure \(collapsed\)[^\n]+2\.406:1/);
      assert.doesNotMatch(row, /Locate the state indicator/);
      assert.match(
        row,
        /Review needed — Image icon/,
        'Unresolved multicolor asset kept in the details'
      );
      assert.match(find('Select level ' + i), /\| Pass\n[\s\S]*14\.159:1/);
    }
    assert.match(find('Open node'), /\| Pass\n[\s\S]*Tree disclosure \(expanded\)[^\n]+21\.000:1/);
    for (const name of ['Wrong state', 'Parent', 'Ambiguous'])
      assert.match(find(name), /\| Review needed\n[\s\S]*Locate the state indicator/);
    assert.match(find('Field menu'), /\| Fail\n[\s\S]*Contrast bounds/);
    console.log(
      '1.8 fixture:',
      counts(lines),
      'Sibling disclosure, nested actions, offscreen levels, rejected mismatches, menu gradient and cache parity passed.'
    );
  } finally {
    await browser.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
