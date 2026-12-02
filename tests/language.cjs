const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

async function run() {
  const directory = path.resolve(process.argv[2] || path.join(__dirname, '../extension'));
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html lang="fr"><head><title lang="it">Dettagli della richiesta</title>
      <style>body,button{background:white;color:#999;font:18px Arial}</style></head>
      <body><main><h1>Le dossier</h1><section lang="es"><h2>Revise los datos <span lang="de">vor dem Absenden</span></h2>
      <button id="one">Enviar la solicitud</button><button id="two">Enviar la solicitud</button></section>
      <label for="field" lang="de">Ihre <span lang="it">informazioni</span></label><input id="field" type="text">
      <div lang="de"><span id="graphic-de">Eine wichtige</span></div><span id="graphic-it" lang="it">spiegazione lunga</span>
      <svg role="img" aria-labelledby="graphic-de graphic-it" width="20" height="20"><rect width="10" height="10" fill="#999"/></svg>
      <svg role="img" aria-label="Un exemple de graphique" width="20" height="20"><circle cx="10" cy="10" r="5" fill="#999"/></svg>
      </main></body></html>`);
    for (const file of [
      'language.js',
      'audit-checks.js',
      ...scriptGroup('auditPanel', directory),
      'audit-content.js'
    ]) {
      await page.addScriptTag({ path: path.join(directory, file) });
    }
    // Older release fixtures have the overlay built into scan.js.
    for (const file of scriptGroup('resultsOverlay', directory))
      if (fs.existsSync(path.join(directory, file)))
        await page.addScriptTag({ path: path.join(directory, file) });
    const scan = readScanner(directory);
    const legacyLines = await page.evaluate(scan);
    const legacy = page.getByRole('complementary', { name: 'Contrast results' });
    const graphic = legacy
      .locator('summary')
      .filter({ hasText: 'Eine wichtige spiegazione lunga' });
    await graphic.waitFor();
    assert.equal(await graphic.locator('span[lang=de]').textContent(), 'Eine wichtige');
    assert.equal(await graphic.locator('span[lang=it]').textContent(), 'spiegazione lunga');
    assert.equal(
      await legacy
        .locator('summary')
        .filter({ hasText: 'Un exemple de graphique' })
        .locator('[lang=fr]')
        .textContent(),
      'Un exemple de graphique'
    );
    const field = legacy.locator('summary').filter({ hasText: 'Ihre informazioni' });
    assert.match(await field.locator('span[lang=de]').first().textContent(), /Ihre/);
    assert.deepEqual(await field.locator('span[lang=it]').allTextContents(), [
      'informazioni',
      'informazioni'
    ]);
    assert.ok(legacyLines.some(line => line.includes('Eine wichtige spiegazione lunga')));
    await legacy.getByRole('button', { name: 'Close results' }).click();
    assert.equal(await page.evaluate(() => window.wcagAudit.info().titleLanguage), 'it');
    await page.evaluate(() => {
      const ids = ['text'];
      window.wcagAudit.begin(ids, 'Default state');
      globalThis.pageContrast = {
        ...globalThis.pageContrast,
        scanInput: { options: { mode: 'scan', level: 'AA', auditChecks: ids } }
      };
    });
    assert.equal(await page.evaluate(scan), true);
    await page.evaluate(() => window.wcagAudit.finish(['text'], 'Default state'));
    const results = page.getByRole('complementary', { name: 'Accessibility results' });
    assert.equal(
      await results.locator('span[lang=it]').first().textContent(),
      'Dettagli della richiesta'
    );
    const group = results
      .locator('summary')
      .filter({ hasText: 'Enviar la solicitud — text contrast is too low' })
      .locator('..');
    const groupTitle = group.locator(':scope > summary');
    if (!(await group.evaluate(el => el.open))) await groupTitle.click();
    assert.equal(await groupTitle.locator('span[lang=es]').textContent(), 'Enviar la solicitud');
    const choices = group.getByRole('combobox', { name: 'Location' });
    await choices.selectOption('1');
    const detailId = await choices.getAttribute('aria-describedby');
    assert.ok(detailId);
    const detail = group.locator('#' + detailId);
    assert.equal(await detail.locator('span[lang=de]').textContent(), 'vor dem Absenden');
    assert.match(
      await detail.textContent(),
      /Revise los datos vor dem Absenden → Enviar la solicitud/
    );
    await group.getByRole('button', { name: 'Show on page' }).click();
    const back = page.getByRole('button', { name: 'Back to results' });
    const selected = page.locator('#' + (await back.getAttribute('aria-describedby')));
    assert.equal(await selected.locator('span[lang=de]').textContent(), 'vor dem Absenden');
    assert.match(await selected.textContent(), /Location 2 of 2/);
    await back.click();
    const state = await page.evaluate(() => {
      const root = document.createElement('div');
      root.lang = 'nl';
      document.body.append(root);
      const shadow = root.attachShadow({ mode: 'open' }),
        quoted = document.createElement('span');
      quoted.textContent = 'Controleer uw aanvraag';
      shadow.append(quoted);
      return window.wcagLanguage.inherited(quoted);
    });
    assert.equal(state, 'nl');
    console.log(
      'Packaged language data verified in inline labels, externally referenced graphic text, title override, grouped location choices and the selected marker description. Plain report retains the original words.'
    );
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
