const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright-core');
const scriptGroup = require('../scripts/script-group.cjs');
const directory = path.resolve(process.argv[2] || 'extension');

// Each axe failure should carry its own remedy, never the rule's title.
const markup = `<!doctype html><html lang="en"><head><title>Fixes</title>
  <meta name="viewport" content="width=device-width, user-scalable=no">
  <meta http-equiv="refresh" content="600"></head><body><main>
  <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" usemap="#map" alt="Map" width="20" height="20">
  <map name="map"><area id="area" href="#a" shape="rect" coords="0,0,20,20"></map>
  <div id="pic" role="img"></div>
  <iframe id="frame" src="about:blank"></iframe>
  <input id="purpose" aria-label="Fruit" autocomplete="banana">
  <div id="scroller" style="overflow:auto;height:30px;width:200px"><p style="height:200px">Long text</p></div>
  <blink id="blinking">Sale</blink>
  <marquee id="moving">News</marquee>
  <div id="slider" role="slider" aria-label="Volume"></div>
  <div id="pressed" role="button" tabindex="0" aria-pressed="maybe">Mute</div>
  <ul id="badList"><div>Item</div></ul>
  <li id="looseItem">Loose</li>
  <dl id="badDl"><p>Term</p></dl>
  <dt id="looseTerm">Term</dt>
  <table><tr><th scope="banana" id="badScope">Name</th></tr><tr><td id="self" headers="self">Ada</td></tr></table>
  <div id="fakeRole" role="banana">Odd</div>
  <div id="misspelled" aria-labell="Odd">Odd</div>
  <details><summary id="summary"></summary>More</details>
  <div id="tip" role="tooltip"></div>
  <div id="meter" role="meter" aria-valuenow="1" aria-valuemin="0" aria-valuemax="2"></div>
  <div id="progress" role="progressbar" aria-valuenow="1"></div>
  <h3 id="emptyHeading"></h3>
  </main></body></html>`;

const expected = {
  'area-alt': /image map area alt text/,
  'role-img-alt': /role="img" element an accessible name/,
  'frame-title': /title attribute that describes its content/,
  'autocomplete-valid': /HTML autocomplete token/,
  'scrollable-region-focusable': /tabindex="0"/,
  'meta-viewport': /user-scalable=no/,
  'meta-refresh': /timed meta refresh/,
  blink: /Remove the blink element/,
  marquee: /Replace the marquee element/,
  'aria-required-attr': /attributes required by the element’s role/,
  'aria-valid-attr-value': /value it allows/,
  list: /only li elements/,
  listitem: /directly inside a ul, ol or menu/,
  'definition-list': /only dt and dd groups/,
  dlitem: /inside a dl/,
  'td-headers-attr': /header cell in the same table/,
  'scope-attr-valid': /^If the cell needs a scope.*row, col, rowgroup or colgroup/,
  'aria-roles': /valid, non-abstract ARIA role/,
  'aria-valid-attr': /attribute’s spelling/,
  'summary-name': /summary element visible text/,
  'aria-tooltip-name': /tooltip text content/,
  'aria-meter-name': /what it measures/,
  'aria-progressbar-name': /task it tracks/,
  'empty-heading': /^If the element is a heading/
};

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: markup }));
    await page.goto('https://fixture.test/');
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
    ])
      await page.addScriptTag({ path: path.join(directory, file) });
    const findings = await page.evaluate(async () => {
      const { wcagAudit, wcagChecks } = globalThis;
      const ids = wcagChecks.filter(c => c.rules?.length).map(c => c.id);
      wcagAudit.begin(ids, 'Fixes');
      await wcagAudit.semantic(ids);
      wcagAudit.finish(ids, 'Fixes');
      return wcagAudit
        .snapshot()
        .states.find(s => s.pageState === 'Fixes')
        .checks.flatMap(c => c.findings)
        .map(({ rule, status, title, fix }) => ({ rule, status, title, fix }));
    });
    for (const [rule, pattern] of Object.entries(expected)) {
      const found = findings.filter(f => f.rule === rule && f.status !== 'pass');
      assert.ok(found.length, rule + ' is reported');
      for (const f of found) assert.match(f.fix || '', pattern, rule);
    }
    for (const f of findings.filter(f => f.status === 'fail'))
      assert.notEqual(f.fix, f.title, f.rule + ' fix repeats its title');

    // A malformed first entry must not hide a valid long delay. A later
    // shorter directive must not override the first effective refresh.
    const timing = await page.evaluate(async () => {
      const { wcagAudit } = globalThis;
      document.querySelectorAll('blink,marquee').forEach(el => el.remove());
      const meta = document.querySelector('meta[http-equiv=refresh]');
      meta.content = '0: invalid';
      for (const content of ['72001', '20']) {
        const copy = meta.cloneNode();
        copy.content = content;
        meta.parentNode.append(copy);
      }
      const ids = ['timing'];
      wcagAudit.begin(ids, 'Long delay');
      await wcagAudit.semantic(ids);
      wcagAudit.finish(ids, 'Long delay');
      return globalThis.wcagPanel.currentResults(location.href, 'Long delay');
    });
    assert.equal(timing.summary.fail, 0);
    const long = timing.findings.find(f => f.rule === 'meta-refresh-no-exceptions');
    assert.equal(long.status, 'review');
    assert.equal(long.criterion, '2.2.4 AAA, 3.2.5 AAA');
    assert.match(long.fix, /If targeting AAA/);
    assert.match(long.verify, /first valid/);
    assert.equal(long.references.length, 2);
    assert.ok(!timing.coverage.automatic.includes('2.2.4'));
    // A rule added to a check must come with a remedy for the verdict it is
    // listed under (review for best-practice and experimental rules, else
    // fail) and its own verification step, not the generic rerun.
    const missing = await page.evaluate(() => {
      const { wcagAudit, wcagChecks, axe } = globalThis;
      const tags = Object.fromEntries(axe.getRules().map(r => [r.ruleId, r.tags]));
      const rules = [...new Set(wcagChecks.flatMap(c => c.rules || []))];
      return rules.flatMap(rule => {
        const listed = tags[rule].some(t => t === 'best-practice' || t === 'experimental');
        const { fix, verify } = wcagAudit.axeGuidance(rule, listed ? 'review' : 'fail');
        return [!fix && rule + ' fix', !verify && rule + ' verify'].filter(Boolean);
      });
    });
    assert.deepEqual(missing, [], 'Audited axe rules without a fix or verification step');
    console.log(
      'Every audited axe rule has a fix and a verification step; ' +
        Object.keys(expected).length +
        ' were checked on a rendered page.'
    );
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exit(1);
});
