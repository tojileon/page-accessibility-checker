// Structured JSON report metadata: deterministic IDs, sanitized HTML snippets,
// shadow/frame locators, structured contrast metrics and restored-state fallback.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright-core');
const readScanner = require('../scripts/read-scanner.cjs');
const scriptGroup = require('../scripts/script-group.cjs');
const directory = path.resolve(__dirname, '../extension');

const markup = `<!doctype html><html lang="en"><title>JSON Metadata</title>
  <style>body{background:white;font:16px Arial;margin:16px}</style>
  <main>
    <p id="body" style="color:#888">Body text below 4.5:1</p>
    <p id="large" style="color:#aaa;font-size:24px">Large text below 3:1</p>
    <p id="midGray" style="color:#eee;background:#777">Mid gray background</p>
    <p id="flat" style="color:#7a7a7a;background:#777">Gray on gray</p>
    <p id="hidden" style="color:#fff;background:#fff" aria-hidden="true">Hidden words</p>
    <button id="iconBtn" aria-label="Menu" data-testid="menu-btn" style="background:white;border:0">
      <svg width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" fill="#ccc"/></svg>
    </button>
    <input id="email" type="email" value="alice@secret.test" data-initial-value="typed-secret" class="field" data-testid="email-input">
    <input id="pw" type="password" value="hunter2">
    <input id="submitBtn" type="submit" value="Send">
    <div id="editor" contenteditable="true" value="secret-attr" aria-valuetext="secret-vt" aria-valuenow="42" role="textbox">Typed secret text</div>
    <a id="resetLink" href="https://user:pass@app.example/reset?token=supersecret#access_token=jwt123" data-csrf="csrf-val" hx-headers='{"X-Auth":"secret"}' data-testid="reset-link">Reset</a>
    <a id="skipLink" href="#main">Skip to main</a>
    <img id="dataImg" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" alt="">
    <div id="host"></div>
    <div id="outerHost"></div>
    <iframe id="prefsFrame" title="Preferences" style="width:220px;height:80px;border:0"
      srcdoc="<button id='insideBtn' class='inner'>Edit</button><div id='frameHost'></div>"></iframe>
  </main>
  <script>
    const s1 = document.getElementById('host').attachShadow({ mode: 'open' });
    s1.innerHTML = '<button id="shadowBtn" class="shadow-cta" data-testid="shadow-save">Save</button>';
    const s2 = document.getElementById('outerHost').attachShadow({ mode: 'open' });
    s2.innerHTML = '<div id="innerHost"></div>';
    const s3 = s2.getElementById('innerHost').attachShadow({ mode: 'open' });
    s3.innerHTML = '<button id="deepBtn">Deep</button>';
    const frame = document.getElementById('prefsFrame');
    frame.addEventListener('load', () => {
      const fh = frame.contentDocument.getElementById('frameHost');
      const fs = fh.attachShadow({ mode: 'open' });
      fs.innerHTML = '<button id="frameShadowBtn">Frame shadow</button>';
    });
  </script></html>`;

