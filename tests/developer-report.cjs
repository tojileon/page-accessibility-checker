const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require('playwright-core');

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  try {
    const context = await browser.newContext({ viewport: { width: 320, height: 640 } });
    const page = await context.newPage();
    await page.route('https://example.test/account', route =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html lang="en"><title>Account</title><main><h1>Account</h1><button id="profile">Save</button><p style="height:900px">Preferences</p><button id="notifications">Save</button><iframe title="Preferences" srcdoc="<button id=inside>Edit</button>"></iframe></main></html>'
      })
    );
    await page.goto('https://example.test/account');
    for (const file of [...scriptGroup('resultsOverlay'), ...scriptGroup('auditPanel')])
      await page.addScriptTag({ path: path.resolve(__dirname, '../extension', file) });
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    await page.evaluate(() => {
      function finding(id, label) {
        return {
          status: 'fail',
          title: 'Save button text has low contrast',
          rule: 'contrast',
          criterion: '1.4.3 AA',
          label,
          element: document.getElementById(id),
          selector: '#' + id,
          evidence: 'Measured 3.2:1 (required 4.5:1)',
          fix: 'Adjust the foreground or background.',
          verify: 'Rerun the contrast check on both Save buttons.'
        };
      }
      const frame = document.querySelector('iframe').contentDocument.getElementById('inside');
      window.fixture = {
        title: 'Account',
        url: location.href,
        pageState: 'Default state',
        selection: ['text'],
        notTested: ['Page title'],
        manual: [
          {
            label: 'Keyboard trap',
            status: 'fail',
            criterion: '2.1.2 A',
            steps: 'Open Edit, then press Tab.',
            note: 'Focus stays in the editor.'
          },
          { label: 'Reflow', status: 'untested' }
        ],
        checks: [
          {
            id: 'text',
            label: 'Text contrast',
            criterion: '1.4.3 AA',
            time: '2026-11-28T10:00:00Z',
            findings: [
              finding('profile', 'Profile → Save'),
              finding('notifications', 'Notifications → Save'),
              {
                ...finding('profile', 'Frame → Edit'),
                title: 'Frame sample',
                element: frame,
                selector: '#inside',
                status: 'review'
              },
              {
                ...finding('notifications', 'Notifications'),
                title: 'Incomplete sample',
                status: 'untested'
              }
            ]
          }
        ]
      };
      window.testRerun = ids => {
        window.reran = ids;
        return window.fixture;
      };
      document.getElementById('profile').focus();
      window.wcagPanel.open(window.fixture, window.testRerun);
    });
    const panel = page.getByRole('complementary', { name: 'Accessibility results' });
    const selector = panel.getByLabel('Location', { exact: true });
    const show = panel.getByRole('button', { name: 'Show on page', exact: true }).first();
    assert.equal(await panel.getByRole('button', { name: 'Fail 2', exact: true }).count(), 1);
    const filter = name => panel.getByRole('button', { name, exact: true }).click();
    await filter('Not tested 1');
    await page.locator('#notifications').evaluate(el => el.scrollIntoView());
    const untested = page.locator('.finding-box[data-status=untested]:visible');
    await untested.waitFor();
    assert.deepEqual(
      await untested.boundingBox(),
      await page.locator('#notifications').boundingBox()
    );
    await filter('All 4');
    // Scroll the same-origin frame into view. Both its button and the nearby
    // top-document occurrence must have boxes at their current page positions.
    await page.locator('iframe').evaluate(frame => frame.scrollIntoView());
    await page.waitForFunction(() => {
      const frame = document.querySelector('iframe');
      const frameRect = frame.getBoundingClientRect();
      const inner = frame.contentDocument.querySelector('button').getBoundingClientRect();
      const expected = [
        document.querySelector('#notifications').getBoundingClientRect(),
        { x: frameRect.x + frame.clientLeft + inner.x, y: frameRect.y + frame.clientTop + inner.y }
      ];
      const boxes = [
        ...document
          .querySelector('[data-wcag-audit-ui]')
          .shadowRoot.querySelectorAll('.finding-box')
      ].map(box => box.getBoundingClientRect());
      return (
        boxes.length === 2 &&
        expected.every(rect =>
          boxes.some(box => Math.abs(box.x - rect.x) < 1 && Math.abs(box.y - rect.y) < 1)
        )
      );
    });
    await panel
      .locator('.finding summary')
      .filter({ hasText: 'Save button text has low contrast' })
      .click();
    await selector.selectOption('1');
    await show.focus();
    await page.keyboard.press('Enter');
    const back = page.getByRole('button', { name: 'Back to results' });
    assert.match(await back.getAttribute('aria-describedby'), /location/);
    const description = page.locator('#location-description');
    assert.match(await description.innerText(), /Notifications → Save · Location 2 of 2/);
    assert.ok(await back.evaluate(e => e === e.getRootNode().activeElement));
    await page.keyboard.press('Enter');
    assert.equal(await selector.inputValue(), '1');
    assert.ok(await show.evaluate(e => e === e.getRootNode().activeElement));

    const report = await page.evaluate(() => window.wcagPanel.format(window.fixture));
    for (const line of [
      'Profile → Save  #profile',
      'Notifications → Save  #notifications',
      'Open Edit, then press Tab.',
      'Focus stays in the editor.',
      'Not tested: Page title',
      '3.2:1',
      'Fix: Adjust the foreground or background.',
      'Verify: Rerun the contrast check on both Save buttons.',
      'Reference: WCAG 1.4.3 https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html',
      'Reflow · Not tested'
    ])
      assert.ok(report.includes(line), line);
    assert.ok(report.indexOf('CONFIRMED FAILURES') < report.indexOf('NEEDS REVIEW'));
    // Only a recorded verdict counts as manual evidence; Reflow was left untested.
    // The text check has a Not tested finding, so it only partly ran.
    const coverage = report.split('WCAG 2.2 A/AA COVERAGE\n')[1].split('\n');
    assert.equal(coverage[0], 'Automatic checks run (0 of 55): none');
    assert.equal(
      coverage[1],
      'Automatic checks partly run (1 of 55): 1.4.3. See the Not tested findings.'
    );
    assert.equal(coverage[2], 'Manual verdicts recorded (1 of 55): 2.1.2');
    assert.match(coverage[3], /^No evidence in this report \(53 of 55\): 1\.1\.1, 1\.2\.1, /);
    assert.ok(!coverage[3].includes('1.4.3') && !coverage[3].includes('2.1.2'));
    assert.ok(!coverage[3].includes('4.1.1'));
    assert.match(coverage[4], /not a conformance statement/);
    const cover = await page.evaluate(() => {
      const { coverage } = window.wcagUi.report;
      const untested = { status: 'untested' };
      return {
        // A check whose run failed has only Not tested findings.
        failed: coverage({
          checks: [
            { criterion: '4.1.2 A', findings: [untested, untested] },
            { criterion: '2.4.2 A', findings: [{ status: 'pass' }] },
            { criterion: '3.1.1 A', findings: [] }
          ]
        }),
        aaa: coverage({
          checks: [{ criterion: '1.4.6 AAA', findings: [{ status: 'fail' }] }]
        })
      };
    });
    assert.equal(cover.failed[0], 'Automatic checks run (2 of 55): 2.4.2, 3.1.1');
    assert.ok(!cover.failed.some(line => line.startsWith('Automatic checks partly run')));
    assert.match(cover.failed[2], /4\.1\.2/);
    assert.equal(cover.aaa[0], 'Automatic checks run (1 of 55): 1.4.3');

    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'https://example.test'
    });
    await panel.getByRole('button', { name: 'Copy report' }).click();
    await panel.getByRole('menuitem', { name: 'Detailed audit', exact: true }).click();
    await page.getByText('Report copied.').waitFor();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    // The Windows clipboard uses CRLF for the report's line breaks.
    assert.equal(copied.replace(/\r\n/g, '\n'), report);
    const legacy = await page.evaluate(() => {
      const [check] = window.fixture.checks;
      const [finding] = check.findings;
      return window.wcagUi.report.data({
        ...window.fixture,
        checks: [{ ...check, findings: [{ ...finding, fix: finding.title }] }]
      }).findings[0];
    });
    assert.equal(legacy.fix, undefined, 'Saved issue titles are not copied as fixes');
    assert.equal(legacy.references[0].criterion, '1.4.3');

    // A duplicate DOM id should never be exported as a unique locator.
    await page.evaluate(() =>
      document.body.append(document.getElementById('profile').cloneNode(true))
    );
    assert.ok(
      !(await page.evaluate(() => window.wcagPanel.format(window.fixture))).includes('  #profile')
    );
    await page.locator('body > #profile').evaluate(e => e.remove());
    // Replacing an occurrence at the same selector must not redirect the finding to another node.
    await page.locator('#notifications').evaluate(e => e.replaceWith(e.cloneNode(true)));
    await page.waitForFunction(() => {
      const rect = document.querySelector('#notifications').getBoundingClientRect();
      const boxes = document
        .querySelector('[data-wcag-audit-ui]')
        .shadowRoot.querySelectorAll('.finding-box');
      return ![...boxes].some(box => Math.abs(box.getBoundingClientRect().y - rect.y) < 1);
    });
    await show.click();
    await page.getByText('This location is no longer visible. Run this check again.').waitFor();

    await filter('Review needed 1');
    const frameRow = panel.locator('.finding').filter({ hasText: 'Frame sample' });
    await frameRow.locator('summary').click();
    await frameRow.getByRole('button', { name: 'Show on page' }).click();
    const highlight = page.locator('.marker:visible');
    const target = page.frameLocator('iframe').getByRole('button', { name: 'Edit' });
    const actual = await highlight.boundingBox();
    const expected = await target.boundingBox();
    assert.ok(
      Math.abs(actual.x - expected.x) < 2 && Math.abs(actual.y - expected.y) < 2,
      'marker follows iframe target'
    );
    await back.focus();
    await page.keyboard.press('Escape');
    await panel.getByRole('button', { name: 'Run same checks again' }).click();
    assert.deepEqual(await page.evaluate(() => window.reran), ['text']);

    const failures = await page.evaluate(async () => {
      const result = await window.axe.run(document.querySelector('[data-wcag-audit-ui]'), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }
      });
      return result.violations.map(issue => [issue.id, issue.nodes.map(n => n.failureSummary)]);
    });
    assert.deepEqual(failures, []);
    assert.ok(await panel.evaluate(e => e.scrollWidth <= e.clientWidth));
    // A page focus target behind the panel must not disappear beneath it.
    await page.evaluate(() => {
      const control = document.createElement('button');
      control.id = 'behind';
      control.textContent = 'Page action';
      control.style.cssText = 'position:fixed;bottom:30px;right:30px';
      document.body.append(control);
      control.focus();
    });
    assert.ok(await back.isVisible());
    assert.ok(
      await page
        .locator('#behind')
        .evaluate(
          e =>
            e === document.activeElement &&
            document.elementFromPoint(
              e.getBoundingClientRect().x + 3,
              e.getBoundingClientRect().y + 3
            ) === e
        )
    );
    await back.click();
    // Child-document focus does not bubble into the document containing the panel.
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.evaluate(() => {
      const frame = document.querySelector('iframe');
      frame.style.cssText =
        'position:fixed;right:32px;bottom:70px;width:120px;height:40px;border:0';
      document.querySelector('#profile').after(frame);
      document.querySelector('#profile').focus();
    });
    const frameButton = page.frameLocator('iframe').getByRole('button', { name: 'Edit' });
    const hit = await frameButton.boundingBox();
    const point = { x: hit.x + hit.width / 2, y: hit.y + hit.height / 2 };
    assert.ok(
      await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y).hasAttribute('data-wcag-audit-ui'),
        point
      )
    );
    await page.keyboard.press('Tab');
    await page.waitForFunction(
      ({ x, y }) => document.elementFromPoint(x, y) === document.querySelector('iframe'),
      point
    );
    assert.ok(
      await frameButton.evaluate(el => el === document.activeElement && document.hasFocus())
    );
    await page.keyboard.press('Shift+Tab');
    await panel.waitFor({ state: 'visible' });
    await page.setViewportSize({ width: 320, height: 640 });
    // Increase inherited text metrics while retaining the 320 CSS pixel viewport.
    await page.addStyleTag({ content: 'html { font-size: 200% }' });
    assert.ok(await panel.evaluate(e => e.scrollWidth <= e.clientWidth));
    assert.ok(await panel.getByRole('button', { name: 'Close accessibility results' }).isVisible());
    await page.emulateMedia({ forcedColors: 'active' });
    await panel.getByRole('button', { name: 'Close accessibility results' }).focus();
    await page.keyboard.press('Escape');
    assert.equal(await panel.count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'profile');
    assert.ok(await page.evaluate(() => window.wcagPanel.restore()));
    await page.evaluate(() => history.pushState({}, '', '/other'));
    assert.equal(await page.evaluate(() => window.wcagPanel.restore()), false);
    console.log(
      'Developer report verified: all occurrences, safe locators, manual reproduction, copy, rerun, 320px layout, keyboard return, unobscured page focus, 200% font/320px reflow, forced colours, frame marker, route change and rendered axe scan.'
    );
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
