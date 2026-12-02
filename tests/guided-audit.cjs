// Exercise the same toolbar, isolated-world tools and exported manual results that a tester uses.
const assert = require('node:assert/strict');
const { withBrowser, toolbar, readDocumentReport } = require('../scripts/agent-browser.cjs');
const path = require('node:path');

const cases = [
  {
    page: 'Table View',
    visual: 'Customers by region',
    content:
      '<div id="closed" aria-hidden="true"><a id="export" href="#csv">Export CSV</a></div><button id="action">Retrieve Data</button>',
    style:
      '#action{transition:letter-spacing .4s; width:105px;white-space:nowrap;overflow:hidden;font:16px Arial;padding:0;border:0}',
    table: 'Customers for previous filters',
    row: 'Victoria',
    value: '87',
    expected: '92',
    rule: 'aria-hidden-focus',
    child: '#export',
    parent: '#closed'
  },
  {
    page: 'Energy usage',
    visual: 'Meter consumption',
    content:
      '<div id="card" role="button" tabindex="0">Meter settings <a id="edit" href="#edit">Edit meter</a></div><button id="action">Show account details</button>',
    style: '#action{width:100px;height:auto;white-space:normal}',
    table: 'Readings for July',
    row: 'Meter A',
    value: '24',
    expected: '24',
    rule: 'nested-interactive',
    child: '#edit',
    parent: '#card'
  }
];
async function exercise(browser, extension) {
  const page = browser.contexts()[0].pages()[0];
  const cdp = await browser.newBrowserCDPSession();
  const addon = (await cdp.send('Extensions.getExtensions')).extensions.find(
    e => e.path.toLowerCase() === extension.toLowerCase()
  );
  for (const item of cases) {
    const url = 'http://localhost/qa/' + encodeURIComponent(item.page);
    const markup = `<!doctype html><html lang="en"><title>${item.page}</title><style>${item.style}</style>
    <main><h1>${item.page}</h1><div style="position:relative;font:20px monospace"><span id="spacing-sample">ABCDEFGHIJ</span><button style="position:absolute;top:0;height:3em">Help</button></div>${item.content}<div inert aria-hidden="true"><button id="inert">Hidden options</button></div>
    <section role="region" aria-label="${item.visual}"><svg width="220" height="50" aria-hidden="true">
    <text x="2" y="20">${item.row} ${item.expected}</text></svg></section>
    <table><caption>${item.table}</caption><tr><th>${item.row}</th><td>${item.value}</td></tr></table>
    <details open><summary>More details</summary><label>Search <input id="query"></label></details><p>Results for the selected period.</p>
    <p id="locked" style="letter-spacing:0!important">Fixed author override</p>
    <p id="offscreen" style="position:absolute;top:-999em;letter-spacing:0!important">Visually hidden note</p></main></html>`;
    await page.route(url, r => r.fulfill({ contentType: 'text/html', body: markup }));
    await page.goto(url);
    // Place the control just beyond the unspaced text in the installed font.
    await page.locator('#spacing-sample').evaluate(sample => {
      sample.nextElementSibling.style.left = sample.getBoundingClientRect().width + 4 + 'px';
    });
    await page.locator('#query').fill('keep this value');
    const tab = (
      await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] })
    ).targetInfos.find(t => t.url === page.url());
    const popup = () => toolbar(cdp, addon, tab.targetId);
    let ui = await popup();
    const target = await ui.evaluate(
      '(async()=>{const [f]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>location.href});return {tabId:tab.id, documentIds:[f.documentId]}})()'
    );
    await ui.click('chooseChecks');
    await ui.evaluate('document.querySelector("#auditChoices input[value=widget]").click()');
    await ui.click('runSelected');
    await ui.closed();
    const panel = page.getByRole('complementary', { name: 'Accessibility results' });
    await panel.waitFor();
    ui = await popup();
    let report = await readDocumentReport(ui, target, page.url(), 'Default state');
    for (const term of [item.rule, item.child, item.parent, '4.1.2 A'])
      assert.ok(report.includes(term), term + ' missing from ' + report.slice(0, 1300));
    assert.ok(!report.includes('#inert'));
    await ui.click('manualTab');
    await ui.wait(
      'document.querySelectorAll("#manualChecklist input[type=checkbox]").length===51',
      'checklist'
    );
    await ui.evaluate(
      `Array.from(document.querySelectorAll('#manualChecklist label')).filter(l=>/Chart or map|Text spacing/.test(l.textContent)).forEach(l=>l.querySelector('input').click())`
    );
    await ui.clickText('Start selected (3)');
    async function answer(outcome, note, last = false) {
      await ui.evaluate(
        `(()=>{const field=document.querySelectorAll('#manualChecklist textarea')[1];field.value=${JSON.stringify(note)};field.dispatchEvent(new Event('input'));document.querySelector('#manualChecklist input[value=${outcome}]').click()})()`
      );
      await ui.clickText(last ? 'Save and finish' : 'Save and next');
    }
    await ui.clickText('Find possible alternatives');
    await ui.wait(
      `document.querySelector('#manualChecklist [role=status]').textContent.includes(${JSON.stringify(item.table)})`,
      'candidate table'
    );
    assert.equal(
      await ui.evaluate(
        "document.querySelectorAll('#manualChecklist input[type=radio]:checked').length"
      ),
      0
    );
    assert.ok(
      (
        await ui.evaluate("document.querySelector('#manualChecklist [role=status]').textContent")
      ).includes('svg: ' + item.visual)
    );
    const actual = await page.locator('td').innerText();
    const expected = (await page.locator('svg text').textContent()).split(' ').at(-1);
    await answer(
      actual === expected ? 'pass' : 'fail',
      item.row + ' shows ' + expected + ' in the graphic and ' + actual + ' in the table.'
    );
    await answer('pass', 'The series is labelled directly in the graphic.');
    const baseline = await page.locator('#action').evaluate(e => getComputedStyle(e).letterSpacing);
    await page.getByText('ABCDEFGHIJ', { exact: true }).scrollIntoViewIfNeeded();
    await ui.clickText('Apply WCAG text spacing');
    await ui.wait(
      "document.querySelector('#manualChecklist [role=status]').textContent.includes('Text spacing applied')",
      'spacing evidence'
    );
    const evidence = await ui.evaluate(
      "document.querySelector('#manualChecklist [role=status]').textContent"
    );
    assert.match(evidence, /possible overlap with button: “ABCDEFGHIJ”/);
    assert.match(evidence, /Coverage incomplete:.*#locked/);
    // Text moved above the page cannot be read, so its override is not reported.
    assert.doesNotMatch(evidence, /#offscreen/);
    if (item.page === 'Table View')
      assert.match(evidence, /possible clipped text: “Retrieve Data”/);
    else assert.ok(!evidence.includes('“Show account details”'), evidence);
    await ui.clickText('Hide panel to test');
    await ui.closed();
    assert.notEqual(
      await page.locator('#action').evaluate(e => getComputedStyle(e).letterSpacing),
      baseline
    );
    const spaced = await page
      .locator('p')
      .first()
      .evaluate(e => {
        const s = getComputedStyle(e);
        return [s.lineHeight, s.marginBlockEnd, s.letterSpacing, s.wordSpacing].map(parseFloat);
      });
    assert.deepEqual(spaced, [24, 32, 1.92, 2.56]);
    ui = await popup();
    await ui.click('restoreSpacing');
    await ui.wait("document.querySelector('#restoreSpacing').hidden", 'restoration');
    assert.equal(
      await page.locator('#action').evaluate(e => getComputedStyle(e).letterSpacing),
      baseline
    );
    assert.equal(await page.locator('#query').inputValue(), 'keep this value');
    assert.equal(await page.locator('details').first().getAttribute('open'), '');
    await answer(
      item.page === 'Table View' ? 'fail' : 'pass',
      item.page === 'Table View'
        ? 'The toolbar clips the action label.'
        : 'The action label wraps and remains available.',
      true
    );
    await ui.click('openResults');
    await ui.closed();
    await panel.waitFor();
    ui = await popup();
    report = await readDocumentReport(ui, target, page.url(), 'Default state');
    assert.ok(
      report.includes(item.table) &&
        report.includes('Text spacing applied') &&
        report.includes('The series is labelled directly')
    );
    assert.ok(
      report.includes(
        item.row + ' shows ' + expected + ' in the graphic and ' + actual + ' in the table.'
      )
    );
    await ui.evaluate('setTimeout(()=>window.close(),10);true');
    await ui.closed();
    console.log(item.page + ' toolbar checks passed.');
  }
}
withBrowser(exercise, path.resolve(process.argv[2] || 'extension')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