const channel = v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const luminance = hex => {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)
    .map(c => channel(parseInt(c, 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
};
const ratio = (a, b) => Math.max(luminance(a), luminance(b)) / Math.min(luminance(a), luminance(b));

async function loadScripts(page) {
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
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  try {
    const source = readScanner(directory);

    async function scanContrast(level) {
      const page = await browser.newPage({ viewport: { width: 1024, height: 900 } });
      await page.route('https://fixture.test/', route =>
        route.fulfill({ contentType: 'text/html', body: markup })
      );
      await page.goto('https://fixture.test/', { waitUntil: 'load' });
      await loadScripts(page);
      const ids = ['text', 'graphic'];
      await page.evaluate(
        ({ ids, level }) => {
          globalThis.wcagAudit.begin(ids, 'Contrast', level, false);
          globalThis.pageContrast = {
            ...globalThis.pageContrast,
            scanInput: { options: { mode: 'scan', level, reuse: false, auditChecks: ids } }
          };
        },
        { ids, level }
      );
      await page.evaluate(source);
      const output = await page.evaluate(ids => {
        globalThis.wcagAudit.finish(ids, 'Contrast');
        const first = globalThis.wcagPanel.currentResults(location.href, 'Contrast');
        const second = globalThis.wcagPanel.currentResults(location.href, 'Contrast');
        const snap = globalThis.wcagAudit.snapshot();
        return { first, second, snap };
      }, ids);
      await page.close();
      return output;
    }

    // 1. AA structured contrast metrics, determinism and location metadata.
    const { first: aa, second: aaAgain, snap } = await scanContrast('AA');
    assert.equal(aa.schema, 'page-accessibility-checker/results@1');
    assert.deepEqual(
      aa.findings.map(f => [f.id, f.locations.map(l => l.id)]),
      aaAgain.findings.map(f => [f.id, f.locations.map(l => l.id)]),
      'finding and location IDs are deterministic across repeated reads'
    );
    const findingIds = aa.findings.map(f => f.id);
    assert.equal(new Set(findingIds).size, findingIds.length, 'finding IDs are unique');

    const bySelector = (report, check, sel) =>
      report.findings.find(f => f.check === check && f.locations.some(l => l.selector === sel));

    const bodyFinding = bySelector(aa, 'text', '#body');
    assert.ok(bodyFinding, '#body contrast finding present');
    assert.match(bodyFinding.id, /^text-[0-9a-f]{12}$/);
    assert.equal(bodyFinding.fixConfidence, 'direct');
    assert.equal(bodyFinding.contrast.level, 'AA');
    assert.equal(bodyFinding.contrast.required, 4.5);
    assert.equal(bodyFinding.contrast.foreground, '#888888');
    assert.equal(bodyFinding.contrast.background, '#ffffff');
    assert.ok(bodyFinding.contrast.ratio < 4.5);
    assert.equal(bodyFinding.contrast.suggestedForeground.color, '#767676');
    assert.equal(bodyFinding.contrast.suggestedForeground.swapsLightness, false);
    assert.ok(ratio(bodyFinding.contrast.suggestedForeground.color, '#ffffff') >= 4.5);
    assert.equal(bodyFinding.contrast.suggestedBackground, undefined);
    assert.equal(bodyFinding.contrast.needsBothChanges, undefined);
    const bodyLoc = bodyFinding.locations[0];
    assert.match(bodyLoc.id, /^loc-[0-9a-f]{12}$/);
    assert.equal(bodyLoc.tag, 'p');
    assert.equal(bodyLoc.html, '<p id="body" style="color:#888">');
    assert.ok(bodyLoc.rect.width > 0 && bodyLoc.rect.height > 0);

    const midGray = bySelector(aa, 'text', '#midGray');
    assert.equal(midGray.contrast.suggestedForeground.swapsLightness, true);
    assert.ok(midGray.contrast.suggestedBackground, '#midGray offers background alternative');
    assert.ok(ratio('#eeeeee', midGray.contrast.suggestedBackground.color) >= 4.5);

    const large = bySelector(aa, 'text', '#large');
    assert.equal(large.contrast.required, 3);
    assert.ok(ratio(large.contrast.suggestedForeground.color, '#ffffff') >= 3);

    const icon = bySelector(aa, 'graphic', '#iconBtn');
    assert.equal(icon.contrast.level, 'AA');
    assert.equal(icon.contrast.required, 3);
    assert.ok(icon.contrast.suggestedForeground.ratio >= 3);
    assert.match(icon.locations[0].html, /data-testid="menu-btn"/);

    const hidden = bySelector(aa, 'text', '#hidden');
    assert.equal(hidden.status, 'review');
    assert.equal(hidden.fixConfidence, undefined);
    assert.equal(hidden.contrast.foreground, '#ffffff');
    assert.equal(hidden.contrast.background, '#ffffff');
    assert.equal(hidden.contrast.suggestedForeground, undefined);

    // 2. AAA structured contrast metrics (no fg passes on midGray, needsBothChanges on flat).
    const { first: aaa } = await scanContrast('AAA');
    const aaaMid = bySelector(aaa, 'text', '#midGray');
    assert.equal(aaaMid.contrast.level, 'AAA');
    assert.equal(aaaMid.contrast.required, 7);
    assert.equal(aaaMid.contrast.suggestedForeground, undefined);
    assert.ok(ratio('#eeeeee', aaaMid.contrast.suggestedBackground.color) >= 7);

    const aaaFlat = bySelector(aaa, 'text', '#flat');
    assert.equal(aaaFlat.contrast.level, 'AAA');
    assert.equal(aaaFlat.contrast.required, 7);
    assert.equal(aaaFlat.contrast.suggestedForeground, undefined);
    assert.equal(aaaFlat.contrast.suggestedBackground, undefined);
    assert.equal(aaaFlat.contrast.needsBothChanges, true);

    // 3. Restored findings after reload keep IDs and contrast, and handle removed elements safely.
    const reloadPage = await browser.newPage({ viewport: { width: 1024, height: 900 } });
    await reloadPage.route('https://fixture.test/', route =>
      route.fulfill({ contentType: 'text/html', body: markup })
    );
    await reloadPage.goto('https://fixture.test/', { waitUntil: 'load' });
    await loadScripts(reloadPage);
    const restored = await reloadPage.evaluate(saved => {
      document.getElementById('large').remove();
      globalThis.wcagAudit.restore(saved);
      globalThis.wcagAudit.show('Contrast');
      return globalThis.wcagPanel.currentResults(location.href, 'Contrast');
    }, snap);
    const restoredBody = bySelector(restored, 'text', '#body');
    assert.equal(restoredBody.id, bodyFinding.id);
    assert.equal(restoredBody.locations[0].id, bodyLoc.id);
    assert.equal(restoredBody.locations[0].html, '<p id="body" style="color:#888">');
    assert.deepEqual(restoredBody.contrast, bodyFinding.contrast);
    const restoredLarge = restored.findings.find(f => f.id === large.id);
    assert.ok(restoredLarge, 'removed element finding still reported after reload');
    assert.equal(restoredLarge.locations[0].selector, undefined);
    assert.equal(restoredLarge.locations[0].html, undefined);
    assert.equal(restoredLarge.locations[0].tag, 'p');
    assert.deepEqual(restoredLarge.contrast, large.contrast);

    // 4. Privacy-safe HTML snippets, shadowPath, framePath/frameSelector, fixConfidence.
    const domAudit = await reloadPage.evaluate(() => {
      const frameDoc = document.getElementById('prefsFrame').contentDocument;
      const frameBtn = frameDoc.getElementById('insideBtn');
      const frameShadowBtn = frameDoc
        .getElementById('frameHost')
        .shadowRoot.getElementById('frameShadowBtn');
      const shadowBtn = document.getElementById('host').shadowRoot.getElementById('shadowBtn');
      const deepBtn = document
        .getElementById('outerHost')
        .shadowRoot.getElementById('innerHost')
        .shadowRoot.getElementById('deepBtn');
      const make = (el, rule, status, fix, label) => ({
        status,
        rule,
        criterion: '4.1.2 A',
        title: rule,
        label,
        element: el,
        selector: el.getRootNode() === document && el.id ? '#' + el.id : '',
        evidence: 'Sample evidence for ' + label,
        fix
      });
      const state = {
        title: 'JSON Metadata',
        url: location.href,
        pageState: 'Synthetic',
        checks: [
          {
            id: 'widget',
            label: 'Widget roles and states',
            criterion: '4.1.2 A',
            time: '2026-12-02T00:00:00Z',
            findings: [
              make(document.getElementById('email'), 'label', 'fail', 'Add a label.', 'Email'),
              make(document.getElementById('pw'), 'label', 'fail', 'Add a label.', 'Password'),
              make(
                document.getElementById('submitBtn'),
                'input-button-name',
                'fail',
                'Set value.',
                'Send'
              ),
              make(
                document.getElementById('editor'),
                'aria-input-field-name',
                'review',
                'If this is an editor, add a label.',
                'Editor'
              ),
              make(
                document.getElementById('dataImg'),
                'image-alt',
                'fail',
                'Add alt text.',
                'Data image'
              ),
              make(shadowBtn, 'button-name', 'fail', 'Name button.', 'Shadow save'),
              make(deepBtn, 'button-name', 'fail', 'Name button.', 'Deep'),
              make(frameBtn, 'button-name', 'fail', 'Name button.', 'Frame edit'),
              make(frameShadowBtn, 'button-name', 'fail', 'Name button.', 'Frame shadow'),
              make(
                document.getElementById('resetLink'),
                'link-name',
                'fail',
                'Name link.',
                'Reset link'
              ),
              make(
                document.getElementById('skipLink'),
                'link-name',
                'review',
                'Check link.',
                'Skip link'
              )
            ]
          }
        ]
      };
      const firstRun = globalThis.wcagUi.report.data(state);
      // Changing evidence slightly must keep the location ID identical.
      state.checks[0].findings[5].evidence = 'Updated evidence for Shadow save';
      const secondRun = globalThis.wcagUi.report.data(state);
      return { firstRun, secondRun };
    });

    const locFor = (report, label) =>
      report.findings.flatMap(f => f.locations).find(l => l.label === label);
    const findingFor = (report, label) =>
      report.findings.find(f => f.locations.some(l => l.label === label));

    // Privacy sanitization
    const emailLoc = locFor(domAudit.firstRun, 'Email');
    assert.ok(!emailLoc.html.includes('alice@secret.test'), 'email value omitted');
    assert.ok(!emailLoc.html.includes('typed-secret'), 'editable data-initial-value omitted');
    assert.ok(!emailLoc.html.includes('value='), 'email value attribute omitted');
    assert.match(emailLoc.html, /data-testid="email-input"/);

    const resetLoc = locFor(domAudit.firstRun, 'Reset link');
    assert.ok(!resetLoc.html.includes('supersecret'), 'URL query token redacted');
    assert.ok(!resetLoc.html.includes('jwt123'), 'URL hash token redacted');
    assert.ok(!resetLoc.html.includes('user:pass'), 'URL credentials redacted');
    assert.ok(!resetLoc.html.includes('csrf-val'), 'data-csrf attribute omitted');
    assert.ok(!resetLoc.html.includes('X-Auth'), 'hx-headers attribute omitted');
    assert.match(resetLoc.html, /href="https:\/\/app\.example\/reset\?…"/);
    assert.match(resetLoc.html, /data-testid="reset-link"/);

    const skipLoc = locFor(domAudit.firstRun, 'Skip link');
    assert.match(skipLoc.html, /href="#main"/, 'harmless same-page anchor fragment preserved');

    const pwLoc = locFor(domAudit.firstRun, 'Password');
    assert.ok(!pwLoc.html.includes('hunter2'), 'password value omitted');

    const submitLoc = locFor(domAudit.firstRun, 'Send');
    assert.match(submitLoc.html, /value="Send"/, 'submit button value preserved');

    const editorFinding = findingFor(domAudit.firstRun, 'Editor');
    assert.equal(editorFinding.fixConfidence, 'conditional');
    const editorLoc = editorFinding.locations[0];
    assert.equal(editorLoc.role, 'textbox');
    assert.ok(!editorLoc.html.includes('Typed secret text'), 'contenteditable text omitted');
    assert.ok(!editorLoc.html.includes('secret-attr'), 'contenteditable value attr omitted');
    assert.ok(!editorLoc.html.includes('secret-vt'), 'editable aria-valuetext omitted');
    assert.ok(!editorLoc.html.includes('aria-valuenow'), 'editable aria-valuenow omitted');

    const imgLoc = locFor(domAudit.firstRun, 'Data image');
    assert.match(imgLoc.html, /src="data:image\/png;base64,iV…"/);
    assert.match(imgLoc.html, /alt=""/);
    assert.ok(imgLoc.html.length <= 240);

    // Shadow DOM & nested shadow DOM
    const shadowLoc = locFor(domAudit.firstRun, 'Shadow save');
    assert.equal(shadowLoc.selector, undefined, 'shadow element omits top-document selector');
    assert.deepEqual(shadowLoc.shadowPath, ['#host', '#shadowBtn']);
    assert.match(shadowLoc.html, /data-testid="shadow-save"/);
    assert.ok(shadowLoc.rect.width > 0 && shadowLoc.rect.height > 0);
    assert.equal(
      shadowLoc.id,
      locFor(domAudit.secondRun, 'Shadow save').id,
      'location ID stays stable when evidence changes'
    );

    const deepLoc = locFor(domAudit.firstRun, 'Deep');
    assert.equal(deepLoc.selector, undefined);
    assert.deepEqual(deepLoc.shadowPath, ['#outerHost', '#innerHost', '#deepBtn']);

    // Same-origin iframe and shadow DOM inside iframe
    const frameLoc = locFor(domAudit.firstRun, 'Frame edit');
    assert.equal(frameLoc.selector, undefined, 'iframe element omits top-document selector');
    assert.deepEqual(frameLoc.framePath, ['#prefsFrame']);
    assert.equal(frameLoc.frameSelector, '#insideBtn');
    assert.equal(frameLoc.html, '<button id="insideBtn" class="inner">');
    assert.ok(frameLoc.rect.width > 0 && frameLoc.rect.height > 0);

    const frameShadowLoc = locFor(domAudit.firstRun, 'Frame shadow');
    assert.equal(frameShadowLoc.selector, undefined);
    assert.deepEqual(frameShadowLoc.framePath, ['#prefsFrame']);
    assert.equal(frameShadowLoc.frameSelector, undefined);
    assert.deepEqual(frameShadowLoc.shadowPath, ['#frameHost', '#frameShadowBtn']);

    await reloadPage.close();
    console.log(
      'JSON report metadata verified: deterministic IDs, sanitized HTML snippets, shadowPath, framePath, rect, structured AA/AAA contrast and restored fallback.'
    );
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
