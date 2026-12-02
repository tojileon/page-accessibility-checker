const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const extension = path.resolve(__dirname, '../extension');

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
    await page.setContent(`<style>
      body{margin:0;background:white;color:#111;font:16px Arial}form{position:relative;margin:25px;width:300px;padding:12px;background:#005588}
      input{width:100%;height:36px;box-sizing:border-box;background:white;border:1px solid white;border-radius:0}
      form button{position:absolute;right:10px;top:12px;width:28px;height:36px;background:transparent;border:0}
      .uneven::before{content:'';position:absolute;pointer-events:none;left:30px;top:9px;width:12px;height:3px;background:#ccc}
      main{padding-top:800px}.symbol::after{content:'✓';position:relative;top:-1px;margin-left:5px;font:16px Arial;color:#999}
      .covered::after{left:-30px}.uncertain::after{transform:rotate(4deg)}
      section{position:relative;margin:20px}a{color:#111}p{color:#888}
    </style><form><input aria-label="Solid field"><button aria-label="Go"></button></form>
    <form class="uneven"><input aria-label="Striped edge"><button aria-label="Go"></button></form>
    <main><section><a href="#" class="symbol">Details</a></section>
    <section><a href="#" class="symbol covered">Intersecting</a></section>
    <p>Detached metadata</p><p style="line-height:16px"><a href="#">Reference</a><br>more news</p></main>`);
    for (const file of [
      'comparison.js',
      'reports.js',
      ...scriptGroup('rendered', extension),
      'reuse.js',
      'svg-ink.js'
    ])
      await page.addScriptTag({ path: path.join(extension, file) });
    const image = 'data:image/png;base64,' + (await page.screenshot()).toString('base64');
    const source = readScanner(extension);
    async function scan(reuse) {
      await page.evaluate(
        ({ reuse, image }) => {
          globalThis.pageContrast = {
            ...globalThis.pageContrast,
            scanInput: { options: { mode: 'scan', reuse }, image: image, stableRect: () => true }
          };
        },
        { reuse, image }
      );
      return page.evaluate(source);
    }
    const all = await scan(false);
    assert.deepEqual(await scan(true), all);
    function row(name) {
      const result = all.find(x => x.split('\n')[0].includes(name));
      assert.ok(result, name);
      return result;
    }
    assert.match(row('Solid field'), /Field boundary \(verified rendered edges\)/);
    assert.doesNotMatch(row('Striped edge'), /verified rendered edges/);
    assert.match(row('Details'), /Fail — Generated symbol.*2\.849:1/);
    assert.match(row('Intersecting'), /Review needed/);
    assert.match(row('Detached metadata'), /Fail — Paragraph.*3\.545:1/);
    assert.match(row('more news'), /Fail — Paragraph.*3\.545:1/);
    const leftovers = await page.evaluate(() => [
      document.querySelectorAll('html > span').length,
      document.adoptedStyleSheets.length,
      scrollY
    ]);
    assert.deepEqual(leftovers, [0, 0, 0]);
    console.log(
      'Offscreen glyph, genuine overlap, label, solid and interrupted field edges, cleanup and reuse verified.'
    );
  } finally {
    await browser.close();
  }
}
run().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
