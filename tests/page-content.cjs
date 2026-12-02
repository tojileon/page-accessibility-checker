// Exercise page content through the same scan code used by the toolbar.
const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const directory = path.resolve(__dirname, '../extension');
async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage();
    await page.setContent(`<style>
      body{font:16px Arial;color:#222;background:white}
      .weak{color:#999}.large{font-size:24px;color:#777}svg,img,canvas,label{display:block}
      .note::after{content:"Required";color:#999;font:16px Arial}
      </style>
      <h2 class="large">Publications</h2>
      <table><caption>Quarterly revenue</caption><tr><th>Month</th><td><span class="weak">February</span></td></tr></table>
      <p style="color:color(srgb .466667 .466667 .466667)">Modern threshold fail</p>
      <p style="color:color(srgb .462745 .462745 .462745)">Modern threshold pass</p>
      <p style="color:oklch(0 0 0 / 0.5);background:lab(100% 0 0)">Modern translucent</p>
      <p style="color:color-mix(in oklab,black,black);background:color(display-p3 1 1 1)">Color mix</p>
      <svg role="img" aria-label="P3 ink" width="30" height="20"><circle fill="color(display-p3 .7 .3 .2)" cx="8" cy="8" r="6"/></svg>
      <dl><dt>Method</dt><dd>Cash basis</dd></dl>
      <div>Score <span class="weak">42 points</span> <button>Details button</button></div>
      <span style="position:absolute;clip:rect(0,0,0,0)">Screen reader instruction</span>
      <div role="heading" style="font-size:16px;font-weight:normal;color:#777">Compact heading</div>
      <p>Mixed <span class="weak">weak phrase</span> and <a href="#">Details</a></p>
      <p><a href="#">Only link</a></p><p hidden>Hidden draft</p>
      <label class="weak" for="topic">Topic</label><input id="topic">
      <label class="weak" for="archive">Archived</label><input disabled id="archive">
      <div id="tag" class="weak">Custom field label</div><input aria-labelledby="tag">
      <p class="note"></p>
      <svg role="img" aria-label="Low contrast arrow" width="30" height="20"><path fill="#999" d="M0 4h10V0l10 7-10 7v-4H0z"/></svg>
      <div role="img" aria-label="Bus route"><svg width="30" height="20"><rect width="15" height="10" fill="#111"/></svg></div>
      <svg aria-label="Two routes" width="40" height="20"><rect width="15" height="8" fill="#111"/><rect y="9" width="15" height="8" fill="red"/></svg>
      <canvas role="img" aria-label="Map"></canvas>
      <svg aria-hidden="true" aria-label="Ornament" width="30" height="20"><circle r="8"/></svg>
      <img alt="" width="10" height="10">
      <button><span>Send</span><svg aria-label="Send icon" width="12" height="12"><rect width="8" height="8"/></svg></button>
      <div id="shadow"></div><iframe srcdoc="<body style='background:white'><p style='color:#999'>Frame text</p>"></iframe>`);
    await page
      .locator('#shadow')
      .evaluate(
        n => (n.attachShadow({ mode: 'open' }).innerHTML = '<p style="color:#999">Shadow text</p>')
      );
    for (const file of ['comparison', 'reports', 'reuse', 'svg-ink'])
      await page.addScriptTag({ path: path.join(directory, file + '.js') });
    const code = readScanner(directory);
    async function scan(level, reuse) {
      await page.evaluate(
        settings => {
          globalThis.pageContrast = {
            ...globalThis.pageContrast,
            scanInput: { options: settings }
          };
        },
        {
          mode: 'scan',
          level,
          reuse
        }
      );
      return page.evaluate(code);
    }
    const rows = await scan('AA', true);
    assert.deepEqual(rows, await scan('AA', false));
    const aaa = await scan('AAA', true);
    function find(list, prefix) {
      const result = list.filter(line => line.replace(/^\d+\. /, '').startsWith(prefix));
      assert.equal(result.length, 1, prefix + ' in ' + list.join('\n'));
      return result[0];
    }
    for (const [name, status, pattern] of [
      ['Caption · Quarterly revenue', 'Pass', /18\.883|15\.910/],
      ['Table header · Month', 'Pass', /Expected: 4\.5:1/],
      ['Text · February', 'Fail', /2\.849/],
      ['Paragraph · Modern threshold fail', 'Fail', /4\.478:1/],
      ['Paragraph · Modern threshold pass', 'Pass', /4\.542:1/],
      ['Paragraph · Modern translucent', 'Fail', /#808080 on #ffffff/],
      ['Paragraph · Color mix', 'Pass', /21\.000:1/],
      ['Graphic · P3 ink', 'Pass', /#c14429 on #ffffff/],
      ['Term · Method', 'Pass', /Expected: 4\.5:1/],
      ['Description · Cash basis', 'Pass', /Expected: 4\.5:1/],
      ['Text · 42 points', 'Fail', /2\.849/],
      ['Text · Score', 'Pass', /Expected: 4\.5:1/],
      ['Heading · Publications', 'Pass', /4\.478:1.*Expected: 3:1/],
      ['Heading · Compact heading', 'Fail', /4\.478:1.*Expected: 4\.5:1/],
      ['Paragraph · Mixed', 'Fail', /2\.849:1/],
      ['Label · Topic', 'Fail', /2\.849:1/],
      ['Label · Archived', 'Exempt', /disabled/i],
      ['Label · Custom field label', 'Fail', /2\.849:1/],
      ['Paragraph |', 'Fail', /Generated text.*2\.849:1/],
      ['Graphic · Low contrast arrow', 'Fail', /2\.849:1.*Expected: 3:1/],
      ['Graphic · Bus route', 'Pass', /18\.883:1/],
      ['Graphic · Two routes', 'Review needed', /mixed/i],
      ['Graphic · Map', 'Review needed', /canvas/i],
      ['Paragraph · Frame text', 'Fail', /2\.849:1/],
      ['Paragraph · Shadow text', 'Fail', /2\.849:1/]
    ]) {
      const row = find(rows, name);
      assert.ok(row.split('\n')[0].endsWith(' | ' + status), row);
      assert.match(row, pattern);
    }
    assert.doesNotMatch(
      rows.join('\n'),
      /Text · Details button|Screen reader instruction|Hidden draft|Ornament|Paragraph · Only link|Graphic · Send icon/
    );
    assert.match(find(aaa, 'Heading · Publications'), /Fail\n.*Expected: 4\.5:1/);
    assert.match(find(aaa, 'Graphic · Low contrast arrow'), /Fail\n.*Expected: 3:1/);
    console.log(
      'Page content: text runs, nested links, generated text, native/ARIA labels, inactive label, single/mixed graphics, frames, shadow DOM, AA/AAA and reuse parity passed.'
    );
  } finally {
    await browser.close();
  }
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
