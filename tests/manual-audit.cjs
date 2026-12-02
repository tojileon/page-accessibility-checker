const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright-core');

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 600 } });
    await page.setContent('<main id="manual-session"></main>');
    await page.addStyleTag({ path: path.resolve(__dirname, '../extension/checker.css') });
    await page.addScriptTag({ path: path.resolve(__dirname, '../extension/audit-manual.js') });
    await page.evaluate(async () => {
      const container = document.querySelector('main');
      window.mountManual = async () => {
        container.hidden = false;
        await window.wcagManual.mount(container, {
          load: async () => structuredClone(window.store),
          save: async state => {
            if (window.failWrite) throw Error('Storage unavailable');
            window.store = structuredClone(state);
          },
          hide: () => {
            container.hidden = true;
          }
        });
      };
      await window.mountManual();
    });
    const trap = page.getByRole('checkbox', { name: 'Keyboard trap', exact: false });
    assert.equal(await page.locator('.manual-choices input[type=checkbox]').count(), 51);
    assert.deepEqual(await page.locator('.manual-choices fieldset > legend').allTextContents(), [
      'Perceivable',
      'Operable',
      'Understandable',
      'Robust'
    ]);
    // Every entry records one criterion.
    const criteria = await page.evaluate(() =>
      window.wcagManual.entries({}).map(entry => entry.criterion)
    );
    assert.ok(criteria.every(c => /^\d\.\d\.\d+ (A|AA)$/.test(c)));
    // With the automatic-only criteria, the checklist reaches all 55 A/AA criteria.
    const automaticOnly = ['1.3.1', '1.4.3', '1.4.11', '2.5.3', '2.5.8', '3.1.1'];
    const reached = new Set([...criteria.map(c => c.split(' ')[0]), ...automaticOnly]);
    assert.equal(reached.size, 55);
    assert.ok(!reached.has('4.1.1'));
    assert.ok(await page.getByRole('button', { name: 'Start selected (0)' }).isDisabled());
    // Groups start collapsed and show their selection counts.
    assert.deepEqual(await page.locator('.manual-choices summary').allTextContents(), [
      'Perceivable · 0 of 19 selected',
      'Operable · 0 of 18 selected',
      'Understandable · 0 of 12 selected',
      'Robust · 0 of 2 selected'
    ]);
    assert.equal(await page.locator('.manual-choices details[open]').count(), 0);
    // A whole group, then the whole list, can be selected and cleared at once.
    await page.locator('summary', { hasText: 'Perceivable' }).click();
    await page.getByRole('button', { name: 'Select all Perceivable' }).click();
    await page.getByRole('button', { name: 'Start selected (19)' }).waitFor();
    assert.equal(
      await page.locator('summary', { hasText: 'Perceivable' }).textContent(),
      'Perceivable · 19 of 19 selected'
    );
    await page.getByRole('button', { name: 'Clear Perceivable' }).click();
    await page.getByRole('button', { name: 'Select all 51 checks' }).click();
    await page.getByRole('button', { name: 'Start selected (51)' }).waitFor();
    await page.getByRole('button', { name: 'Clear selection' }).click();
    await page.getByRole('button', { name: 'Start selected (0)' }).waitFor();
    // Start selected stays in view while the list scrolls, and open groups are remembered.
    assert.equal(
      await page.locator('.manual-start').evaluate(e => getComputedStyle(e).position),
      'sticky'
    );
    await page.evaluate(() => window.mountManual());
    assert.deepEqual(
      await page.locator('.manual-choices details[open] summary').allTextContents(),
      ['Perceivable · 0 of 19 selected']
    );
    await page.locator('summary', { hasText: 'Operable' }).click();
    await trap.focus();
    await page.keyboard.press('Space');
    await page.getByRole('checkbox', { name: 'Focus visibility', exact: false }).check();
    await page.getByRole('button', { name: 'Start selected (2)' }).click();
    assert.equal(await page.locator(':focus').textContent(), '1 of 2 · Keyboard trap');

    await page
      .getByLabel('Page state and steps', { exact: false })
      .fill('Open Edit name using Enter.');
    await page
      .getByLabel('Observed result', { exact: false })
      .fill('Keyboard focus cycles without an exit.');
    const hide = page.getByRole('button', { name: 'Hide panel to test' });
    await hide.focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('main', { state: 'hidden' });
    await page.evaluate(() => window.mountManual());
    assert.equal(
      await page.getByLabel('Observed result', { exact: false }).inputValue(),
      'Keyboard focus cycles without an exit.'
    );
    assert.equal(
      await page.evaluate(
        () => window.wcagManual.entries(window.store).find(c => c.id === 'trap').status
      ),
      'untested'
    );
    await page.getByRole('radio', { name: 'Fail', exact: true }).check();
    await page.getByRole('button', { name: 'Save and next' }).click();
    await page.getByRole('button', { name: 'Skip for now' }).click();
    const results = await page.evaluate(() => window.wcagManual.entries(window.store));
    assert.equal(results.find(c => c.id === 'trap').status, 'fail');
    assert.equal(results.find(c => c.id === 'trap').steps, 'Open Edit name using Enter.');
    assert.equal(results.find(c => c.id === 'visible').status, 'untested');
    await page.getByRole('button', { name: 'Keyboard trap · Fail' }).click();
    await page.evaluate(() => {
      window.failWrite = true;
    });
    await hide.click();
    await page.getByRole('alert').filter({ hasText: 'could not be saved' }).waitFor();
    assert.ok(await page.locator('main').isVisible());
    await page.evaluate(() => {
      window.failWrite = false;
    });
    await hide.click();
    await page.waitForSelector('main', { state: 'hidden' });
    console.log(
      'Manual selection, keyboard start, draft resume, recorded failure, skipped check, and storage-error recovery passed.'
    );
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
