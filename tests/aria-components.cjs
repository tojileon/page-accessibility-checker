// Exercise the scans, panel disclosures, clipboard and saved-state report on unrelated widgets.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright-core');
const scriptGroup = require('../scripts/script-group.cjs');
const { filterReport } = require('../skills/page-accessibility-checker/report-tools.cjs');
const directory = path.resolve(__dirname, '../extension');
const url = 'http://localhost/catalogue';
const ids = ['tree', 'widget'];

async function scan(page, selected = ids) {
  return page.evaluate(async ids => {
    const { wcagAudit, wcagPanel } = globalThis;
    const name = 'Catalogue';
    wcagAudit.begin(ids, name);
    await wcagAudit.semantic(ids);
    wcagAudit.finish(ids, name);
    return {
      text: wcagPanel.currentReport(location.href, name),
      data: wcagPanel.currentResults(location.href, name),
      saved: wcagAudit.snapshot()
    };
  }, selected);
}

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url });
    await page.route(url, route =>
      route.fulfill({
        path: path.join(__dirname, 'fixtures/aria-components.html'),
        contentType: 'text/html'
      })
    );
    await page.goto(url);
    for (const file of [
      'vendor/axe.min.js',
      'audit-axe.js',
      'language.js',
      'audit-checks.js',
      'results-shell.js',
      ...scriptGroup('auditPanel'),
      'audit-controls.js',
      'audit-fields.js',
      'audit-structure.js',
      'audit-content.js'
    ]) {
      await page.addScriptTag({ path: path.join(directory, file) });
    }

    const first = await scan(page);
    const { data } = first;
    assert.equal(data.components.length, 2);
    assert.equal(data.findings.find(f => f.rule === 'listitem').locations.length, 41);
    const [tree, formats] = data.components;
    assert.equal(tree.name, 'Collections');
    assert.equal(tree.locatorAtScan.selector, '#collections');
    assert.equal(formats.name, 'Reading formats');
    for (const [component, rows, role] of [
      [tree, 39, 'treeitem'],
      [formats, 2, 'option']
    ]) {
      const failures = component.issues.filter(issue => issue.status === 'fail');
      assert.equal(failures.length, 1);
      const [issue] = failures;
      assert.match(issue.problem, /<li>.*listitem.*<span>/);
      assert.match(issue.impact, /Screen reader/);
      assert.ok(issue.fix.includes('Move role="' + role + '"'));
      assert.ok(issue.verify);
      const counts = Object.fromEntries(issue.rules.map(r => [r.rule, r.locationIds.length]));
      assert.deepEqual(counts, {
        'aria-required-parent': rows,
        'aria-required-children': 1,
        listitem: rows
      });
    }
    assert.equal(tree.issues[1].status, 'review');
    assert.match(tree.issues[1].example, /Periodicals.*Volume 1/);
    // Every original rule/location pair is accounted for exactly once, including a rule split across widgets.
    const refs = data.components.flatMap(c =>
      c.issues.flatMap(i => i.rules.flatMap(r => r.locationIds.map(id => r.findingId + '/' + id)))
    );
    assert.deepEqual(
      refs.sort(),
      data.findings.flatMap(f => f.locations.map(l => f.id + '/' + l.id)).sort()
    );

    const panel = page.getByRole('complementary', { name: 'Accessibility results' });
    const cards = panel.locator('details.aria-component');
    assert.equal(await cards.count(), 2);
    const treeCard = cards.filter({ hasText: 'Collections · tree' });
    assert.match(
      await treeCard.locator(':scope > summary').innerText(),
      /1 confirmed issue · 1 to review/
    );
    await treeCard.locator(':scope > summary').click();
    assert.ok((await treeCard.innerText()).includes(tree.issues[0].fix));
    const rule = treeCard
      .locator('.finding')
      .filter({ hasText: 'Certain ARIA roles must be contained' });
    await rule.locator('summary').click();
    const select = rule.getByLabel('Location', { exact: true });
    await select.waitFor();
    assert.equal(await select.locator('option').count(), 39);
    await select.selectOption('38');
    await rule.getByRole('button', { name: 'Show on page' }).click();
    assert.match(await page.locator('#location-description').innerText(), /Volume 38/);
    await page.getByRole('button', { name: 'Back to results' }).click();
    async function copy(name) {
      await panel.getByRole('button', { name: 'Copy report', exact: true }).click();
      await panel.getByRole('menuitem', { name, exact: true }).click();
      return (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
    }
    assert.equal(await copy('Detailed audit'), first.text);
    const check = panel.getByLabel('Filter findings by check');
    await check.selectOption('widget');
    assert.equal(await cards.filter({ visible: true }).count(), 1);
    await panel.getByLabel('Copy filtered only').check();
    const scoped = JSON.parse(await copy('JSON'));
    assert.deepEqual(
      scoped.components.map(c => c.name),
      ['Reading formats']
    );
    assert.ok(scoped.components[0].issues[0].rules.every(r => r.rule !== 'listitem'));
    assert.deepEqual(filterReport(data, { checks: ['widget'] }).components, scoped.components);
    await check.selectOption('all');
    const search = panel.getByLabel('Search findings');
    await search.fill('Collections');
    await panel.getByLabel('Copy filtered only').check();
    assert.doesNotMatch(await copy('Detailed audit'), /Reading formats|#formats/);
    await search.fill('');
    await page.setViewportSize({ width: 320, height: 600 });
    assert.ok(await treeCard.evaluate(n => n.scrollWidth <= n.clientWidth + 1));

    const restored = await page.evaluate(saved => {
      const print = () => {
        globalThis.wcagAudit.clear();
        if (!globalThis.wcagAudit.restore(saved)) throw new Error('Could not restore saved scan');
        globalThis.wcagAudit.show('Catalogue');
        return globalThis.wcagPanel.currentReport(location.href, 'Catalogue');
      };
      document.querySelector('#collections-label').textContent = 'Changed after scan';
      const text = print();
      for (const check of saved.states.find(s => s.pageState === 'Catalogue').checks)
        for (const f of check.findings) {
          delete f.component;
          delete f.ariaContext;
        }
      return [text, print()];
    }, first.saved);
    assert.match(restored[0], /Collections · tree · #collections/);
    assert.doesNotMatch(restored[0], /Changed after scan/);
    assert.doesNotMatch(restored[1], /ARIA COMPONENTS/);
    assert.match(restored[1], /aria-required-parent/);

    // Apply the reported remedy to the test page. Both widgets' structural failures clear.
    await page.evaluate(() => {
      for (const item of document.querySelectorAll('li > span[role]')) {
        const row = item.parentElement;
        for (const a of [...item.attributes]) {
          row.setAttribute(a.name, a.value);
          item.removeAttribute(a.name);
        }
      }
    });
    const fixed = await scan(page);
    assert.equal(fixed.data.summary.fail, 0);
    assert.equal(fixed.data.summary.review, 0);

    // Same names and local IDs, a nested widget, externally owned content, and an isolated
    // invalid element must keep distinct identities. Editable labels must stay private.
    await page.evaluate(() => {
      globalThis.wcagPanel.close();
      document.body.innerHTML =
        '<main><label id="private" contenteditable>PRIVATE_ANSWER</label>' +
        '<div id="outer" role="tree" aria-label="Browse"><div role="treeitem">Folder' +
        '<div role="tablist" id="tabs" aria-label="Browse"><button role="tab" aria-expanded="maybe">A</button></div></div></div>' +
        '<div role="listbox" id="choices" aria-label="Browse" aria-owns="external"></div>' +
        '<div role="option" id="external" aria-selected="maybe">Choice</div>' +
        '<div id="standalone" aria-labelledby="private" aria-expanded="true">Summary</div>' +
        '<div id="editor" role="textbox" aria-label="Note" contenteditable aria-valuetext="PRIVATE_ANSWER">PRIVATE_ANSWER</div>' +
        '<div role="dialog" aria-label="Settings"><div role="checkbox" id="daily">Daily</div><div role="checkbox" id="weekly">Weekly</div></div>' +
        '<table aria-label="Schedule" id="schedule"><tr><th aria-sort="sideways">Day</th></tr><tr><td>Tuesday</td></tr></table>' +
        '<ul id="places" role="tree" aria-label="Places"><li role="none"><span role="treeitem" lang="fr" aria-expanded="true">Régions</span>' +
        '<ul role="group"><li role="none"><span role="treeitem" lang="it">Milano</span></li></ul></li></ul>' +
        '<ul id="mixed" role="listbox" aria-label="Preferences"><li><span role="option">One</span></li><li><button>Help</button></li></ul>' +
        '<div id="shadow-one"></div><div id="shadow-two"></div></main>';
      for (const host of document.querySelectorAll('#shadow-one,#shadow-two'))
        host.attachShadow({ mode: 'open' }).innerHTML =
          '<div id="tabs" role="tablist" aria-label="Browse"><button role="tab" aria-expanded="maybe">B</button></div>';
    });
    const edge = await scan(page, [...ids, 'table']);
    const contexts = edge.data.components;
    assert.ok(contexts.some(c => c.locatorAtScan.selector === '#tabs' && c.role === 'tablist'));
    assert.ok(contexts.some(c => c.locatorAtScan.selector === '#choices'));
    assert.ok(contexts.some(c => c.locatorAtScan.selector === '#standalone'));
    for (const [selector, name] of [
      ['#daily', 'Daily'],
      ['#weekly', 'Weekly']
    ])
      assert.ok(contexts.some(c => c.locatorAtScan.selector === selector && c.name === name));
    const sortedTable = contexts.find(c => c.locatorAtScan.selector === '#schedule');
    const sort = sortedTable.issues.find(i => i.rules.some(r => r.rule === 'invalid-header-sort'));
    assert.match(sort.impact, /which direction/);
    assert.match(sort.fix, /ascending, descending/);
    const sample = panel
      .locator('.aria-component p')
      .filter({ hasText: 'The group beside “Régions”' });
    assert.equal(await sample.locator('[lang=fr]').textContent(), 'Régions');
    assert.equal(await sample.locator('[lang=it]').textContent(), 'Milano');
    const mixed = contexts.find(c => c.locatorAtScan.selector === '#mixed');
    assert.ok(mixed.issues.some(i => i.rules.some(r => r.rule === 'aria-required-children')));
    assert.ok(
      !mixed.issues.some(
        i =>
          i.rules.some(r => r.rule === 'aria-required-children') &&
          i.rules.some(r => r.rule === 'aria-required-parent')
      )
    );
    assert.deepEqual(
      contexts
        .filter(c => c.locatorAtScan.shadowPath)
        .map(c => c.locatorAtScan.shadowPath)
        .sort(),
      [
        ['#shadow-one', '#tabs'],
        ['#shadow-two', '#tabs']
      ]
    );
    for (const [output, content] of Object.entries(edge))
      assert.equal(
        JSON.stringify(content).includes('PRIVATE_ANSWER'),
        false,
        output + ' leaked editable label text'
      );
    console.log(
      'Component diagnoses, raw evidence IDs, cross-check grouping, verified repairs, panel selection, filtered copies, restoration, ownership, shadow boundaries and editable privacy passed.'
    );
  } finally {
    await browser.close();
  }
}
run().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
