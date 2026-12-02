const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const current = path.resolve(__dirname, '../extension');
const html = `<style>
body{background:white;color:#111}section{position:relative;height:42px}
button{font:16px Arial;border:0;color:#111;background:none;position:relative}
.plate{position:absolute;inset:0;background:#111}.inert{pointer-events:none}
.gradient{background:linear-gradient(to right,white,#111)}.stripe{width:2px;left:18px}
.gen::after{color:#888;content:"Required"}.big::after{font-size:24px}.bold::after{font:bold 19px Arial}
.num::after{content:"1"}.ml::after{content:"പുതിയത്";background:#000}
.alt::before{content:"A" / "Status";color:#888}.attr::before{content:attr(data-note);color:#888}
.tick::before{content:"✓";color:#888}.counter::after{content:counter(list-item)}
.grid{display:grid}.grid::before,.grid>button{grid-area:1/1}.grid::before{content:"";background:#111}.shift::after{position:absolute;content:"New";color:#888;left:100%}
</style>`;
const controls = [
  ['Plain', '', '', 'Pass', /18\.883/],
  ['Solid', 'plate', '', 'Fail', /1\.000:1 \(#111111 on #111111\)/],
  ...['inert', 'gradient', 'inert stripe'].map(cls => [
    cls,
    'plate ' + cls,
    '',
    'Review needed',
    /painted layer/
  ]),
  ...['gen', 'gen num', 'alt', 'attr'].map(cls => [
    cls,
    '',
    cls,
    'Fail',
    /Generated text.*3\.545:1.*Expected: 4\.5:1/
  ]),
  ...['gen big', 'gen bold'].map(cls => [
    cls,
    '',
    cls,
    'Pass',
    /Generated text.*3\.545:1.*Expected: 3:1/
  ]),
  ['Malayalam', '', 'gen ml', 'Pass', /Generated text.*5\.924:1.*Expected: 4\.5:1/],
  ['tick', '', 'tick', 'Pass', /Generated symbol.*3\.545:1.*Expected: 3:1/],
  ...['counter', 'shift'].map(cls => [cls, '', cls, 'Review needed', /Generated text/]),
  ['Grid', '', '', 'Review needed', /painted layer/]
];
async function scan(browser, dir) {
  const p = await browser.newPage({ viewport: { width: 820, height: 900 } });
  try {
    await p.setContent(
      html +
        controls
          .map(
            ([name, layer, cls]) =>
              '<section class="' +
              (name === 'Grid' ? 'grid' : '') +
              '">' +
              (layer ? '<div class="' + layer + '"></div>' : '') +
              '<button class="' +
              cls +
              '" aria-label="' +
              name +
              '" data-note="Required">Label</button></section>'
          )
          .join('')
    );
    for (const name of [...scriptGroup('rendered', dir), 'svg-ink.js', 'reuse.js', 'comparison.js'])
      await p.addScriptTag({ path: path.join(dir, name) });
    const image = 'data:image/png;base64,' + (await p.screenshot()).toString('base64');
    const code = readScanner(dir);
    async function perform(reuse) {
      await p.evaluate(
        ({ reuse, image }) => {
          globalThis.pageContrast = {
            ...globalThis.pageContrast,
            scanInput: { options: { mode: 'scan', reuse }, image: image, stableRect: () => true }
          };
        },
        { reuse, image }
      );
      return p.evaluate(code);
    }
    const rows = await perform(false);
    assert.deepEqual(
      await perform(true),
      rows,
      'Each occurrence must keep its own visual evidence'
    );
    return rows;
  } finally {
    await p.close();
  }
}
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: true });
  try {
    if (process.argv[2]) {
      const old = await scan(b, process.argv[2]);
      assert.match(old[1], /Solid \| Pass\n[\s\S]*18\.883/);
      assert.match(old[5], /gen \| Pass\n[\s\S]*3\.545[\s\S]*Expected: 3:1/);
      console.log('1.8.0 reproduced both false passes.');
    }
    const rows = await scan(b, current);
    for (const [i, [name, , , status, reason]] of controls.entries()) {
      assert.ok(rows[i].split('\n')[0].endsWith(name + ' | ' + status), rows[i]);
      assert.match(rows[i], reason);
    }
    console.log(
      '1.9.0: sibling 1.000:1 Fail; Required 3.545:1 Fail at 4.5:1; all ' +
        rows.length +
        ' cases verified with reuse on and off.'
    );
  } finally {
    await b.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
