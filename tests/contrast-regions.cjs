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
    const plate = '<rect width="80" height="50" fill="white"/>';
    const mark = (x, color) =>
      '<rect x="' + x + '" y="12" width="16" height="16" fill="' + color + '"/>';
    const graphic = (name, shapes) =>
      '<svg width="80" height="50" viewBox="0 0 80 50" role="img" aria-label="' +
      name +
      '">' +
      plate +
      shapes +
      '</svg>';
    await page.setContent(`<style>@font-face{font-family:Roomy;src:local("Arial");ascent-override:135%;descent-override:40%}
      .compact{font:16px/23px Roomy,Arial;color:#222}.compact a{text-underline-offset:3px}
      a{color:#0000ee}body{color:#222;background:white;font:16px Arial}
      .edge{padding:12px;box-shadow:inset 0 -1px #bbb}.deep{box-shadow:inset 0 30px #bbb}
      .tile{display:block;background:white url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8'%3E%3Crect width='8' height='8'/%3E%3C/svg%3E") no-repeat 2px 2px/14px 18px;padding-left:24px}
      .cross{background-position:35px 2px}.clip{position:absolute;clip-path:inset(50%);width:1px;height:1px}.stripes{position:relative}
      .stripes:after{content:"";position:absolute;pointer-events:none;top:6px;left:0;right:0;height:7px;background:black}</style>
      <div class="edge"><a href="#">Clear shadow</a></div>
      <div class="edge deep"><a href="#">Crossing shadow</a></div>
      <a class="tile" href="#">Beside tile</a><a href="#" class="tile cross">Under tile</a>
      <p class="stripes">Overlaid letters – retain review</p>
      <p class="compact">Wrapped text – normal ink<br><a href="#">Neighbouring link</a></p>
      <p class="compact" style="color:#aaa">Faint text – normal spacing<br><a href="#">Other link</a></p>
      <label><input type="radio" class="clip">Radio label</label>
      ${graphic('Separate marks', mark(12, '#222') + mark(50, '#444'))}
      ${graphic('Nested mark', '<rect x="4" y="4" width="64" height="40" fill="#222"/>' + mark(12, '#aaa'))}
      ${graphic('Weak mark', mark(12, '#aaa'))}
      ${graphic('Overlapping marks', mark(12, '#222') + mark(14, '#444'))}
      ${graphic('Rounded background', mark(12, '#222')).replace('<rect width="80"', '<rect rx="20" width="80"')}
      ${graphic('Translucent mark', mark(12, '#222')).replace('x="12"', 'opacity=".6" x="12"')}`);
    await page.evaluate(() => document.fonts.ready);
    const dir = path.join(__dirname, '../extension');
    for (const file of [
      'comparison.js',
      'reports.js',
      ...scriptGroup('rendered', dir),
      'reuse.js',
      'svg-ink.js'
    ])
      await page.addScriptTag({ path: path.join(dir, file) });
    const code = readScanner(dir);
    const scan = async reuse => {
      await page.evaluate(reuse => {
        globalThis.pageContrast = {
          ...globalThis.pageContrast,
          scanInput: { options: { mode: 'scan', reuse } }
        };
      }, reuse);
      return page.evaluate(code);
    };
    const rows = await scan(false);
    assert.deepEqual(await scan(true), rows);
    const check = (name, pattern) => {
      const row = rows.find(r => r.split('\n')[0].includes(name + ' |'));
      assert.ok(row, name);
      assert.match(row, pattern);
    };
    check('Clear shadow', /Pass — Label · Current: 9\.398:1/);
    check('Crossing shadow', /Review needed — Label/);
    check('Beside tile', /Pass — Label/);
    check('Under tile', /Review needed — Label/);
    check('retain review', /Review needed — Paragraph/);
    check('normal ink Neighbouring link', /Pass — Paragraph · Current: 15\.910:1/);
    check('normal spacing Other link', /Fail — Paragraph · Current: 2\.323:1/);
    check('Radio label', /Review needed — Selection indicator/);
    check('Separate marks', /Pass — Graphic on SVG background · Current: 15\.910:1/);
    check(
      'Nested mark',
      /Pass — Graphic on SVG background · Current: [\d.]+:1 \(#aaaaaa on #222222\)/
    );
    check('Weak mark', /Review needed — Graphic on SVG background · Current: 2\.323:1/);
    for (const name of ['Overlapping marks', 'Rounded background', 'Translucent mark'])
      check(name, /Review needed — Icon/);
    console.log(
      'Separated and crossing paint, SVG backplates, custom selection cues, unresolved marks and reuse parity passed.'
    );
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
