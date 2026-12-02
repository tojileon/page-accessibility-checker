const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const dir = path.join(__dirname, '../extension');

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
    const labels = [
      'Edit profile',
      'Account preferences',
      'Notification settings',
      'Billing address'
    ];
    const rows = Array.from({ length: 40 }, (_, i) => '<p>Section ' + (i + 1) + '</p>').join('');
    await page.setContent(
      '<style>body{color:#222;background:white;font:16px Arial}button{background:white} .weak{color:#999}</style>' +
        '<main><h1>Member services</h1>' +
        labels
          .map((label, i) => '<button class="' + (i % 2 ? '' : 'weak') + '">' + label + '</button>')
          .join(' ') +
        '<button disabled>Archive account</button><canvas role="img" aria-label="Visit history" width="40" height="20"></canvas>' +
        rows +
        '</main>'
    );
    const scan = readScanner(dir);
    await page.addScriptTag({ path: path.join(dir, 'reports.js') });
    for (const file of scriptGroup('resultsOverlay', dir))
      await page.addScriptTag({ path: path.join(dir, file) });
    const prior = page.getByRole('button', { name: 'Edit profile' });
    const panel = page.getByRole('complementary', { name: 'Contrast results' });
    const close = panel.getByRole('button', { name: 'Close results' });
    for (const mode of ['desktop', 'mobile', 'forced']) {
      const mobile = mode === 'mobile';
      await page.setViewportSize({ width: mobile ? 320 : 1100, height: mobile ? 640 : 800 });
      await page.emulateMedia({ forcedColors: mode === 'forced' ? 'active' : 'none' });
      await prior.focus();
      await page.evaluate(scan);
      assert.ok(await close.isVisible());
      await page.keyboard.press('Tab');
      assert.ok(await close.evaluate(e => e.getRootNode().activeElement === e));
      const body = panel.locator('#panelBody'),
        start = await close.boundingBox();
      assert.ok(start.height >= 44 && start.width >= 44);
      assert.ok(
        await body.evaluate(e => e.scrollWidth <= e.clientWidth && e.scrollHeight > e.clientHeight)
      );
      const first = await panel.locator('.finding').first().boundingBox();
      const footer = await panel.locator('footer').boundingBox();
      assert.ok(
        first.y + first.height <= footer.y,
        'At least one complete finding is visible before scrolling'
      );
      if (mode === 'desktop') {
        const list = panel.locator('.finding');
        const total = await list.count();
        assert.equal(await panel.getByLabel('Show boxes for').count(), 0);
        const badges = page.locator('button.badge:visible');
        const visibleRows = panel.locator('.finding:visible');
        const issues = panel.getByRole('button', { name: 'Fail + Review needed 3', exact: true });
        await issues.click();
        assert.deepEqual(await visibleRows.locator('.state').allTextContents(), [
          'Fail',
          'Fail',
          'Review needed'
        ]);
        const marked = await badges.allTextContents();
        assert.deepEqual(
          marked.map(t => t.replace(/^\d+ /, '')),
          ['Fail', 'Fail', 'Review needed']
        );
        await visibleRows.first().locator('input').uncheck();
        await panel.getByRole('button', { name: 'Hide boxes', exact: true }).click();
        await panel.getByRole('button', { name: /^Fail \d/ }).click();
        assert.equal(await visibleRows.count(), 2);
        assert.equal(await badges.count(), 0);
        await panel.getByRole('button', { name: 'Show boxes', exact: true }).click();
        assert.deepEqual(await badges.allTextContents(), [marked[1]]);
        await issues.click();
        assert.deepEqual(await badges.allTextContents(), marked.slice(1));
        await visibleRows.first().locator('input').check();
        assert.deepEqual(await badges.allTextContents(), marked);
        assert.equal(await issues.getAttribute('aria-pressed'), 'true');
        assert.equal(await panel.getByLabel('Results to copy').inputValue(), 'all');
        await panel.getByRole('button', { name: /^All \d/ }).click();
        assert.equal(await visibleRows.count(), total);
      }
      if (process.env.PANEL_SCREENSHOTS)
        await panel.screenshot({ path: path.join(process.env.PANEL_SCREENSHOTS, mode + '.png') });
      await body.evaluate(e => {
        e.scrollTop = e.scrollHeight;
      });
      assert.deepEqual(await close.boundingBox(), start);
      if (mobile) await close.click();
      else {
        await close.focus();
        await page.keyboard.press('Escape');
      }
      assert.equal(await panel.count(), 0);
      assert.equal(await page.locator('button.badge').count(), 0);
      assert.ok(await prior.evaluate(e => e === document.activeElement));
    }
    console.log(
      'Panel verified at desktop and 320px, plus forced colors. Close stays visible, Escape restores focus, and one status filter controls findings and overlays across hide/show and individual selections.'
    );
  } finally {
    await browser.close();
  }
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
