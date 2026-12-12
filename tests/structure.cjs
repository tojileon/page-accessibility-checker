const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright-core');
const scriptGroup = require('../scripts/script-group.cjs');
const directory = path.resolve(process.argv[2] || 'extension');
const ids = ['heading', 'tree', 'region'];

async function inspect(page, markup, title = 'Fixture', selected = ids) {
  await page.setContent(
    '<!doctype html><html lang="en"><title>' + title + '</title><main>' + markup + '</main></html>'
  );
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
    'audit-content.js'
  ]) {
    await page.addScriptTag({ path: path.join(directory, file) });
  }
  return scan(page, selected);
}
async function scan(page, selected) {
  return page.evaluate(async ids => {
    const { wcagAudit } = globalThis;
    wcagAudit.begin(ids, 'Regression');
    await wcagAudit.semantic(ids);
    wcagAudit.finish(ids, 'Regression');
    const checks = wcagAudit.snapshot().states.find(s => s.pageState === 'Regression').checks;
    return Object.fromEntries(checks.map(c => [c.id, c]));
  }, selected);
}
async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  try {
    const first = await browser.newPage();
    const sw = await inspect(
      first,
      `
      <style>body{font:13px Arial}.bar{display:flex}.bar span{display:flex;font-size:15px}</style>
      <div class="bar"><span id="account">Account</span></div><h2>Preferences</h2>
      <div role="group"><div style="font-size:11px"><span id="state" style="font-weight:bold;display:inline-block">State</span>
      <div><span class="section-title" id="filters" style="display:inline-block">Filters:</span>
      <div>Default summation</div></div>
      <div><span class="section-title" style="display:inline-block">Overlay strength</span>
      <div><span>0%</span><div role="slider" aria-label="Strength" aria-valuenow="30"></div><span>100%</span></div></div></div></div>
      <ul role="tree" aria-label="Fields"><li role="none"><span><img id="arrow" role="none" alt="Expanded" src="a.svg">
      <span role="treeitem" aria-expanded="true">Area</span></span><ul role="group" id="branch">
      <li role="none"><span role="treeitem">Victoria</span></li></ul></li></ul>
      <h1>Dataset</h1><svg aria-label="Interactive chart"><g>${[0, 1, 2, 3].map(i => '<g id="series' + i + '" role="region" aria-label=", line of with data points."><circle r="8"/></g>').join('')}</g></svg>`,
      'Workspace - Account'
    );
    const locations = (c, rule, status) =>
      c.findings.filter(f => f.rule === rule && f.status === status).map(f => f.selector);
    assert.deepEqual(locations(sw.heading, 'visual-heading', 'review'), [
      '#account',
      '#state',
      '#filters'
    ]);
    assert.deepEqual(sw.heading.notes, ['Heading outline: H2 Preferences → H1 Dataset']);
    assert.deepEqual(locations(sw.tree, 'aria-allowed-role', 'review'), ['#arrow']);
    assert.deepEqual(locations(sw.tree, 'tree-group-owner', 'review'), ['#branch']);
    assert.deepEqual(locations(sw.region, 'region-name-repeated', 'review'), [
      '#series0',
      '#series1',
      '#series2',
      '#series3'
    ]);

    const second = await browser.newPage();
    const generic = await inspect(
      second,
      `
      <article><p id="headline" style="font-size:2em">Quarterly outlook</p><p>A <b>short</b> note.</p>
      <div role="heading" aria-level="3" aria-label="Forecast">Overview</div>
      <label><strong>Office</strong><input></label><div hidden><h1>Private</h1></div></article>
      <div role="tree" aria-label="Files"><div role="treeitem" aria-expanded="true">Inbox
      <div role="group"><div role="treeitem">Mail</div></div></div><div role="treeitem" aria-expanded="true" aria-owns="archive">Archive</div>
      <div role="group" id="archive"><div role="treeitem">2025</div></div></div>
      <div role="treeitem" id="orphan">Loose file</div><ul><div id="badlist">Loose text</div></ul>
      <div role="region" id="unnamed"></div><section>Ordinary section</section>
      <span id="north" hidden>North</span><section id="north1" aria-labelledby="north" aria-label="Ignored">Revenue</section>
      <div id="north2" role="region" aria-label="North"></div><div role="region" hidden aria-label="North"></div>
      <section aria-label="South"><div role="region" aria-label="North"></div></section>
      <div role="listbox" aria-label="Empty unrelated control"></div>`
    );
    assert.deepEqual(locations(generic.heading, 'visual-heading', 'review'), ['#headline']);
    assert.deepEqual(generic.heading.notes, ['Heading outline: H3 Forecast']);
    assert.equal(locations(generic.tree, 'tree-group-owner', 'review').length, 0);
    assert.deepEqual(locations(generic.tree, 'aria-required-parent', 'fail'), ['#orphan']);
    assert.ok(generic.tree.findings.some(f => f.rule === 'list' && f.status === 'fail'));
    assert.ok(
      !generic.tree.findings.some(f => f.rule === 'aria-required-children' && f.status === 'fail')
    );
    assert.deepEqual(locations(generic.region, 'region-unnamed', 'review'), ['#unnamed']);
    assert.ok(!generic.region.findings.some(f => f.status === 'fail'));
    assert.equal(
      generic.region.findings.find(f => f.rule === 'region-unnamed').criterion,
      'Best practice'
    );
    const restoredRegion = await second.evaluate(() => {
      const audit = globalThis.wcagAudit;
      const saved = audit.snapshot();
      const unnamed = snapshot =>
        snapshot.states
          .flatMap(state => state.checks)
          .flatMap(check => check.findings)
          .find(f => f.selector === '#unnamed');
      // The form a 2.6.0 session saved.
      Object.assign(unnamed(saved), { rule: 'region-name', status: 'fail', criterion: '1.3.1 A' });
      audit.clear();
      if (!audit.restore(saved)) throw new Error('Saved session did not restore');
      return unnamed(audit.snapshot());
    });
    assert.equal(restoredRegion.rule, 'region-unnamed');
    assert.equal(restoredRegion.status, 'review');
    assert.equal(restoredRegion.criterion, 'Best practice');

    // Rules added for wider WCAG coverage, and a menu item with no name.
    const wider = [
      'button',
      'link',
      'frame',
      'bypass',
      'language',
      'input-purpose',
      'link-colour',
      'keyboard',
      'zoom',
      'timing',
      'tree',
      'widget',
      'image'
    ];
    const extraPage = await browser.newPage();
    const extra = await inspect(
      extraPage,
      `
      <meta name="viewport" content="width=device-width, user-scalable=no">
      <button id="emptyButton"></button>
      <div role="menu" aria-label="Actions"><div role="menuitem" id="blankItem" tabindex="-1"></div>
      <div role="menuitem" tabindex="-1">Copy</div></div>
      <iframe id="untitled" src="about:blank"></iframe>
      <p id="badLang" lang="english">Hello</p>
      <label>Email <input id="email" autocomplete="emailaddress"></label>
      <p style="color:#000">Read <a href="#terms" id="plainLink" style="color:#111;text-decoration:none">the terms</a> before you start.</p>
      <div id="scroller" style="overflow:auto;height:40px;width:200px">${'Long notes line. '.repeat(40)}</div>
      <dl id="badDl"><p>Loose</p></dl>
      <details><summary id="emptySummary"></summary>More</details>
      <div role="progressbar" id="bar" aria-valuenow="40"></div>
      <marquee id="ticker">News</marquee>
      <object id="chart" data="missing.svg" type="image/svg+xml"></object>
      <input type="image" id="imageButton" src="go.png">`,
      'Wider coverage',
      wider
    );
    const found = (c, rule) =>
      c.findings.filter(f => f.rule === rule && f.status !== 'pass').map(f => f.selector);
    assert.deepEqual(found(extra.button, 'aria-command-name'), ['#blankItem']);
    assert.deepEqual(found(extra.link, 'aria-command-name'), []);
    assert.deepEqual(found(extra.frame, 'frame-title'), ['#untitled']);
    assert.ok(!extra.frame.findings.some(f => f.status === 'untested'));
    assert.match(
      extra.button.findings.find(f => f.rule === 'button-name' && f.selector === '#emptyButton')
        .evidence,
      /visible to screen readers\. aria-label/
    );
    assert.ok(extra.button.findings.some(f => f.status === 'untested'));
    assert.ok(extra.bypass.findings.some(f => f.rule === 'bypass' && f.status === 'pass'));
    const lang = extra.language.findings.find(f => f.rule === 'valid-lang' && f.status === 'fail');
    assert.equal(lang.selector, '#badLang');
    assert.equal(lang.criterion, '3.1.2 AA');
    assert.equal(
      extra.language.findings.find(f => f.rule === 'html-has-lang').criterion,
      '3.1.1 A'
    );
    assert.deepEqual(found(extra['input-purpose'], 'autocomplete-valid'), ['#email']);
    assert.deepEqual(found(extra['link-colour'], 'link-in-text-block'), ['#plainLink']);
    assert.deepEqual(found(extra.keyboard, 'scrollable-region-focusable'), ['#scroller']);
    assert.equal(found(extra.zoom, 'meta-viewport').length, 1);
    assert.deepEqual(found(extra.timing, 'marquee'), ['#ticker']);
    assert.equal(extra.timing.findings.find(f => f.rule === 'marquee').criterion, '2.2.2 A');
    assert.deepEqual(found(extra.tree, 'definition-list'), ['#badDl']);
    assert.deepEqual(found(extra.widget, 'summary-name'), ['#emptySummary']);
    const bar = extra.widget.findings.find(f => f.rule === 'aria-progressbar-name');
    assert.equal(bar.selector, '#bar');
    assert.equal(bar.criterion, '1.1.1 A');
    assert.deepEqual(found(extra.image, 'object-alt'), ['#chart']);
    // One image button, reported once with both criteria.
    assert.deepEqual(found(extra.button, 'input-image-alt'), ['#imageButton']);
    assert.deepEqual(found(extra.image, 'input-image-alt'), []);
    assert.equal(
      extra.button.findings.find(f => f.rule === 'input-image-alt').criterion,
      '1.1.1 A, 4.1.2 A'
    );
    const actPage = await browser.newPage();
    const roles = await inspect(
      actPage,
      `
      <p id="paragraph" aria-braillelabel="Short">Quarterly growth</p>
      <div id="generic" aria-roledescription="chart type">Forecast</div>
      <h1 id="decorative" role="unknown none" aria-brailleroledescription="chart">Trend</h1>
      <span role="button" aria-braillelabel="Run">Run report</span>
      <p role="heading" aria-level="2" aria-braillelabel="Q4">Fourth quarter</p>
      <button role="none" aria-roledescription="action">Run</button>
      <h2 role="presentation" aria-live="polite" aria-brailleroledescription="title">Live</h2>
      <p aria-hidden="true" aria-braillelabel="Hidden">Hidden</p>
      <div role="gridcell" aria-rowindex="2">Sales</div>`,
      'Report',
      ['widget']
    );
    assert.deepEqual(locations(roles.widget, 'aria-prohibited-attr', 'fail').sort(), [
      '#decorative',
      '#generic',
      '#paragraph'
    ]);
    const badProperty = roles.widget.findings.find(
      f => f.selector === '#paragraph' && f.status === 'fail'
    );
    assert.match(badProperty.evidence, /aria-braillelabel on role paragraph/);
    assert.ok(
      roles.widget.findings.some(f => f.rule === 'aria-required-parent' && f.status === 'fail')
    );

    // Rerun on the same document. Exercise duplicate directives, permitted
    // keywords, numeric prefixes and boundaries as well as invalid values.
    await actPage.evaluate(() => {
      const meta = document.createElement('meta');
      meta.name = 'viewport';
      document.head.append(meta);
    });
    for (const [content, invalid] of [
      ['width=device-width, user-scalable=bogus', 'user-scalable=bogus'],
      ['MAXIMUM-SCALE = unknown', 'maximum-scale=unknown'],
      ['width=device-width user-scalable=-0.5', 'user-scalable=-0.5'],
      ['maximum-scale=device-height; user-scalable=device-width', null],
      ['user-scalable=bad; user-scalable=YES; maximum-scale=2.5x', null],
      ['user-scalable=-1; maximum-scale=-1', null],
      ['width=device-width', null]
    ]) {
      await actPage.locator('meta[name=viewport]').evaluate((el, value) => {
        el.content = value;
      }, content);
      const { zoom } = await scan(actPage, ['zoom']);
      const failures = zoom.findings.filter(f => f.rule === 'meta-viewport' && f.status === 'fail');
      assert.equal(failures.length, invalid ? 1 : 0, content);
      if (invalid) assert.ok(failures[0].evidence.includes(invalid), failures[0].evidence);
    }
    // Found by the W3C ACT Rules test cases: labels inside words, and ARIA grid headers.
    const act = await inspect(
      await browser.newPage(),
      `
      <a id="partWord" href="#it" aria-label="Discover Italy">Discover It</a>
      <a id="digit" href="#one" aria-label="1a">1</a>
      <a id="wholeWords" href="#next" aria-label="Next page">Next</a>
      <label for="post">Post</label><input id="post" aria-label="Postal code">
      <div role="grid" id="rooms"><div role="row"><div role="columnheader" id="room">Room</div>
      <div role="columnheader" id="occupant">Occupant</div></div>
      <div role="row"><div role="gridcell">1A</div></div><div role="row"><div role="gridcell">2A</div></div></div>`,
      'ACT',
      ['label-name', 'table']
    );
    const words = act['label-name'].findings
      .filter(f => f.status === 'review')
      .map(f => f.selector);
    assert.deepEqual(words.sort(), ['#digit', '#partWord', '#post']);
    assert.match(
      act['label-name'].findings.find(f => f.selector === '#partWord').evidence,
      /not in the name as whole words/
    );
    assert.deepEqual(locations(act.table, 'aria-header-no-cells', 'fail'), ['#occupant']);
    assert.equal(
      act.table.findings.find(f => f.rule === 'aria-header-no-cells').criterion,
      '1.3.1 A'
    );
    const imageOnly = await scan(extraPage, ['image']);

    // Focus indicators: common ways an indicator is removed, replaced or drawn elsewhere.
    const notesPage = await browser.newPage();
    await inspect(
      notesPage,
      '<label id="caption">Notes</label><div id="notes" role="textbox" aria-labelledby="caption" aria-checked="true" contenteditable></div>',
      'Editable widget',
      ['widget']
    );
    await notesPage.locator('#notes').fill('PRIVATE_WIDGET_ANSWER');
    const notes = await scan(notesPage, ['widget']);
    assert.ok(notes.widget.findings.some(f => f.status === 'fail' && f.selector === '#notes'));
    const savedNotes = await notesPage.evaluate(() => {
      const snapshot = globalThis.wcagAudit.snapshot();
      return { snapshot, report: globalThis.wcagUi.report.format(snapshot.states[0]) };
    });
    assert.match(savedNotes.report, /#notes/);
    assert.doesNotMatch(JSON.stringify(savedNotes), /PRIVATE_WIDGET_ANSWER/);
    await notesPage.close();

    const focusPage = await browser.newPage();
    const focus = await inspect(
      focusPage,
      `
      <style>
        #bare:focus{outline:none}
        #shadow:focus{outline:none} #shadow:focus-visible{box-shadow:0 0 0 3px #036}
        #slow{transition:outline-color 1s;outline:2px solid transparent} #slow:focus{outline-color:#036}
        .switch input{position:absolute;opacity:0} .switch input:focus-visible + span{outline:2px solid #036}
        .card:focus-within{border:2px solid #036} .card a:focus{outline:none} .card{border:2px solid transparent}
        #always{outline:2px solid #036} #always:focus{outline:2px solid #036}
        .skip{position:absolute;left:-999px} .skip:focus{left:8px}
      </style>
      <a class="skip" id="skip" href="#x">Skip to content</a>
      <button id="native">Native ring</button>
      <button id="bare">No ring</button>
      <button id="shadow">Shadow ring</button>
      <button id="slow">Animated ring</button>
      <label class="switch"><input type="checkbox" id="toggle"><span>Alerts</span></label>
      <div class="card"><a id="inCard" href="#card">Card link</a></div>
      <button id="always">Always outlined</button>
      <button id="disabled" disabled>Disabled</button>
      <a href="#menu" id="drops" onfocus="blur();">Lost link</a>
      <button id="dropsAgain" onfocus=" this.blur() ">Lost button</button>
      <button id="indirect" onfocus="if (this.id) this.blur()">Conditional</button>
      <button id="delayed" onfocus="requestAnimationFrame(() => this.blur())">Delayed</button>
      <button id="moves" onfocus="document.getElementById('native').focus()">Transfer</button>
      <button id="restores" onfocus="this.blur(); requestAnimationFrame(() => document.getElementById('native').focus())">Transfer later</button>
      <button id="removed" tabindex="-1">Not in tab order</button>
      <input id="field" aria-label="Search" style="outline:none">
      <h3 contenteditable id="editable-heading" style="outline:none">PRIVATE_FOCUS_ANSWER</h3>
      <input type="password" id="password" value="PRIVATE_FOCUS_ANSWER" style="outline:none">
      <div id="editor" contenteditable tabindex="0" style="outline:none">PRIVATE_FOCUS_ANSWER</div>
      <div id="host"><template shadowrootmode="open"><div id="nested"><template shadowrootmode="open">
        <style>:host(:focus-within){outline:2px solid blue}button:focus{outline:none}</style>
        <button id="deep">Shadow action</button>
      </template></div><slot></slot></template><button id="slotted">Slotted action</button></div>
      <div tabindex="-1"><template shadowrootmode="open"><button>Skipped action</button></template></div>
      <div inert><template shadowrootmode="open"><button>Inert action</button></template></div>`,
      'Focus',
      ['focus']
    );
    const outcome = id =>
      focus.focus.findings
        .filter(f => f.selector === '#' + id)
        .map(f => f.status)
        .join();
    for (const id of ['native', 'shadow', 'slow', 'toggle', 'inCard', 'skip'])
      assert.equal(outcome(id), 'pass', id);
    assert.equal(outcome('bare'), 'fail');
    assert.equal(outcome('field'), 'fail');
    assert.equal(outcome('always'), 'review');
    assert.equal(outcome('disabled'), '');
    assert.equal(outcome('drops'), 'fail');
    assert.equal(outcome('dropsAgain'), 'fail');
    assert.equal(outcome('indirect'), 'review');
    assert.equal(outcome('delayed'), 'review');
    assert.equal(outcome('moves'), '');
    assert.equal(outcome('restores'), '');
    const lost = focus.focus.findings.find(f => f.selector === '#drops');
    assert.equal(lost.rule, 'focus-indicator-lost');
    assert.equal(lost.criterion, '2.1.1 A, 2.4.7 AA');
    assert.match(lost.verify, /Shift\+Tab/);
    assert.equal(outcome('removed'), '');
    const deep = focus.focus.findings.find(f => f.label.includes('Shadow action'));
    assert.equal(deep.status, 'pass');
    assert.match(deep.evidence, /outline on an ancestor/);
    assert.equal(outcome('slotted'), 'pass');
    assert.equal(outcome('password'), 'fail');
    assert.equal(outcome('editor'), 'fail');
    assert.doesNotMatch(JSON.stringify(focus), /PRIVATE_FOCUS_ANSWER|Inert action|Skipped action/);
    const focusReport = await focusPage.evaluate(() =>
      globalThis.wcagUi.report.format(globalThis.wcagAudit.snapshot().states[0])
    );
    assert.match(focusReport, /Password field/);
    assert.match(focusReport, /Remove the blur\(\) call/);
    assert.doesNotMatch(focusReport, /PRIVATE_FOCUS_ANSWER/);
    const bare = focus.focus.findings.find(f => f.selector === '#bare');
    assert.equal(bare.criterion, '2.4.7 AA');
    assert.match(bare.evidence, /outline is none while focused/);
    assert.match(bare.fix, /focus-visible/);
    assert.match(
      focus.focus.findings.find(f => f.selector === '#shadow').evidence,
      /box shadow on the control/
    );
    assert.match(
      focus.focus.findings.find(f => f.selector === '#toggle').evidence,
      /the element after it/
    );
    assert.match(
      focus.focus.findings.find(f => f.selector === '#inCard').evidence,
      /border on an ancestor/
    );
    // The focus check returns focus to where it was.
    assert.equal(
      await focusPage.evaluate(async () => {
        globalThis.wcagPanel.close();
        const root = document.getElementById('host').shadowRoot.getElementById('nested').shadowRoot;
        root.getElementById('deep').focus();
        await globalThis.wcagFocus.inspect(
          ['focus'],
          () => {},
          () => {}
        );
        return root.activeElement?.id;
      }),
      'deep'
    );
    assert.deepEqual(found(imageOnly.image, 'input-image-alt'), ['#imageButton']);
    assert.deepEqual(locations(generic.region, 'region-name-repeated', 'review'), [
      '#north1',
      '#north2'
    ]);
    assert.equal(generic.region.findings.filter(f => f.status === 'pass').length, 2);
    const article = await inspect(
      await browser.newPage(),
      `
      <article><h1>Field notes</h1><p>We found <strong>three orchids</strong>.</p>
      <section aria-labelledby="species"><h2 id="species">Species</h2>
      <ul><li>Bee orchid</li><li>Lady orchid</li></ul></section>
      <section aria-label="Distribution"><h2>Habitat</h2><p>Chalk grassland</p></section></article>`
    );
    assert.deepEqual(article.heading.notes, [
      'Heading outline: H1 Field notes → H2 Species → H2 Habitat'
    ]);
    assert.equal(article.region.findings.length, 2);
    for (const check of Object.values(article)) {
      assert.ok(check.findings.length > 0);
      assert.ok(
        check.findings.every(f => f.status === 'pass'),
        check.label
      );
    }
    assert.equal(
      sw.tree.findings.find(f => f.rule === 'aria-allowed-role' && f.selector === '#arrow')
        .criterion,
      'Best practice'
    );
    const restoredRole = await first.evaluate(() => {
      const audit = globalThis.wcagAudit;
      const saved = audit.snapshot();
      const roleFinding = snapshot =>
        snapshot.states
          .flatMap(state => state.checks)
          .flatMap(check => check.findings)
          .find(f => f.rule === 'aria-allowed-role' && f.selector === '#arrow');
      Object.assign(roleFinding(saved), { status: 'fail', criterion: '1.3.1 A' });
      audit.clear();
      if (!audit.restore(saved)) throw new Error('Saved session did not restore');
      return roleFinding(audit.snapshot());
    });
    assert.equal(restoredRole.status, 'review');
    assert.equal(restoredRole.criterion, 'Best practice');
    const selected = ['table', 'widget', 'label-name'];
    const portal = await browser.newPage();
    const data = await inspect(
      portal,
      `
      <table id="results"><thead><tr><td><a href="#sort" aria-label="Sort Gender">Gender</a></td></tr></thead>
      <tbody><tr><td headers="missing">Customers</td></tr></tbody></table>
      <button id="download" aria-label="Export">Download table</button>
      <button role="switch" id="auto" aria-checked="false">Automatic Retrieval</button>
      <table id="layout"><tr><td>0%</td><td><div role="slider" tabindex="0" aria-label="Opacity"></div></td><td>100%</td></tr></table>
      <div role="tablist"><button role="tab" aria-selected="true" aria-controls="missing-panel">Fields</button></div>`,
      'Data portal',
      selected
    );
    const issue = (c, rule, status) =>
      c.findings.filter(f => f.rule === rule && f.status === status);
    assert.ok(issue(data.table, 'td-headers-attr', 'fail').length);
    assert.equal(issue(data.table, 'verify-header-sort', 'review').length, 1);
    assert.ok(data.table.notes.some(n => n.includes('aria-sort absent')));
    assert.ok(
      !data.table.findings.some(
        f => f.status === 'pass' && f.evidence?.includes('aria-sort absent')
      )
    );
    assert.deepEqual(locations(data.table, 'layout-table-control', 'review'), ['#layout']);
    assert.ok(
      issue(data.widget, 'aria-required-attr', 'fail').some(f =>
        f.evidence.includes('aria-valuenow')
      )
    );
    assert.ok(
      issue(data.widget, 'aria-valid-attr-value', 'fail').some(f =>
        f.evidence.includes('missing-panel')
      )
    );
    // axe marks these rules experimental, so their violations need review.
    assert.ok(!data['label-name'].findings.some(f => f.status === 'fail'));
    const mismatch = issue(data['label-name'], 'label-content-name-mismatch', 'review')[0];
    assert.match(mismatch.evidence, /Visible label “Download table”. Accessible name “Export”/);
    assert.match(mismatch.evidence, /experimental/);
    assert.ok(!issue(data.table, 'td-has-header', 'fail').length);
    await portal.locator('#auto').evaluate(el => el.setAttribute('aria-checked', 'true'));
    const again = await scan(portal, selected);
    assert.ok(
      again.widget.notes.some(
        n =>
          n.includes('Automatic Retrieval') &&
          n.includes('Before: checked=false. Now: checked=true.')
      )
    );
    await portal.locator('#auto').evaluate(el => el.replaceWith(el.cloneNode(true)));
    const replaced = await scan(portal, selected);
    assert.ok(
      replaced.widget.notes.some(
        n =>
          n.includes('Automatic Retrieval') &&
          n.includes('No matching control') &&
          !n.includes('Before:')
      )
    );
    // Clearing the session also forgets the before/after samples, so restore last.
    const restoredMismatch = await portal.evaluate(() => {
      const audit = globalThis.wcagAudit;
      const saved = audit.snapshot();
      const find = snapshot =>
        snapshot.states
          .flatMap(state => state.checks)
          .flatMap(check => check.findings)
          .find(f => f.rule === 'label-content-name-mismatch' && f.status !== 'pass');
      // The form a 2.6.0 session saved.
      Object.assign(find(saved), { status: 'fail', evidence: 'Saved evidence.' });
      audit.clear();
      if (!audit.restore(saved)) throw new Error('Saved session did not restore');
      return find(audit.snapshot());
    });
    assert.equal(restoredMismatch.status, 'review');
    assert.match(
      restoredMismatch.evidence,
      /^Saved evidence\. axe marks this rule as experimental/
    );

    const form = await browser.newPage();
    await form.route('https://forms.test/', route =>
      route.fulfill({ contentType: 'text/html', body: '<html></html>' })
    );
    await form.goto('https://forms.test/');
    const fields = await inspect(
      form,
      `
      <form><div><label for="mail">Email</label><input id="mail" type="email"></div>
      <div><label>Message<textarea id="message">PRIVATE_ANSWER</textarea></label></div>
      <div><label for="size">Parcel</label><label for="size">size</label><input id="size"></div>
      <div><label for="zone">Zone</label><input id="zone" aria-label="Area"></div>
      <div><label for="gone">Town</label><div><input id="town" title="Town"></div></div>
      <div><span>Reference</span><input id="reference" aria-label="Reference"></div>
      <div><span id="legend">Delivery</span><span id="qualifier" hidden>address</span><input id="street" aria-labelledby="legend qualifier" title="Ignored"></div>
      <div><span id="visible" aria-label="Area">Location</span><input id="different" aria-labelledby="visible"></div>
      <div><span id="district">District</span><input id="partial" aria-labelledby="district absent"></div>
      <div><span id="empty"></span><input id="emptyRef" aria-labelledby="empty" aria-label="Unit"></div>
      <div><span id="duplicate">East</span><span id="duplicate">West</span><input id="dupRef" aria-labelledby="duplicate"></div>
      <div><input id="allMissing" aria-labelledby="absent" title="Box"></div>
      <div><span id="tip">Use five digits</span><input id="zip" title="ZIP" aria-describedby="tip"></div>
      <fieldset><legend>Options</legend><input id="bare" title="Option"></fieldset>
      <div><span>Account</span><input id="missing" aria-labelledby="absent"></div>
      <div><label for="secret">Account</label><input id="secret" value="PRIVATE_ANSWER"></div>
      <div role="textbox" contenteditable="true" aria-label="Notes" id="notes">PRIVATE_ANSWER</div>
      <table><tr><td>Destination</td><td><input id="destination" title="Port" placeholder="Example"></td></tr></table>
      <div><span>Building</span><input id="ambiguous" aria-label="Unit"><span>Floor</span></div>
      <div><label for="backup">Email</label><input id="backup"></div>
      <div><label for="">Delivery speed</label><select id="speed"><option>Standard</option></select></div>
      <div><span>Depot</span><div id="depot" role="listbox" tabindex="0"><div role="option">West</div></div></div>
      <div><label for="referenceField">Shipment</label><span id="prefix">Code</span><input id="referenceField" aria-labelledby="prefix secret"></div>
      </form>`,
      'Delivery preferences',
      ['field', 'label-name']
    );
    const record = (id, status, pattern) => {
      const found = fields.field.findings.filter(f => f.selector === '#' + id);
      assert.equal(found.length, 1, id);
      assert.equal(found[0].status, status, id);
      assert.match(found[0].evidence, pattern, id);
      return found[0];
    };
    assert.equal(
      record('mail', 'pass', /“Email” from HTML label.*“Email” \(label for\)/).fix,
      undefined
    );
    record('message', 'pass', /“Message” from HTML label.*wrapping label/);
    record('size', 'pass', /“Parcel size” from HTML label.*“Parcel”.*“size”/);
    record('zone', 'pass', /“Area” from aria-label.*“Zone” \(label for\)/);
    assert.deepEqual(locations(fields['label-name'], 'associated-label-name', 'fail'), [
      '#zone',
      '#different'
    ]);
    record(
      'town',
      'review',
      /“Town” from title.*No linked visible caption.*“Town”.*“gone” has no control/
    );
    record(
      'reference',
      'review',
      /“Reference” from aria-label.*Possible nearby caption: “Reference”/
    );
    record(
      'street',
      'pass',
      /“Delivery address” from aria-labelledby.*“Delivery” \(aria-labelledby #legend\).*#qualifier “address” \(hidden\)/
    );
    assert.match(
      record('partial', 'review', /“District” from aria-labelledby.*#absent is missing/).fix,
      /Repair aria-labelledby.*unique/
    );
    record('emptyRef', 'review', /#empty contributes no text/);
    record('dupRef', 'review', /duplicate ID/);
    record('allMissing', 'review', /“Box” from title.*#absent is missing/);
    record('destination', 'review', /“Port” from title.*Possible nearby caption: “Destination”/);
    record('referenceField', 'pass', /field text withheld/);
    record('backup', 'pass', /“Email” from HTML label/);
    record('ambiguous', 'review', /Possible nearby caption: “Building”, “Floor”/);
    record('zip', 'pass', /“ZIP” from title/);
    record('bare', 'pass', /No linked visible caption/);
    record('missing', 'fail', /Accessible name is empty.*Possible nearby caption: “Account”/);
    const speed = record(
      'speed',
      'fail',
      /Accessible name is empty.*Possible nearby caption: “Delivery speed”/
    );
    assert.equal(speed.rule, 'select-name');
    assert.match(
      speed.fix,
      /Confirm which nearby text.*matching the label’s for attribute to the control’s id/
    );
    assert.match(speed.verify, /accessibility tree/);
    assert.match(
      record('depot', 'fail', /Accessible name is empty.*Possible nearby caption: “Depot”/).fix,
      /Use aria-labelledby to point the control to the visible label’s id/
    );
    const panel = form.getByRole('complementary', { name: 'Accessibility results' });
    const townRow = panel
      .locator('details')
      .filter({
        has: form.locator('summary').filter({ hasText: 'Check the visible caption for this field' })
      })
      .first();
    await townRow.locator('summary').first().click();
    const displayed = townRow.locator('.evidence');
    await displayed.waitFor();
    assert.match(await displayed.innerText(), /Accessible name/);
    await panel.getByRole('button', { name: /^Fail \d+$/ }).click();
    await form
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://forms.test' });
    await panel.getByRole('button', { name: 'Copy report', exact: true }).click();
    await panel.getByRole('menuitem', { name: 'Detailed audit', exact: true }).click();
    await form.getByText('Report copied.').waitFor();
    const copied = await form.evaluate(() => navigator.clipboard.readText());
    for (const f of fields.field.findings) {
      assert.ok(copied.includes(f.evidence), f.selector);
      assert.ok(copied.includes(f.selector), f.selector);
      if (f.fix) assert.ok(copied.includes('Fix: ' + f.fix), f.selector);
    }
    assert.doesNotMatch(copied, /Fix: Select element must have an accessible name/);
    assert.deepEqual(
      copied.split('\n').filter(line => line.includes('PRIVATE_ANSWER')),
      []
    );
    assert.ok(!JSON.stringify(fields).includes('PRIVATE_ANSWER'));

    const invoices = await browser.newPage();
    const invoice = await inspect(
      invoices,
      `
      <table id="invoice"><caption>Invoices</caption><thead><tr><th scope="col">Client</th>
      <th scope="col" aria-sort="ascending"><button aria-label="Amount, sort invoices">Amount</button></th></tr></thead>
      <tbody><tr><th scope="row">Acme</th><td>120</td></tr></tbody></table>
      <table role="presentation"><tr><td><label>Volume<input type="range"></label></td></tr></table>
      <label for="postal">Postal code</label><input id="postal" aria-label="Delivery district">
      <label>Payment method<select id="payment" aria-label="Billing type"><option>Card</option></select></label>
      <span hidden id="send-name">Send invoice today</span><button aria-labelledby="send-name">Send invoice</button>
      <button aria-label="Print"><svg aria-hidden="true"></svg></button>
      <div role="tablist"><button role="tab" aria-selected="true" aria-controls="sent">Sent</button></div>
      <div id="sent" role="tabpanel">Sent invoices</div>`,
      'Invoices',
      selected
    );
    assert.ok(invoice.table.notes.some(n => n.includes('aria-sort=ascending')));
    assert.equal(issue(invoice.table, 'layout-table-control', 'review').length, 0);
    assert.ok(!invoice.widget.findings.some(f => f.status === 'fail'));
    assert.deepEqual(locations(invoice['label-name'], 'associated-label-name', 'fail'), [
      '#postal',
      '#payment'
    ]);

    await invoices
      .locator('summary')
      .filter({ hasText: 'Inspect data cell headers' })
      .first()
      .click();
    const details = invoices
      .locator('details')
      .filter({ has: invoices.getByRole('button', { name: 'Inspect cell', exact: true }) })
      .last();
    await details.getByLabel('Row', { exact: true }).fill('2');
    await details.getByLabel('Column', { exact: true }).fill('2');
    await details.getByRole('button', { name: 'Inspect cell' }).click();
    assert.match(
      await details.getByRole('status').innerText(),
      /120.*Column header “Amount.*Row header “Acme”|120.*Row header “Acme”.*Column header “Amount/
    );
    await invoices
      .locator('th[aria-sort]')
      .evaluate(el => el.setAttribute('aria-sort', 'descending'));
    assert.ok(
      (await scan(invoices, selected)).table.notes.some(n =>
        n.includes('Before: aria-sort=ascending. Now: aria-sort=descending.')
      )
    );
    console.log(
      'Data portal and unrelated structural, table, widget and visible label regressions passed.'
    );
  } finally {
    await browser.close();
  }
}
run().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
