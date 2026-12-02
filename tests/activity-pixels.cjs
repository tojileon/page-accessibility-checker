// Chrome integration test. An optional Windows screenshot replays the four
// actual pixel regions, using generic DOM controls at the recorded coordinates.
const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const current = path.resolve(__dirname, '../extension');
const html = `<style>
body{background:#fff}section{height:32px;position:relative}
button,a[role=button]{color:#999;background:white;border:0}
.back{position:absolute;inset:0;background:#ddd}
.own{position:relative;color:white;background:#386db4;font:18px Arial;border:0;border-radius:2px;padding:4px 8px;width:136px;height:36px}
.image{display:inline-block;position:relative;width:31px;height:28px;border:0;padding:0;background:white url(http://art.test/search.svg) center/contain no-repeat}
.info{padding:0;margin:0;border:0;vertical-align:top;display:block}
.info img{display:block;width:22px;height:24px}
</style>
<div aria-disabled="true"><button>Inherited</button><button aria-disabled="false">Override</button></div>
<div inert><button>Inert</button></div><fieldset disabled><legend><button>Legend</button></legend><button>Fieldset</button></fieldset>
<div class="ui-state-disabled"><a href="#" role="button">Custom flag</a></div>
<button>Active</button><button disabled>Native</button>
<section><input class="image" type="submit" value="" aria-label="Locate"></section>
<section><button class="info" aria-label="Badge A" style="background:#dde7f3"><img src="http://art.test/info.svg"></button></section>
<section><button class="info" aria-label="Badge B" style="background:#f1f1f1"><img src="http://art.test/info.svg"></button></section>
<section><div class="back"></div><input type="button" class="own" value="My action"></section>
<section><div class="back"></div><input type="button" class="own" value="Obscured"><i style="position:absolute;left:40px;top:7px;width:3px;height:22px;background:#999;pointer-events:none"></i></section>
<div id="shadow" aria-disabled="true"></div>
<script>document.querySelector('#shadow').attachShadow({mode:'open'}).innerHTML='<button style="color:#999;background:white">Shadow action</button>';</script>`;
async function runPage(browser, dir, replay) {
  const page = await browser.newPage({
    viewport: replay ? { width: 3840, height: 2088 } : { width: 900, height: 700 }
  });
  try {
    await page.route('http://fixture.test/', r =>
      r.fulfill({ contentType: 'text/html', body: html })
    );
    await page.route('http://art.test/**', r =>
      r.fulfill({
        contentType: 'image/svg+xml',
        body: r.request().url().endsWith('info.svg')
          ? '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="24"><circle cx="11" cy="12" r="9" fill="#4275b7"/><path fill="white" d="M10 7h3v2h-3zm0 4h3v6h-3z"/></svg>'
          : '<svg xmlns="http://www.w3.org/2000/svg" width="31" height="28"><path fill="#404040" d="M6 5h12v3H9v8H6zm9 9h3l6 6-2 2-7-6z"/></svg>'
      })
    );
    await page.goto('http://fixture.test/');
    await page.evaluate(() => Promise.all(Array.from(document.images, i => i.decode())));
    if (replay)
      await page.addStyleTag({
        content: `
    section:has(.image){position:fixed;left:3694px;top:191px}
    section:has([aria-label="Badge A"]){position:fixed;left:272px;top:708px}
    section:has([aria-label="Badge B"]){position:fixed;left:764px;top:632px}
    [aria-label="Badge B"] img{width:23px;height:26px}
    section:has(.own):not(:has(i)){position:fixed;left:494px;top:1967px;width:136px;height:36px}
  `
      });
    if (replay) await page.locator('[value="My action"]').evaluate(n => (n.value = 'Custom Data'));
    for (const file of [
      'comparison.js',
      'reports.js',
      ...scriptGroup('rendered', dir),
      'reuse.js',
      'svg-ink.js'
    ])
      await page.addScriptTag({ path: path.join(dir, file) });
    const shot =
      'data:image/png;base64,' +
      (replay ? fs.readFileSync(replay) : await page.screenshot()).toString('base64');
    async function scan(reuse) {
      await page.evaluate(
        ({ shot, reuse }) => {
          globalThis.pageContrast = {
            ...globalThis.pageContrast,
            scanInput: { options: { mode: 'scan', reuse }, stableRect: () => true, image: shot }
          };
        },
        { shot, reuse }
      );
      return page.evaluate(readScanner(dir));
    }
    const rows = await scan(false);
    assert.deepEqual(await scan(true), rows);
    if (!replay && dir === current) {
      const fringeProof = await page.locator('[value="My action"]').evaluate(async node => {
        const canvas = document.createElement('canvas');
        canvas.width = innerWidth;
        canvas.height = innerHeight;
        const ctx = canvas.getContext('2d');
        const rect = node.getBoundingClientRect();
        const x = Math.floor(rect.left + rect.width / 2);
        const y = Math.floor(rect.top + rect.height / 2);
        async function confirms(middle) {
          ctx.fillStyle = '#386db4';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x + 2, y + 1, 3, 1);
          ctx.fillStyle = '#446db4';
          ctx.fillRect(x, y, 1, 1);
          ctx.fillStyle = middle;
          ctx.fillRect(x + 1, y, 1, 1);
          const sampler = await globalThis.pageContrast.rendered(canvas.toDataURL());
          return sampler.confirmsLabel(node, [255, 255, 255], [56, 109, 180]);
        }
        return [await confirms('#dfbfc6'), await confirms('#386db4'), await confirms('#386db6')];
      });
      assert.deepEqual(
        fringeProof,
        [true, false, false],
        'Only a connected, increasing fringe is text'
      );
      await page
        .locator('button')
        .filter({ hasText: 'Inherited' })
        .evaluate(n => n.parentElement.removeAttribute('aria-disabled'));
      assert.ok(
        (await scan(true)).some(r => /Inherited \| Fail\n/.test(r)),
        'An enabled occurrence is reassessed'
      );
    }
    return Object.fromEntries(rows.map(r => [r.split(' | ')[0].replace(/^\d+\. /, ''), r]));
  } finally {
    await page.close();
  }
}
(async () => {
  const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN });
  try {
    if (process.argv[2]) {
      const old = await runPage(b, process.argv[2]);
      for (const name of ['Inherited', 'Inert', 'Custom flag'])
        assert.match(old[name], /\| Fail\n/);
      for (const name of ['Locate', 'Badge A', 'Badge B', 'My action'])
        assert.match(old[name], /\| Review needed\n/);
      console.log(
        'Prior extension reproduced false disabled failures and four unresolved color checks.'
      );
    }
    const live = await runPage(b, current);
    for (const name of ['Inherited', 'Inert', 'Shadow action', 'Fieldset', 'Native'])
      assert.match(live[name], /\| Exempt\n/);
    for (const name of ['Active', 'Legend', 'Override']) assert.match(live[name], /\| Fail\n/);
    assert.match(live['Custom flag'], /\| Review needed\n.*Activity state/);
    assert.match(live.Obscured, /\| Review needed\n/);
    function expect(rows, name, ratio) {
      assert.ok(rows[name]?.split('\n')[0].endsWith(' | Pass'), rows[name]);
      assert.ok(rows[name].includes(ratio + ':1'), rows[name]);
    }
    for (const replay of [
      null,
      ...(process.env.CONTRAST_WINDOWS_PNG ? [process.env.CONTRAST_WINDOWS_PNG] : [])
    ]) {
      const rows = replay ? await runPage(b, current, replay) : live;
      expect(rows, 'Locate', '10.368');
      expect(rows, 'Badge A', '4.709');
      expect(rows, 'Badge A', '3.767');
      expect(rows, 'Badge B', '4.709');
      expect(rows, 'Badge B', '4.169');
      expect(rows, replay ? 'Custom Data' : 'My action', '5.231');
      console.log(
        (replay ? 'Windows capture replay' : 'Live Chrome capture') +
          ': search 10.368, badge ink 4.709, surrounding surfaces 3.767 and 4.169, button label 5.231. Reuse modes agree.'
      );
    }
  } finally {
    await b.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
