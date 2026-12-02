const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require('playwright-core');

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage();
    const icon = color =>
      `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path fill="${color}" d="M8 1L15 14H1Z"/></svg>`;
    const sprite =
      '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="32"><path fill="#aaa" d="M3 3h9v9H3z"/><path fill="#333" d="M3 19h9v9H3z"/></svg>';
    const url = 'url("data:image/svg+xml,' + encodeURIComponent(sprite) + '")';
    await page.setContent(`<style>body,button{background:white}.row{display:flex;align-items:center;gap:5px;margin:14px}
      .glyph{display:block;width:16px;height:16px;background-image:linear-gradient(transparent,transparent),${url};
        background-repeat:no-repeat;background-position:0 0,0 -16px}
      .top{background-position:0 -16px,0 0}.wide{background-size:auto,8px 16px}
      .occluded{position:relative}.occluded::after{content:"";position:absolute;inset:0;background:white;pointer-events:none}
      .far{margin-right:150px}</style>
      <div class="row"><span>${icon('#333')}</span><input aria-label="Lookup"></div>
      <div class="row">${icon('#aaa')}<span>42</span></div>
      <div class="row">${icon('#333')}<span>42</span></div>
      <div class="row"><span>${icon('#aaa')}</span><input disabled aria-label="Unavailable"></div>
      <div class="row"><select aria-label="Locale"><option>English</option></select><i class="glyph"></i></div>
      <button aria-label="Top tile"><i class="glyph top"></i></button>
      <button aria-label="Scaled tile"><i class="glyph wide"></i></button>
      <button aria-label="Covered tile" class="occluded"><i class="glyph"></i></button>
      <div class="row"><span class="far">${icon('#aaa')}</span><span>999</span></div>
      <div>${icon('#aaa')}</div>`);
    const dir = path.join(__dirname, '../extension');
    for (const file of [
      'comparison.js',
      'reports.js',
      ...scriptGroup('rendered', dir),
      'reuse.js',
      'svg-ink.js'
    ])
      await page.addScriptTag({ path: path.join(dir, file) });
    const shot = 'data:image/png;base64,' + (await page.screenshot()).toString('base64');
    const script = readScanner(dir);
    async function scan(reuse) {
      await page.evaluate(
        ({ reuse, shot }) => {
          globalThis.pageContrast = {
            ...globalThis.pageContrast,
            scanInput: { options: { mode: 'scan', reuse }, image: shot, stableRect: () => true }
          };
        },
        { reuse, shot }
      );
      return page.evaluate(script);
    }
    const rows = await scan(false);
    assert.deepEqual(await scan(true), rows);
    const labelled = t => rows.filter(r => r.split('\n')[0].includes(t));
    assert.match(labelled('beside Lookup').join(), /Pass — Icon fill.*12\.635:1/);
    assert.deepEqual(
      labelled('beside 42').map(r => r.split('\n')[0].split(' | ').pop()),
      ['Fail', 'Pass']
    );
    assert.match(labelled('beside Unavailable').join(), /Exempt/);
    assert.match(labelled('beside Locale').join(), /Pass — CSS sprite region.*12\.635:1/);
    assert.match(labelled('Top tile').join(), /Fail — CSS sprite region.*2\.323:1/);
    assert.match(labelled('Scaled tile').join(), /Review needed — CSS sprite/);
    assert.match(labelled('Covered tile').join(), /Review needed — CSS sprite/);
    assert.equal(labelled('beside 999').length, 0);
    console.log(
      'Field and metric neighbours, distinct ink, inactive fields, sprite layer coordinates, scaling, occlusion and reuse parity passed.'
    );
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
