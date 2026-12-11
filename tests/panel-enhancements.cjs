// Extension enhancements: Copy JSON, check filter & search, contrast swatches & live preview,
// Focus Not Obscured (2.4.11), Tab-Order overlay, interactive Page Outline and guided Reflow tool.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright-core');
const readScanner = require('../scripts/read-scanner.cjs');
const scriptGroup = require('../scripts/script-group.cjs');
const directory = path.resolve(__dirname, '../extension');

const markup = `<!doctype html><html lang="en"><title>Panel Enhancements</title>
  <style>
    body { margin: 0; font: 16px Arial; background: #fff; color: #111; }
    #stickyHeader { position: fixed; top: 0; left: 0; right: 0; height: 60px; background: #222; color: #fff; z-index: 10; }
    #partialBanner { position: fixed; top: 100px; left: 0; width: 40px; height: 40px; background: #444; z-index: 10; }
    #coveredBtn { position: fixed; top: 10px; left: 10px; z-index: 1; }
    #partialBtn { position: fixed; top: 100px; left: 20px; width: 120px; height: 40px; z-index: 1; }
    #clearBtn { position: relative; margin-top: 180px; }
    #lowText { color: #888; background: #fff; margin: 16px; }
    #wideOverflow { width: 600px; height: 30px; background: #eee; }
  </style>
  <body>
    <header id="stickyHeader" aria-label="Site bar">Header</header>
    <div id="partialBanner" aria-label="Sticky badge"></div>
    <nav aria-label="Primary"><a href="#main" tabindex="1">Skip to main</a></nav>
    <main id="main">
      <h1>Main heading</h1>
      <h3>Skipped heading</h3>
      <button id="coveredBtn">Covered</button>
      <button id="partialBtn">Partially covered</button>
      <button id="clearBtn">Clear action</button>
      <button id="unnamed"></button>
      <p id="lowText">Low contrast text sample</p>
      <div id="wideOverflow">Overflowing box</div>
    </main>
  </body></html>`;

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'https://fixture.test'
    });
    const page = await context.newPage();
    await page.route('https://fixture.test/', route =>
      route.fulfill({ contentType: 'text/html', body: markup })
    );
    await page.goto('https://fixture.test/', { waitUntil: 'load' });
    for (const file of [
      'vendor/axe.min.js',
      'audit-axe.js',
      'results-shell.js',
      'language.js',
      'audit-checks.js',
      ...scriptGroup('auditPanel', directory),
      'audit-guided.js',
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

    // 1. Run text, button, and focus checks (testing 2.4.11 Focus Not Obscured + contrast + button).
    const source = readScanner(directory);
    const ids = ['text', 'button', 'focus'];
    await page.evaluate(ids => {
      globalThis.wcagAudit.begin(ids, 'Enhancements', 'AA', false);
      globalThis.pageContrast = {
        ...globalThis.pageContrast,
        scanInput: { options: { mode: 'scan', level: 'AA', reuse: false, auditChecks: ids } }
      };
    }, ids);
    await page.evaluate(source);
    const results = await page.evaluate(async ids => {
      await globalThis.wcagAudit.semantic(ids);
      globalThis.wcagAudit.finish(ids, 'Enhancements');
      return globalThis.wcagPanel.currentResults(location.href, 'Enhancements');
    }, ids);

    // Verify 2.4.11 Focus Not Obscured findings.
    const obscuredFail = results.findings.find(
      f => f.rule === 'focus-not-obscured' && f.locations.some(l => l.selector === '#coveredBtn')
    );
    assert.ok(obscuredFail, 'completely covered focused button fails 2.4.11');
    assert.equal(obscuredFail.status, 'fail');
    assert.equal(obscuredFail.criterion, '2.4.11 AA');

    const obscuredReview = results.findings.find(
      f =>
        f.rule === 'focus-partially-obscured' && f.locations.some(l => l.selector === '#partialBtn')
    );
    assert.ok(obscuredReview, 'partially covered focused button triggers 2.4.11 review');
    assert.equal(obscuredReview.status, 'review');
    assert.equal(obscuredReview.criterion, '2.4.11 AA');

    const clearObscured = results.findings.find(
      f =>
        (f.rule === 'focus-not-obscured' || f.rule === 'focus-partially-obscured') &&
        f.locations.some(l => l.selector === '#clearBtn')
    );
    assert.equal(clearObscured, undefined, 'unobscured button has no 2.4.11 finding');
    assert.ok(
      results.coverage.automatic.includes('2.4.11'),
      '2.4.11 included in automatic coverage'
    );

    const panel = page.getByRole('complementary', { name: 'Accessibility results' });

    // 2. Copy JSON button copies valid results@1 JSON.
    await panel.getByRole('button', { name: 'Copy JSON', exact: true }).click();
    await page.getByText('JSON report copied.').waitFor();
    const copiedJson = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
    assert.equal(copiedJson.schema, 'page-accessibility-checker/results@1');
    assert.equal(copiedJson.pageState, 'Enhancements');
    assert.ok(copiedJson.findings.some(f => f.rule === 'focus-not-obscured'));

    // 3. Check filter, quick search, and Copy filtered only checkbox.
    const checkFilter = panel.getByLabel('Filter findings by check');
    const copyFiltered = panel.getByLabel('Copy filtered only');
    const copyText = async name => {
      await panel.getByRole('button', { name, exact: true }).click();
      return page.evaluate(() => navigator.clipboard.readText());
    };
    const developerButton = 'Copy developer report';
    const fullDeveloper = await copyText(developerButton);
    assert.match(fullDeveloper, /Low contrast text sample/);
    assert.match(fullDeveloper, /#unnamed/);
    assert.equal(
      await copyFiltered.isVisible(),
      false,
      'Copy filtered only hidden when unfiltered'
    );
    const allVisibleBefore = await panel.locator('.finding:visible').count();
    await checkFilter.selectOption('button');
    const buttonVisible = await panel.locator('.finding:visible').count();
    assert.ok(buttonVisible > 0 && buttonVisible < allVisibleBefore, 'check filter narrows rows');
    assert.equal(await copyFiltered.isVisible(), true, 'Copy filtered only shown when filtered');
    assert.equal(await copyFiltered.isChecked(), false, 'Copy filtered only defaults to unchecked');
    await panel.locator('#statusFilters button[data-status=fail]').click();
    assert.equal(await panel.locator('.finding:visible').count(), 1);

    // Unchecked still copies the full report.
    await panel.getByRole('button', { name: 'Copy report', exact: true }).click();
    await page.getByText('Report copied.').waitFor();
    const fullWhileFiltered = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(fullWhileFiltered, /Low contrast text sample/);
    assert.doesNotMatch(fullWhileFiltered, /^Filtered view:/m);
    assert.equal(await copyText(developerButton), fullDeveloper);

    // Checked copies only the filtered text and JSON reports.
    await copyFiltered.check();
    await panel.getByRole('button', { name: 'Copy report', exact: true }).click();
    await page.getByText('Filtered report copied.').waitFor();
    const filteredText = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(filteredText, /^Filtered view: Status: Fail · Check: Button names$/m);
    assert.match(filteredText, /Buttons must have discernible text/);
    assert.doesNotMatch(filteredText, /Low contrast text sample/);
    assert.doesNotMatch(filteredText, /focus-not-obscured/);
    const filteredDeveloper = await copyText(developerButton);
    assert.match(filteredDeveloper, /Status: Fail · Check: Button names/);
    assert.match(filteredDeveloper, /1 to fix · 0 to review · 0 untested/);
    assert.match(filteredDeveloper, /#unnamed/);
    assert.doesNotMatch(filteredDeveloper, /Low contrast text sample|#coveredBtn/);
    for (const text of [filteredDeveloper, filteredText])
      assert.match(text, /Coverage describes the original scan/);

    await panel.getByRole('button', { name: 'Copy JSON', exact: true }).click();
    await page.getByText('Filtered JSON report copied.').waitFor();
    const filteredJson = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
    assert.equal(filteredJson.schema, 'page-accessibility-checker/results@1');
    assert.equal(filteredJson.filter.status, 'fail');
    assert.equal(filteredJson.filter.check, 'button');
    assert.equal(filteredJson.findings.length, 1);
    assert.equal(filteredJson.findings[0].check, 'button');
    assert.equal(filteredJson.summary.fail, 1);

    // Filtering to Pass copies passing observations without a misleading CONFIRMED FAILURES (0).
    await checkFilter.selectOption('all');
    await panel.locator('#statusFilters button[data-status=pass]').click();
    await panel.getByRole('button', { name: 'Copy report', exact: true }).click();
    await page.getByText('Filtered report copied.').waitFor();
    const passText = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(passText, /^Filtered view: Status: Pass$/m);
    assert.match(passText, /^PASSING OBSERVATIONS \(\d+\)$/m);
    assert.doesNotMatch(passText, /^CONFIRMED FAILURES/m);
    const passDeveloper = await copyText(developerButton);
    assert.match(passDeveloper, /Status: Pass/);
    assert.match(passDeveloper, /0 developer tasks/);
    assert.doesNotMatch(passDeveloper, /Fix first|#unnamed|#lowText/);

    await panel.locator('#statusFilters button[data-status=all]').click();
    assert.equal(await copyFiltered.isVisible(), false, 'Copy filtered only hides when cleared');
    assert.equal(await copyFiltered.isChecked(), false, 'Copy filtered only resets when cleared');

    const search = panel.getByLabel('Search findings');
    await search.fill('low contrast');
    assert.ok((await panel.locator('.finding:visible').count()) >= 1);
    assert.equal(await copyFiltered.isVisible(), true, 'Copy filtered only shown for search');
    await copyFiltered.check();
    for (const name of ['Copy report', developerButton]) {
      const match = await copyText(name);
      assert.match(match, /Search: "low contrast"/);
      assert.match(match, /Low contrast text sample/);
      assert.doesNotMatch(match, /#unnamed|#coveredBtn/);
    }
    await search.fill('no-such-finding-xyz');
    assert.equal(await panel.locator('.finding:visible').count(), 0);
    await panel.getByText('No findings match this filter.').waitFor();
    await copyFiltered.check();
    await panel.getByRole('button', { name: 'Copy report', exact: true }).click();
    await page.getByText('Filtered report copied.').waitFor();
    const emptySearchText = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(emptySearchText, /Filtered view: Search: "no-such-finding-xyz"/);
    assert.match(emptySearchText, /No findings match this filter\./);
    const emptyDeveloper = await copyText(developerButton);
    assert.match(emptyDeveloper, /Search: "no-such-finding-xyz"/);
    assert.match(emptyDeveloper, /0 developer tasks/);
    assert.doesNotMatch(emptyDeveloper, /#unnamed|#lowText|#coveredBtn/);
    await copyFiltered.uncheck();
    assert.equal(await copyText(developerButton), fullDeveloper);
    assert.equal(await copyText('Copy report'), fullWhileFiltered);
    await search.fill('');

    // 4. Contrast swatches, Copy hex & live Preview on page toggle + restore on close.
    const lowRow = panel
      .locator('.finding')
      .filter({ hasText: 'Low contrast text sample' })
      .first();
    await lowRow.locator('summary').click();
    await lowRow.getByRole('button', { name: 'Copy #767676' }).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '#767676');

    const beforeColor = await page.locator('#lowText').evaluate(el => getComputedStyle(el).color);
    const previewBtn = lowRow.getByRole('button', { name: 'Preview on page' });
    await previewBtn.click();
    assert.equal(await previewBtn.getAttribute('aria-pressed'), 'true');
    const previewColor = await page.locator('#lowText').evaluate(el => getComputedStyle(el).color);
    assert.equal(previewColor, 'rgb(118, 118, 118)');
    await previewBtn.click();
    assert.equal(await previewBtn.getAttribute('aria-pressed'), 'false');
    const restoredColor = await page.locator('#lowText').evaluate(el => getComputedStyle(el).color);
    assert.equal(restoredColor, beforeColor);

    // 5. Tab-Order overlay renders numbered pills in tabindex order and cleans up on hide.
    await panel.getByRole('button', { name: 'Show tab order' }).click();
    const pillCount = await page.evaluate(
      () =>
        document
          .querySelector('[data-wcag-audit-ui]')
          .shadowRoot.querySelectorAll('.tab-order-pill').length
    );
    assert.ok(pillCount >= 4, 'tab order pills drawn');
    await panel.getByRole('button', { name: 'Hide tab order' }).click();
    assert.equal(
      await page.evaluate(
        () =>
          document
            .querySelector('[data-wcag-audit-ui]')
            .shadowRoot.querySelectorAll('.tab-order-pill').length
      ),
      0
    );

    // 6. Interactive Page Outline lists headings (flagging skipped levels) and landmarks.
    const outlineSummary = panel.locator('#pageOutline > summary');
    await outlineSummary.click();
    await panel.locator('#pageOutline').getByText('Main heading').waitFor();
    await panel.locator('#pageOutline').getByText('Skipped', { exact: true }).waitFor();
    await panel.locator('#pageOutline').getByText('Primary').waitFor();
    await panel.locator('#pageOutline button').filter({ hasText: 'Skipped heading' }).click();

    // 7. Panel passes axe-core WCAG 2.2 AA and 320px/200% font reflow with all new UI open!
    const axeFailures = await page.evaluate(async () => {
      const result = await window.axe.run(document.querySelector('[data-wcag-audit-ui]'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
      });
      return result.violations.map(issue => [issue.id, issue.nodes.map(n => n.failureSummary)]);
    });
    assert.deepEqual(axeFailures, [], 'new panel controls pass axe WCAG 2.2 AA');

    await page.setViewportSize({ width: 320, height: 640 });
    await page.addStyleTag({ content: 'html { font-size: 200% }' });
    assert.ok(
      await panel.evaluate(e => e.scrollWidth <= e.clientWidth),
      'panel fits 320px at 200% font size with new controls open'
    );

    // 8. Subset rerun (Scan contrast after an earlier broader scan) auto-focuses Most recent run
    // so earlier ARIA/button findings are hidden until switched to All checks.
    await page.evaluate(() => {
      globalThis.wcagAudit.begin(['text', 'graphic'], 'Enhancements', 'AA', false);
      globalThis.pageContrast = {
        ...globalThis.pageContrast,
        scanInput: {
          options: { mode: 'scan', level: 'AA', reuse: false, auditChecks: ['text', 'graphic'] }
        }
      };
    });
    await page.evaluate(source);
    await page.evaluate(() => {
      globalThis.wcagAudit.finish(['text', 'graphic'], 'Enhancements');
    });
    await panel
      .getByText(/Showing the most recent run \(Text contrast, Icon and control contrast\)/)
      .waitFor();
    const subsetFilter = panel.getByLabel('Filter findings by check');
    assert.equal(await subsetFilter.inputValue(), 'recent');
    const subsetCopyFiltered = panel.getByLabel('Copy filtered only');
    assert.equal(
      await subsetCopyFiltered.isVisible(),
      true,
      'Copy filtered only is immediately visible on Most recent run subset view'
    );
    assert.ok(
      await panel.evaluate(e => e.scrollWidth <= e.clientWidth),
      'panel still fits 320px at 200% font size with Copy filtered only visible'
    );
    const subsetAxeFailures = await page.evaluate(async () => {
      const result = await window.axe.run(document.querySelector('[data-wcag-audit-ui]'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
      });
      return result.violations.map(issue => [issue.id, issue.nodes.map(n => n.failureSummary)]);
    });
    assert.deepEqual(subsetAxeFailures, [], 'Copy filtered only checkbox passes axe WCAG 2.2 AA');
    await subsetCopyFiltered.check();
    await panel.getByRole('button', { name: 'Copy JSON', exact: true }).click();
    await page.getByText('Filtered JSON report copied.').waitFor();
    const subsetJson = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
    assert.equal(subsetJson.filter.check, 'recent');
    assert.ok(
      subsetJson.findings.every(f => f.check === 'text' || f.check === 'graphic'),
      'filtered Most recent run JSON excludes earlier button/focus findings'
    );
    assert.equal(
      await panel
        .locator('.finding:visible')
        .filter({ hasText: 'Button has no accessible name' })
        .count(),
      0,
      'earlier button/ARIA findings are hidden during contrast-only rerun'
    );
    await subsetFilter.selectOption('all');
    assert.equal(
      await panel
        .locator('.finding:visible')
        .filter({ hasText: 'Button has no accessible name' })
        .count(),
      1,
      'switching to All checks restores earlier findings'
    );

    // 9. Guided Reflow Horizontal Overflow tool detects wideOverflow at 320px and clears once fixed.
    await panel.getByRole('button', { name: 'Close accessibility results' }).click();
    const overflowMsg = await page.evaluate(() => globalThis.wcagAudit.manualTool('reflow'));
    assert.match(overflowMsg, /Viewport width: 320px/);
    assert.match(overflowMsg, /Horizontal overflow of \d+px detected/);
    assert.match(overflowMsg, /#wideOverflow/);

    await page.evaluate(() => {
      document.getElementById('wideOverflow').style.width = '200px';
    });
    const cleanReflowMsg = await page.evaluate(() => globalThis.wcagAudit.manualTool('reflow'));
    assert.match(cleanReflowMsg, /No horizontal overflow detected at 320px/);

    console.log(
      'Extension enhancements verified: Copy JSON, check filter & search, contrast swatches & live preview, Focus Not Obscured (2.4.11), Tab-Order overlay, interactive Page Outline, guided Reflow check, 320px/200% reflow and axe WCAG 2.2 AA.'
    );
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
