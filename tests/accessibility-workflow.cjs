// End-to-end test through Chrome's toolbar action, extension service worker,
// isolated page scripts, on-page panel and system clipboard.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { until, toolbar, withBrowser, readDocumentReport } = require('../scripts/agent-browser.cjs');

const pageURL = 'http://localhost/account/settings';
const fixture = fs.readFileSync(
  path.resolve(__dirname, '../skills/page-accessibility-checker/practice.html'),
  'utf8'
);

async function exercise(browser, extension) {
  const ctx = browser.contexts()[0],
    page = ctx.pages()[0];
  await page.route('http://localhost/**', route =>
    route.fulfill({ contentType: 'text/html', body: fixture })
  );
  await page.goto(pageURL);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost' });
  const cdp = await browser.newBrowserCDPSession();
  const addon = (await cdp.send('Extensions.getExtensions')).extensions.find(
    e => e.path === extension
  );
  const tab = (await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] })).targetInfos.find(
    t => t.url === pageURL
  );
  assert.ok(addon && tab, 'Extension and fixture tab must be loaded');
  const popup = () => toolbar(cdp, addon, tab.targetId);
  const panel = page.getByRole('complementary', { name: 'Accessibility results' });
  async function copy() {
    await page.bringToFront();
    const sentinel = 'Waiting for developer report';
    await page.evaluate(text => navigator.clipboard.writeText(text), sentinel);
    await panel.getByRole('button', { name: 'Copy report', exact: true }).click();
    await panel.getByRole('menuitem', { name: 'Detailed audit', exact: true }).click();
    return until(async () => {
      const text = await page.evaluate(() => navigator.clipboard.readText());
      return text !== sentinel && text;
    }, 'real report clipboard');
  }

  let ui = await popup();
  await ui.click('chooseChecks');
  assert.equal(
    await ui.evaluate('document.querySelectorAll("#auditChoices input:checked").length'),
    0
  );
  assert.equal(await ui.evaluate('document.getElementById("runSelected").disabled'), true);
  await ui.evaluate(
    'Array.from(document.querySelectorAll("#auditChoices label")).find(l=>l.textContent.includes("Button names")).querySelector("input").click()'
  );
  assert.match(await ui.evaluate('document.getElementById("runSelected").textContent'), /\(1\)/);
  await ui.click('runSelected');
  await panel.waitFor();
  let report = await copy();
  assert.match(report, /button-name/i);
  assert.match(report, /#badButton\b/);
  assert.match(report, /Fix: Give the button text that describes its action/);
  assert.match(
    report,
    /Verify: In the browser’s accessibility tree, confirm the element has an accessible name/
  );
  assert.match(report, /Reference: WCAG 4\.1\.2 https:\/\/www\.w3\.org\//);
  assert.doesNotMatch(report, /#badField\b/);
  assert.match(report, /not tested/i);
  const boxes = page.locator('.finding-box:visible');
  const filters = panel.getByRole('group', { name: 'Filter findings by status' });
  const names = {
    all: 'All',
    fail: 'Fail',
    review: 'Review needed',
    issues: 'Fail + Review needed',
    pass: 'Pass'
  };
  const filter = value =>
    filters
      .getByRole('button', { name: new RegExp('^' + names[value].replace('+', '\\+') + ' \\d+$') })
      .click();
  await filter('fail');
  const hideBoxes = panel.getByRole('button', { name: 'Hide boxes', exact: true });
  const showBoxes = panel.getByRole('button', { name: 'Show boxes', exact: true });
  await boxes.first().waitFor();
  assert.equal(await boxes.count(), 1);
  assert.deepEqual(
    await boxes.first().boundingBox(),
    await page.locator('#badButton').boundingBox()
  );
  await hideBoxes.click();
  assert.equal(await boxes.count(), 0);
  await filter('pass');
  assert.equal(await boxes.count(), 0);
  await showBoxes.focus();
  await page.keyboard.press('Enter');
  await boxes.first().waitFor();
  assert.ok(
    (await boxes.evaluateAll(nodes => nodes.map(el => el.dataset.status))).every(
      status => status === 'pass'
    )
  );
  assert.equal(
    await filters.getByRole('button', { name: /^Pass / }).getAttribute('aria-pressed'),
    'true'
  );
  await filter('fail');
  await boxes.first().waitFor();
  const row = panel.locator('#findings .finding:visible').first();
  await row.locator('summary').click();
  await row.getByText('Fix: Give the button text', { exact: false }).waitFor();
  await row
    .getByText('Verify: In the browser’s accessibility tree, confirm the element', { exact: false })
    .waitFor();
  assert.equal(
    await row.getByRole('link', { name: 'WCAG 4.1.2' }).getAttribute('href'),
    'https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html'
  );
  await row.getByRole('checkbox').uncheck();
  assert.equal(await boxes.count(), 0);
  await row.getByRole('checkbox').check();
  await boxes.first().waitFor();
  const badge = boxes.first().getByRole('button');
  assert.equal(await badge.textContent(), '1 Fail');
  // Each status shows a symbol that screen readers skip (empty alternative text).
  assert.deepEqual(
    await badge.evaluate(el => {
      const panelRoot = el.getRootNode();
      const symbol = node => getComputedStyle(node, '::before').content;
      return [
        symbol(el),
        symbol(panelRoot.querySelector('.state[data-status="Fail"]')),
        symbol(panelRoot.querySelector('#statusFilters [data-status="pass"]'))
      ];
    }),
    ['"✕" / ""', '"✕" / ""', '"✓" / ""']
  );
  assert.match(await badge.getAttribute('aria-label'), /^1 Fail · /);
  await badge.focus();
  await page.keyboard.press('Enter');
  const card = page.getByRole('dialog', { name: /Button has no accessible name/ });
  await card.waitFor();
  assert.ok(await panel.isVisible());
  assert.ok(await badge.isVisible());
  assert.equal(await badge.getAttribute('aria-expanded'), 'true');
  assert.ok(await card.locator('.local-evidence').innerText());
  await page.keyboard.press('Escape');
  assert.ok(await badge.evaluate(el => el.getRootNode().activeElement === el));
  const show = panel.getByRole('button', { name: 'Show on page', exact: true }).first();
  await show.focus();
  await page.keyboard.press('Enter');
  const back = page.getByRole('button', { name: 'Back to results', exact: true });
  await back.waitFor();
  assert.equal(await boxes.count(), 0);
  await page.keyboard.press('Enter');
  await boxes.first().waitFor();
  assert.ok(await show.evaluate(el => el.getRootNode().activeElement === el));
  // Rerun from the host-page panel while the toolbar bubble is closed.
  await page.locator('#badButton').evaluate(el => el.setAttribute('aria-label', 'Edit name'));
  await panel.getByRole('button', { name: /Run same checks? again/i }).click();
  await filters.getByRole('button', { name: 'Fail 0', exact: true }).waitFor();
  await filter('fail');
  assert.equal(await boxes.count(), 0);
  report = await copy();
  assert.match(report, /Verified pass.*#badButton/);
  assert.doesNotMatch(report.split('RETEST')[0], /#badButton\b/);
  assert.match(report, /passing observation/i);

  ui = await popup();
  assert.equal(
    await ui.evaluate(`(() => {
    document.getElementById('scanAll').click();
    return ['scanAll','scan','runSelected','baseline','compare'].every(id=>document.getElementById(id).disabled);
  })()`),
    true,
    'Starting all checks disables the other scan actions immediately'
  );
  await filters.getByRole('button', { name: 'Fail 0', exact: true }).waitFor({ state: 'detached' });
  await panel.waitFor();
  report = await copy();
  for (const label of [
    'Text contrast',
    'Icon and control contrast',
    'Button names',
    'Link names',
    'Form field names',
    'Image alternatives',
    'Page title',
    'Page language',
    'Table headers and sorting',
    'Widget roles and states',
    'Visible label in accessible name',
    'Heading semantics',
    'Tree and list relationships',
    'Region and chart series names',
    'Target size and spacing'
  ])
    assert.ok(report.includes(label), label);
  for (const term of [
    '#profileSave',
    '#notifySave',
    '#badField',
    '#badLink',
    '#badImg',
    'document-title',
    'html-has-lang',
    'target-size'
  ])
    assert.ok(report.includes(term), term + ' missing in ' + report);
  assert.doesNotMatch(
    report,
    /data-wcag-audit-ui|Close accessibility results|Run same checks again/
  );
  assert.ok(report.indexOf('CONFIRMED FAILURES') < report.indexOf('SCAN DETAILS'));
  assert.match(report, /Accessible name is empty\./);
  assert.match(report, /Fix: Change the text or its background color to reach at least 4\.5:1\./);
  assert.match(report, /Verify: Remeasure the rendered colors in the same page state/);
  assert.match(report, /Fix: If no target-size exception applies/);
  assert.match(
    report.split('SCAN DETAILS')[1],
    /#goodField.*“Email” from HTML label.*wrapping label/
  );
  const locations = panel.getByLabel('Location', { exact: true }).first();
  const marked = await boxes.evaluateAll(nodes =>
    nodes.map(el => el.getBoundingClientRect().toJSON())
  );
  // The second Save shares the first badge. Passing observations are hidden by default.
  assert.equal(await page.locator('.finding-box.pass').count(), 0);
  for (const id of ['profileSave', 'badField']) {
    const rect = await page.locator('#' + id).boundingBox();
    assert.ok(
      marked.some(
        box =>
          Math.abs(box.x - rect.x) < 1 &&
          Math.abs(box.y - rect.y) < 1 &&
          Math.abs(box.width - rect.width) < 1 &&
          Math.abs(box.height - rect.height) < 1
      ),
      id + ' should have a box'
    );
  }
  for (const [value, statuses] of [
    ['issues', ['fail', 'review']],
    ['review', ['review']],
    ['pass', ['pass']]
  ]) {
    await filter(value);
    await boxes.first().waitFor();
    const shown = await boxes.evaluateAll(nodes =>
      [...new Set(nodes.map(el => el.dataset.status))].sort()
    );
    assert.deepEqual(shown, statuses);
  }
  assert.equal(
    await copy(),
    report,
    'Filtering the boxes must preserve the complete developer report'
  );
  await filter('all');
  const saveBadge = boxes.getByRole('button', { name: /Profile → Save/ }).first();
  const saveBox = saveBadge.locator('..');
  await saveBox.waitFor();
  const labels = () => boxes.getByRole('button').allTextContents();
  const beforeOpen = await labels();
  assert.ok(beforeOpen.length > 1);
  await saveBox.click({ position: { x: 2, y: 2 } });
  const evidence = page.getByRole('dialog', { name: /Save — text contrast is too low/ });
  await evidence.waitFor();
  assert.ok(await panel.isVisible());
  assert.deepEqual(await labels(), beforeOpen);
  // With reuse on, the repeated finding has one page box with its count.
  assert.match(await saveBadge.textContent(), /×2$/);
  assert.equal(await boxes.getByRole('button', { name: /Notifications → Save/ }).count(), 0);
  await saveBadge.click();
  await evidence.waitFor({ state: 'hidden' });
  await saveBadge.click();
  await evidence.getByRole('button', { name: 'Close result' }).click();
  assert.ok(await saveBadge.evaluate(el => el.getRootNode().activeElement === el));
  await locations.selectOption({ label: '2. Notifications → Save' });
  await panel.getByRole('button', { name: 'Show on page', exact: true }).first().click();
  await page.getByText('Notifications → Save · Location 2 of 2', { exact: true }).waitFor();
  await back.click();
  const groupedReport = await copy();
  assert.match(groupedReport, /Where \(2\)[\s\S]*#profileSave[\s\S]*#notifySave/);

  ui = await popup();
  const reportTarget = await ui.evaluate(`(async () => {
    const [frame] = await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>location.href});
    return {tabId:tab.id, documentIds:[frame.documentId]};
  })()`);
  assert.equal(
    await readDocumentReport(ui, reportTarget, page.url(), 'Default state'),
    groupedReport,
    'Runner export must match the actual Detailed audit for the same scan byte-for-byte'
  );
  await assert.rejects(readDocumentReport(ui, reportTarget, page.url(), 'Different state'));
  await ui.click('manualTab');
  await ui.wait(
    'document.querySelector("#manualChecklist input[type=checkbox]") !== null',
    'manual selection'
  );
  await ui.evaluate(
    'Array.from(document.querySelectorAll("#manualChecklist label")).find(l=>l.textContent.includes("Keyboard trap")).querySelector("input").click()'
  );
  await ui.clickText('Start selected (1)');
  await ui.evaluate(`Array.from(document.querySelectorAll('#manualChecklist textarea')).forEach((el,i)=>{
    el.value = i ? 'Focus cycles within Edit name.' : 'Open Edit name with Enter.';
    el.dispatchEvent(new Event('input',{bubbles:true}));
  })`);
  await ui.clickText('Hide panel to test');
  await ui.closed();
  assert.equal(
    await page.locator('[data-wcag-audit-ui]:visible').count(),
    0,
    'The page is free of audit UI during manual testing'
  );
  ui = await popup();
  await ui.wait(
    'document.querySelector("#manualTab").getAttribute("aria-selected")==="true" && !!document.querySelector("#manualChecklist textarea")',
    'active manual question'
  );
  assert.match(
    await ui.evaluate('document.querySelector("#manualChecklist textarea").value'),
    /Edit name/
  );
  await ui.evaluate('document.querySelector("#manualChecklist input[value=fail]").click()');
  await ui.clickText('Save and finish');
  await ui.wait(
    'Array.from(document.querySelectorAll("#manualChecklist button")).some(b=>b.textContent.includes("Keyboard trap · Fail"))',
    'manual result'
  );
  await ui.click('openResults');
  await panel.locator('#findings summary').filter({ hasText: 'Keyboard trap' }).click();
  await panel
    .getByText(/Focus cycles within Edit name/)
    .last()
    .waitFor();
  report = await copy();
  assert.match(report, /Open Edit name with Enter/);
  assert.match(report, /Focus cycles within Edit name/);

  // A named state and an SPA route have their own results and manual draft.
  ui = await popup();
  await ui.evaluate(`const elState = document.getElementById('pageState');
    elState.value='Validation error'; elState.dispatchEvent(new Event('change',{bubbles:true}));`);
  await ui.click('automaticTab');
  await ui.click('scanAll');
  await panel
    .getByText(/Validation error/)
    .first()
    .waitFor();
  report = await copy();
  assert.match(report, /Validation error/);
  assert.doesNotMatch(report, /Focus cycles within Edit name/);
  await page.evaluate(() => history.pushState({}, '', '/next-page'));
  await panel.waitFor({ state: 'detached' });
  ui = await popup();
  assert.equal(
    await ui.evaluate('document.getElementById("openResults").hidden'),
    true,
    'Previous route findings must not reopen'
  );
  await ui.click('manualTab');
  await ui.wait(
    'Boolean(document.querySelector("#manualChecklist input[type=checkbox]"))',
    'new route manual selection'
  );
  assert.equal(
    await ui.evaluate('document.querySelectorAll("#manualChecklist textarea").length'),
    0
  );
  // A full navigation back to the same URL restores the saved results, marked as
  // saved before the reload, with the named state that was last selected.
  await ui.evaluate('setTimeout(() => window.close(), 0)');
  await ui.closed();
  await page.goto(pageURL);
  ui = await popup();
  await ui.wait('!document.getElementById("openResults").hidden', 'restored results');
  assert.equal(await ui.evaluate('document.getElementById("pageState").value'), 'Validation error');
  assert.match(
    await ui.evaluate('document.getElementById("auditStatus").textContent'),
    /saved before this page reloaded/i
  );
  // A saved selector draws a box only on the element it was saved from.
  const restoredMatch = await ui.evaluate(`(async () => {
    const [{ id: tabId }] = await chrome.tabs.query({ active: true, currentWindow: true });
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const { uniqueMatch } = globalThis.wcagUi.dom;
        const field = document.querySelector('#badField');
        const expect = { tag: field.localName, text: '' };
        return [
          uniqueMatch('#badField', document, expect) === field,
          uniqueMatch('#badField', document, { tag: 'button', text: '' }),
          uniqueMatch('#badField', document, { ...expect, text: 'Other text' })
        ];
      }
    });
    return frame.result;
  })()`);
  assert.deepEqual(restoredMatch, [true, null, null]);
  await ui.click('openResults');
  await panel.waitFor();
  await panel
    .getByText(/Saved before the page reloaded: .+ Run them again/)
    .first()
    .waitFor();
  await filter('fail');
  await boxes.first().waitFor();
  report = await copy();
  assert.match(report, /Validation error/);
  assert.match(report, /Saved before the page reloaded/);
  // Manual records in another named state come back too.
  ui = await popup();
  await ui.evaluate(`const elState = document.getElementById('pageState');
    elState.value='Default state'; elState.dispatchEvent(new Event('change',{bubbles:true}));`);
  await ui.click('manualTab');
  await ui.wait(
    'Array.from(document.querySelectorAll("#manualChecklist button")).some(b=>b.textContent.includes("Keyboard trap · Fail"))',
    'restored manual result'
  );
  await ui.click('automaticTab');
  // Running the checks again replaces the saved results and removes the notice.
  await ui.click('scanAll');
  await panel
    .getByText(/Saved before the page reloaded/)
    .first()
    .waitFor({ state: 'detached' });
  report = await copy();
  assert.doesNotMatch(report, /Saved before the page reloaded/);
  // Clearing asks first, starts on Cancel, then forgets every state for this URL,
  // including the copy kept for a reload.
  ui = await popup();
  await ui.wait('!document.getElementById("clearResults").hidden', 'clear action');
  await ui.click('clearResults');
  assert.equal(await ui.evaluate('document.activeElement.id'), 'clearNo');
  await ui.click('clearNo');
  assert.equal(await ui.evaluate('document.getElementById("clearConfirm").hidden'), true);
  assert.equal(await ui.evaluate('document.getElementById("openResults").hidden'), false);
  await ui.click('clearResults');
  await ui.click('clearYes');
  await ui.wait('document.getElementById("openResults").hidden', 'results cleared');
  assert.equal(await ui.evaluate('document.getElementById("clearResults").hidden'), true);
  assert.match(await ui.evaluate('document.getElementById("auditStatus").textContent'), /cleared/);
  await panel.waitFor({ state: 'detached' });
  await ui.evaluate('setTimeout(() => window.close(), 0)');
  await ui.closed();
  await page.goto(pageURL);
  ui = await popup();
  assert.equal(
    await ui.evaluate('document.getElementById("openResults").hidden'),
    true,
    'Cleared results do not come back after a reload'
  );
  console.log(
    'Chrome toolbar: selected/all scans, subset rerun, developer clipboard, keyboard return, manual resume, page-state and route isolation, saved results after a reload, and clearing them passed.'
  );
}

withBrowser(exercise, process.argv[2]).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
