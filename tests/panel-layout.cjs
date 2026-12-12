// Real toolbar and extension storage, including reinjection after a reload.
const assert = require('node:assert/strict');
const {
  withBrowser,
  openPageToolbar,
  scanDocument,
  until
} = require('../scripts/agent-browser.cjs');

withBrowser(async (browser, extension) => {
  const page = browser.contexts()[0].pages()[0];
  const session = await browser.newBrowserCDPSession();
  const url = 'https://layout.example/check';
  const desktop = { width: 1200, height: 840 };
  page.setDefaultTimeout(4000);
  await page.setViewportSize(desktop);
  await page.route(url, r =>
    r.fulfill({
      contentType: 'text/html',
      body: `<!doctype html>
    <html lang="en"><title>Test layout</title><main><button></button><a href="#test"></a>
    <dialog aria-label="Options"><button></button></dialog></main></html>`
    })
  );
  const scan = () =>
    scanDocument(() => openPageToolbar(session, extension, page), url, 'Default state', [
      'button',
      'link'
    ]);
  await page.goto(url);
  const host = page.locator('[data-wcag-audit-ui=results]');
  const panel = host.locator('aside');
  const action = name => panel.getByRole('button', { name, exact: true });
  const rect = () =>
    panel.evaluate(el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return [x, y, width, height].map(Math.round);
    });
  async function drag(handle, dx, dy, cancel = false) {
    const { x, y, width, height } = await handle.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + dx, y + height / 2 + dy, { steps: 6 });
    if (cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
  }
  await scan();
  const [x, y, w, h] = await rect();
  assert.equal(x + w, desktop.width - 12);
  assert.equal(y + h, desktop.height - 12);
  async function assertDefault() {
    // The retest summary can make the automatic height taller after a reload.
    const [left, top, width, height] = await rect();
    assert.deepEqual([left, width, top + height], [x, w, desktop.height - 12]);
    assert.equal(await panel.evaluate(el => el.style.height), '');
  }
  const title = panel.locator('#panelTitle');
  assert.equal(await panel.locator('.panel-head button').count(), 1);
  assert.equal(await panel.locator('#layoutOptions,#panelLayout').count(), 0);
  assert(await title.evaluate(el => el.matches(':focus')));
  await page.keyboard.press('Tab');
  assert(await action('Close accessibility results').evaluate(el => el.matches(':focus')));
  await page.keyboard.press('Shift+Tab');
  assert(await title.evaluate(el => el.matches(':focus')));
  await drag(title, -240, -45);
  assert.deepEqual(await rect(), [x - 240, y - 45, w, h]);
  await drag(title, 120, 10, true);
  assert.deepEqual(await rect(), [x - 240, y - 45, w, h]);
  await drag(panel.locator('[data-edge=n]'), 0, -48);
  assert.equal((await rect())[3], h + 48);
  assert(
    await panel.evaluate(el => {
      const footer = el.querySelector('.copy-bar').getBoundingClientRect();
      return Math.abs(el.getBoundingClientRect().bottom - footer.bottom) <= 1;
    })
  );
  await drag(panel.locator('[data-edge=n]'), 0, 48);
  await drag(panel.locator('[data-edge=se]'), 72, -60);
  const saved = [x - 240, y - 45, w + 72, h - 60];
  assert.deepEqual(await rect(), saved);
  await page.reload();
  await scan();
  await until(async () => (await rect()).join() === saved.join(), 'restore floating layout');
  await title.press('Home');
  assert.deepEqual(await rect(), [12, y + 60, w + 72, h - 60]);
  assert(await title.evaluate(el => el.matches(':focus')));
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('ArrowUp');
  assert.deepEqual(await rect(), [12, y + 28, w + 104, h - 60]);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowUp');
  assert.deepEqual(await rect(), [44, y + 28, w + 104, h - 92]);
  await title.press('End');
  assert.deepEqual(await rect(), [x - 104, y + 92, w + 104, h - 92]);
  const search = panel.locator('input[type=search]');
  await search.fill('0');
  await search.press('Home');
  assert.deepEqual(await rect(), [x - 104, y + 92, w + 104, h - 92]);
  await search.fill('');
  async function resize(width, height) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
  }
  await resize(500, 480);
  const fittedHeight = Math.min(h - 92, 456);
  assert.deepEqual(await rect(), [12, 468 - fittedHeight, 476, fittedHeight]);
  await resize(756, 413);
  assert(await panel.locator('[data-edge=n]').isVisible());
  await resize(320, 568);
  assert.equal((await rect())[2], 308);
  assert(!(await panel.locator('[data-edge=n]').isVisible()));
  await resize(desktop.width, desktop.height);
  assert.deepEqual(await rect(), [x - 104, y + 92, w + 104, h - 92]);
  await title.dblclick();
  await assertDefault();
  await drag(title, -x, -30);
  assert.equal((await rect())[0], 12);
  await drag(title, x, 0);
  assert.equal((await rect())[0], x);
  await drag(title, -x, 0);
  assert.equal((await rect())[0], 12);
  await action('Close accessibility results').click();
  await page.evaluate(() => document.querySelector('dialog').showModal());
  await scan();
  await until(async () => (await rect())[0] === 12, 'restore left dock in native modal');
  await drag(title, 130, -20);
  assert.equal((await rect())[0], 142);
  await drag(title, 100, 0, true);
  assert.equal((await rect())[0], 142);
  assert(await panel.isVisible());
  assert(await page.locator('dialog:modal').isVisible());
  await title.press('0');
  await page.reload();
  await scan();
  await assertDefault();
  console.log(
    'Chrome panel layout passed for drag, cancellation, resize, keyboard, docking, reload, reflow, reset and native dialogs.'
  );
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
