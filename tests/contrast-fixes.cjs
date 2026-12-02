// Contrast fixes name the threshold each element failed: 4.5:1 for body text,
// 3:1 for large text and graphics, and 7:1 for body text at AAA.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright-core');
const readScanner = require('../scripts/read-scanner.cjs');
const scriptGroup = require('../scripts/script-group.cjs');
const directory = path.resolve(__dirname, '../extension');

const markup = `<!doctype html><html lang="en"><title>Thresholds</title>
  <style>body{background:white;font:16px Arial}</style>
  <main><p id="body" style="color:#888">Body text below 4.5:1</p>
  <p id="large" style="color:#aaa;font-size:24px">Large text below 3:1</p>
  <p id="largeOk" style="color:#888;font-size:24px">Large text above 3:1</p>
  <p id="brand" style="color:#4a90e2">Brand blue text</p>
  <p id="aaa" style="color:#666">Body text below 7:1</p>
  <p id="midGray" style="color:#eee;background:#777">Mid gray background</p>
  <p id="flat" style="color:#7a7a7a;background:#777">Gray on gray</p>
  <button aria-label="Menu" style="background:white;border:0"><svg width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" fill="#ccc"/></svg></button>
  </main></html>`;

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  try {
    const source = readScanner(directory);
    async function fixes(level) {
      const page = await browser.newPage();
      await page.setContent(markup);
      for (const file of [
        'vendor/axe.min.js',
        'audit-axe.js',
        'results-shell.js',
        'language.js',
        'audit-checks.js',
        ...scriptGroup('auditPanel', directory),
        'audit-controls.js',
        'audit-fields.js',
        'audit-structure.js',
        'audit-focus.js',
        'audit-content.js',
        'reports.js',
        'reuse.js',
        'comparison.js',
        'svg-ink.js',
        ...scriptGroup('rendered', directory)
      ])
        await page.addScriptTag({ path: path.join(directory, file) });
      const ids = ['text', 'graphic'];
      await page.evaluate(
        ({ ids, level }) => {
          globalThis.wcagAudit.begin(ids, 'Thresholds', level);
          globalThis.pageContrast = {
            ...globalThis.pageContrast,
            scanInput: { options: { mode: 'scan', level, reuse: false, auditChecks: ids } }
          };
        },
        { ids, level }
      );
      await page.evaluate(source);
      const findings = await page.evaluate(ids => {
        const { wcagAudit } = globalThis;
        wcagAudit.finish(ids, 'Thresholds');
        return wcagAudit
          .snapshot()
          .states.find(s => s.pageState === 'Thresholds')
          .checks.flatMap(c => c.findings.map(f => ({ check: c.id, ...f })))
          .filter(f => f.status === 'fail')
          .map(({ check, selector, fix }) => ({ check, selector, fix }));
      }, ids);
      await page.close();
      return findings;
    }
    const fixFor = (findings, check, selector) => {
      const found = findings.filter(f => f.check === check && f.selector === selector);
      assert.ok(found.length, check + ' ' + selector + ' fails');
      return found.map(f => f.fix);
    };

    // An independent WCAG ratio, so the example is not checked by its own code.
    const channel = v =>
      v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
    const luminance = hex => {
      const [r, g, b] = hex
        .slice(1)
        .match(/../g)
        .map(c => channel(parseInt(c, 16)));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
    };
    const ratio = (a, b) =>
      Math.max(luminance(a), luminance(b)) / Math.min(luminance(a), luminance(b));
    // An independent OKLCH conversion: [lightness, chroma, hue in degrees].
    function oklch(hex) {
      const [r, g, b] = hex
        .slice(1)
        .match(/../g)
        .map(c => channel(parseInt(c, 16)));
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
      const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
      const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
      const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
      const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
      return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        Math.hypot(a, bb),
        (Math.atan2(bb, a) * 180) / Math.PI
      ];
    }
    // Checks the threshold and example color; returns the suggested foreground.
    function example(fix, min, name) {
      assert.match(fix, new RegExp('reach at least ' + min.replace('.', '\\.') + ':1\\.'), name);
      const [, fg, bg, stated] =
        /For example, (#[0-9a-f]{6}) on (#[0-9a-f]{6}) gives ([\d.]+):1\.$/.exec(fix) || [];
      assert.ok(fg, name + ' gives an example color: ' + fix);
      assert.ok(ratio(fg, bg) >= Number(min), name + ' example meets ' + min + ':1');
      assert.ok(Number(stated) >= Number(min) && Number(stated) <= ratio(fg, bg), name + ' ratio');
      return fg;
    }
    // Checks the background example that keeps the measured foreground.
    function backgroundExample(fix, min, foreground, name) {
      const [, fg, bg, stated] =
        /Keeping the foreground (#[0-9a-f]{6}), a background of (#[0-9a-f]{6}) gives ([\d.]+):1\.$/.exec(
          fix
        ) || [];
      assert.equal(fg, foreground, name + ' keeps the foreground: ' + fix);
      assert.ok(ratio(fg, bg) >= Number(min), name + ' background meets ' + min + ':1');
      assert.ok(Number(stated) >= Number(min) && Number(stated) <= ratio(fg, bg), name + ' ratio');
      return bg;
    }

    const aa = await fixes('AA');
    for (const fix of fixFor(aa, 'text', '#body')) {
      assert.match(
        fix,
        /For example, #767676 on #ffffff gives 4\.54:1\.$/,
        'nearest gray to #888888, with no background example'
      );
      example(fix, '4.5', '#body at AA');
    }
    // Light text on mid gray only passes as near-black text, which inverts the
    // design, so a darker background that keeps the light text is offered too.
    for (const fix of fixFor(aa, 'text', '#midGray')) {
      assert.match(
        fix,
        /For example, #[0-9a-f]{6} on #777777 gives [\d.]+:1, but it swaps which color is lighter\./
      );
      backgroundExample(fix, '4.5', '#eeeeee', '#midGray at AA');
    }
    for (const fix of fixFor(aa, 'text', '#large')) example(fix, '3', '#large at AA');
    // A brand blue keeps its hue and chroma. Blending it toward black instead
    // gives #3e78bd, which loses about an eighth of its chroma.
    for (const fix of fixFor(aa, 'text', '#brand')) {
      const [, chroma, hue] = oklch(example(fix, '4.5', '#brand at AA'));
      const [, brandChroma, brandHue] = oklch('#4a90e2');
      assert.ok(Math.abs(hue - brandHue) < 2, '#brand keeps its hue: ' + fix);
      assert.ok(chroma >= brandChroma * 0.95, '#brand keeps its chroma: ' + fix);
    }
    assert.ok(!aa.some(f => f.selector === '#largeOk'), 'Large text above 3:1 passes at AA');
    const graphic = aa.filter(f => f.check === 'graphic');
    assert.ok(graphic.length, 'the icon fails');
    for (const { fix } of graphic) assert.match(fix, /reach at least 3:1\./, 'icon');

    const aaaFindings = await fixes('AAA');
    for (const fix of fixFor(aaaFindings, 'text', '#aaa')) example(fix, '7', '#aaa at AAA');
    // Neither black nor white reaches 7:1 on a mid gray, so only a background is offered.
    for (const fix of fixFor(aaaFindings, 'text', '#midGray')) {
      assert.match(fix, /No foreground color reaches 7:1 on #777777\. Keeping/);
      backgroundExample(fix, '7', '#eeeeee', '#midGray at AAA');
    }
    // A mid gray on a mid gray cannot reach 7:1 by changing either color alone.
    for (const fix of fixFor(aaaFindings, 'text', '#flat'))
      assert.match(
        fix,
        /No foreground color reaches 7:1 on #777777\. No background color reaches 7:1 with #7a7a7a, so change both colors\.$/
      );
    console.log(
      'Contrast fixes name 4.5:1 body, 3:1 large text and graphic, and 7:1 AAA thresholds, with passing foreground and background examples.'
    );
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
