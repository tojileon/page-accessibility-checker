// Exercise the toolbar, service worker, top layer and retained reports together.
const assert = require('node:assert/strict');
const {
  withBrowser,
  openPageToolbar,
  scanDocument,
  readDocumentResults
} = require('../scripts/agent-browser.cjs');
const fixture = `<!doctype html><html lang="en"><title>Table View</title>
<style>
body{background:white;color:black}button,input,select{min-height:32px;min-width:42px}
dialog,#custom,#menu,#tip{position:fixed;inset:65px auto auto 35px;margin:0;overflow:hidden;
transform:translateZ(0);background:white;color:black;padding:20px;width:300px}
.low,#tip.low{color:#bbb;background:white}
</style>
<main><h1>Background heading</h1><button id="background"></button><p class="low" id="outside">Outside text</p>
<button id="open" onclick="document.querySelector('dialog').showModal()">Add Derivation</button>
<dialog id="derive" aria-labelledby="title" aria-modal="true">
<h2 id="title">Define Derivation</h2>
<label>Name <input id="name" autofocus></label>
<div>Field Values</div><select id="fields" size="2"><option>One</option><option>Two</option></select>
<label>Formula <textarea id="formula"></textarea></label>
<p class="low" id="inside">Decimal separator</p>
<div contenteditable="true" class="low">private-edit</div>
<div role="textbox" class="low">private-box</div>
<button onclick="this.closest('dialog').close()">Cancel</button></dialog>
<div hidden id="custom" role="dialog"><h2>Preferences</h2><input id="unlabelled"></div>
<button id="showMenu" onclick="document.querySelector('#menu').hidden=false;document.querySelector('#item').focus()">Options</button>
<div hidden role="menu" aria-label="Options" id="menu" onfocusout="this.hidden=true"><button role="menuitem" id="item"></button></div>
<div hidden role="tooltip" id="tip" class="low">Helpful text</div>
<div id="pop" popover aria-label="Actions"><button id="empty"></button></div></main></html>`;
withBrowser(async (browser, extension) => {
  const ctx = browser.contexts()[0],
    page = ctx.pages()[0],
    session = await browser.newBrowserCDPSession();
  const toolbar = () => openPageToolbar(session, extension, page);
  const url = 'http://localhost/dialogs';
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost' });
  await page.route(url, r => r.fulfill({ contentType: 'text/html', body: fixture }));
  await page.goto(url);
  const panel = page.locator('[data-wcag-audit-ui=results]');
  const countdown = page.locator('[data-wcag-audit-ui=countdown]');
  const dismiss = () => panel.locator('#close').click({ timeout: 4000 });
  const scan = (state = 'Default state', ids = []) => scanDocument(toolbar, url, state, ids);
  const before = await scan('Default state', ['button']);
  assert.match(before.text, /#background/);
  assert.ok(!before.results.surface);
  await dismiss();
  await page.click('#open');
  await page.fill('#formula', 'private-formula');
  await page.fill('#name', 'private-name');
  const { results, text } = await scan();
  assert.equal(results.pageState, 'Dialog · Define Derivation');
  assert.deepEqual(results.surface, {
    kind: 'Dialog',
    title: 'Define Derivation',
    selector: '#derive',
    named: true
  });
  assert.equal(results.checks.length, 20);
  assert.equal(results.summary.untested, 0);
  assert.match(text, /Dialog only · Define Derivation/);
  assert.match(text, /#fields/);
  assert.match(text, /#inside/);
  assert.doesNotMatch(text + JSON.stringify(results), /#outside|#background|private-/);
  for (const key of ['entry', 'containment', 'escape', 'return']) {
    const f = results.findings.find(f => f.rule === 'dialog-' + key);
    assert.equal(f?.status, 'review', key);
    assert.ok(f.fix && f.verify);
  }
  assert.ok(!results.findings.some(f => f.rule === 'dialog-name'));
  assert.ok(await panel.locator('#panelTitle').evaluate(el => el.matches(':focus')));
  const outline = panel.locator('#pageOutline');
  await outline.locator('summary').click();
  await outline.getByText('Define Derivation', { exact: true }).waitFor({ timeout: 3000 });
  assert.doesNotMatch(await outline.innerText(), /Background heading/);
  await outline.locator('summary').click();
  await panel.locator('#copy').click();
  await panel.getByRole('menuitem', { name: 'Developer report' }).first().click({ timeout: 4000 });
  const report = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(report, /Dialog only · Define Derivation/);
  assert.doesNotMatch(report, /private-/);
  const badge = panel.locator('.finding-box .badge').first();
  await badge.click({ timeout: 4000 });
  assert.equal(await badge.getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await badge.getAttribute('aria-expanded'), 'false');
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached', timeout: 3000 });
  assert.equal(await page.locator('dialog:modal').count(), 1);
  assert.equal(await page.locator('#name').inputValue(), 'private-name');
  await page.locator('dialog button').click();
  const back = await scan(results.pageState, ['title']);
  assert.equal(back.results.pageState, 'Default state');
  assert.match(back.text, /#background/);
  assert.doesNotMatch(back.text, /#fields/);
  await dismiss();
  await page.locator('#custom').evaluate(el => {
    el.hidden = false;
    el.querySelector('input').focus();
  });
  const custom = await scan('Custom', ['field', 'widget']);
  assert.equal(custom.results.pageState, 'Custom');
  assert.equal(custom.results.findings.find(f => f.rule === 'dialog-name')?.status, 'fail');
  assert.equal(custom.results.findings.find(f => f.rule === 'dialog-modal')?.status, 'review');
  assert.match(custom.text, /#unlabelled/);
  await page.locator('#custom').evaluate(el => {
    el.hidden = true;
  });
  await panel.getByRole('button', { name: 'Run same checks again' }).click();
  await panel.getByText(/Reopen the same dialog/).waitFor({ timeout: 4000 });
  await dismiss();
  async function schedule(delay) {
    const popup = await toolbar();
    await popup.evaluate(
      `document.querySelector('#overlayScan').open=true;document.querySelector('#scanDelay').value='${delay}'`
    );
    await popup.click('startOverlay');
    await popup.closed(5000);
  }
  await schedule(3);
  await countdown.getByText('Cancel').click({ timeout: 2000 });
  assert.equal(await countdown.count(), 0);
  await schedule(0);
  await countdown.getByText(/No open dialog/).waitFor({ timeout: 5000 });
  await countdown.getByText('Dismiss').click();
  assert.equal(await panel.count(), 0);
  for (const kind of ['Menu', 'Tooltip', 'Popover']) {
    if (kind === 'Menu') {
      await schedule(3);
      await page.click('#showMenu');
    } else {
      await page.evaluate(kind => {
        if (kind === 'Tooltip') document.querySelector('#tip').hidden = false;
        else document.querySelector('#pop').showPopover();
      }, kind);
      await schedule(0);
    }
    await panel.locator('#panelTitle').waitFor({ timeout: 15000 });
    const reader = await toolbar();
    const state = await reader.evaluate("document.querySelector('#pageState').value");
    const data = await readDocumentResults(
      reader,
      { tabId: await reader.evaluate('tab.id') },
      url,
      state
    );
    await reader.evaluate('window.close()').catch(() => {});
    await reader.closed(5000);
    assert.equal(data.surface.kind, kind);
    assert.ok(
      data.findings.some(
        f =>
          f.status === 'fail' &&
          f.locations.some(
            l => l.selector === { Menu: '#item', Tooltip: '#tip', Popover: '#empty' }[kind]
          )
      ),
      JSON.stringify([kind, data.summary])
    );
    assert.doesNotMatch(JSON.stringify(data), /#outside|#background|private-|Define Derivation/);
    assert.equal(data.checks.find(c => c.id === 'focus').run, 'failed');
    await dismiss();
    await page.evaluate(() => {
      document.querySelector('#tip').hidden = true;
      document.querySelector('#menu').hidden = true;
    });
  }
  await page.evaluate(() => {
    const host = document.createElement('section');
    host.id = 'outer';
    document.body.append(host);
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML =
      '<dialog id="alert" role="alertdialog" aria-label="Confirm"><button id="inside-shadow"></button></dialog>';
    shadow.querySelector('dialog').showModal();
  });
  const shadow = await scan('Shadow', ['button', 'widget']);
  assert.equal(shadow.results.surface.selector, '#outer >>> #alert');
  assert.match(shadow.text, /inside-shadow/);
  assert.doesNotMatch(shadow.text, /#background/);
  await dismiss();
  assert.ok(await page.locator('#inside-shadow').evaluate(el => el.matches(':focus')));
  console.log('Dialog and transient control checks passed in Chrome.');
}, process.argv[2]).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
