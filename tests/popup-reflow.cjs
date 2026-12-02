const assert = require('node:assert/strict');
const { toolbar, withBrowser } = require('../scripts/agent-browser.cjs');

async function exercise(browser, extension) {
  const page = browser.contexts()[0].pages()[0];
  const session = await page.context().newCDPSession(page);
  const { windowId } = await session.send('Browser.getWindowForTarget');
  await session.send('Browser.setWindowBounds', { windowId, bounds: { width: 1280, height: 720 } });
  await page.goto('chrome://settings/appearance');
  const baseDpr = await page.evaluate(() => devicePixelRatio);
  await page.evaluate(() => window.chrome.settingsPrivate.setDefaultZoom(4));

  const url = 'http://localhost/popup-reflow';
  await page.route(url, route =>
    route.fulfill({ contentType: 'text/html', body: '<title>Popup reflow</title>' })
  );
  await page.goto(url);
  const cdp = await browser.newBrowserCDPSession();
  const addon = (await cdp.send('Extensions.getExtensions')).extensions.find(
    e => e.path === extension
  );
  const tab = (await cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] })).targetInfos.find(
    t => t.url === url
  );
  const popup = await toolbar(cdp, addon, tab.targetId);
  assert.ok(
    Math.abs((await popup.evaluate('devicePixelRatio')) / baseDpr - 4) < 0.01,
    'Popup zoom is 400%'
  );

  async function fits(view) {
    const [available, content] = await popup.evaluate(
      '[document.documentElement.clientWidth, document.documentElement.scrollWidth]'
    );
    assert.ok(available > 0 && available < 320, view + ' exercises the narrow toolbar');
    assert.equal(content, available, view + ' fits without horizontal scrolling');
  }
  await fits('Quick scan');
  assert.equal(
    await popup.evaluate("document.getElementById('scan').checkVisibility()"),
    false,
    'Scan contrast waits in the collapsed contrast tools'
  );
  await popup.evaluate("document.querySelector('#contrastTools').open = true");
  await fits('Contrast tools with the scan');
  const note = await popup.evaluate(`(() => {
    const scope = document.getElementById('scanScope');
    const range = document.createRange();
    range.selectNodeContents(scope);
    scope.scrollIntoView({block:'end'});
    const lines = [...range.getClientRects()];
    const last = lines.at(-1);
    return {linked:document.getElementById('scan').getAttribute('aria-describedby')===scope.id,
      visible:scope.checkVisibility(),
      fits:lines.every(line=>line.left>=0 && line.right<=innerWidth),
      readableEnd:last?.top>=0 && last.bottom<=innerHeight+1};
  })()`);
  assert.deepEqual(
    note,
    { linked: true, visible: true, fits: true, readableEnd: true },
    'Contrast scope wraps and scrolls into view at 400%'
  );
  await popup.evaluate("document.querySelector('#contrastTools').open = false");
  await popup.click('chooseChecks');
  await fits('Check selection');
  await popup.click('manualTab');
  await popup.wait('!!document.querySelector(".manual-choices input")', 'manual checklist');
  await fits('Manual checklist');
  await popup.evaluate('document.querySelector(".manual-choices input").click()');
  await popup.clickText('Start selected (1)');
  await fits('Manual test form');
  await popup.click('automaticTab');
  await popup.evaluate(
    "document.querySelector('#contrastTools').open = true; document.querySelector('#manual').open = true"
  );
  await fits('Contrast tools');
  await popup.click('capture');
  await popup.wait(
    "!document.getElementById('selection').hidden",
    'captured image and pixel controls'
  );
  await fits('Pixel sampling');
  // The Settings page reflows at the same 400% zoom.
  await page.goto('chrome-extension://' + addon.id + '/settings.html');
  await page.waitForFunction(() => !document.getElementById('standard').disabled);
  const [width, scrollWidth, zoom] = await page.evaluate(() => [
    document.documentElement.clientWidth,
    document.documentElement.scrollWidth,
    devicePixelRatio
  ]);
  assert.ok(Math.abs(zoom / baseDpr - 4) < 0.01, 'Settings page zoom is 400%');
  assert.equal(scrollWidth, width, 'Settings fits without horizontal scrolling at 400%');
}

withBrowser(exercise).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
