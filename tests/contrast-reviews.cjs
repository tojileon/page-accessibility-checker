// Exercise the two real toolbar captures. A background image must never be
// assumed to have the same colour as the CSS background behind it.
const assert = require('node:assert/strict');
const { withBrowser, openPageToolbar, scanDocument } = require('../scripts/agent-browser.cjs');
const url = 'http://localhost/image-backdrops';
const white = encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="white"/></svg>'
);
const markup = `<!doctype html><html lang="en"><title>Backgrounds</title>
<style>body { background: black url("data:image/svg+xml,${white}"); color: black; font: bold 18px Arial }
#faint { color:#aaa } #later { margin-top:1400px } #big { font-size:30px }</style>
<p id="strong">Readable against white</p><p id="faint">Insufficient contrast on white</p>
<p id="later">Unseen introduction</p><label id="another">Unseen conclusion</label>
<p id="big">Larger paragraph</p></html>`;

withBrowser(async (browser, extension) => {
  const page = browser.contexts()[0].pages()[0];
  await page.route(url, r => r.fulfill({ contentType: 'text/html', body: markup }));
  await page.goto(url);
  const session = await browser.newBrowserCDPSession();
  for (const reuse of [true, false]) {
    const { results, text } = await scanDocument(
      () => openPageToolbar(session, extension, page),
      url,
      'Images',
      ['text'],
      { reuse, reset: true }
    );
    const find = id => results.findings.find(f => f.locations.some(l => l.selector === id));
    assert.equal(find('#strong'), undefined);
    assert.ok(results.checks[0].passed >= 1);
    assert.equal(find('#faint').status, 'fail');
    assert.equal(find('#faint').contrast.background, '#ffffff');
    assert.match(find('#faint').evidence, /verified rendered backdrop/);
    const review = find('#later');
    assert.equal(review.status, 'review');
    assert.equal(find('#another'), review);
    assert.deepEqual(
      review.locations.map(l => l.selector),
      ['#later', '#another']
    );
    assert.equal(find('#big').status, 'review');
    assert.notEqual(review.id, find('#big').id);
    assert.match(text, /#another/);
    assert.match(review.locations[0].evidence, /^Paragraph/);
    assert.match(review.locations[1].evidence, /^Label/);
    for (const loc of review.locations) assert.ok(text.includes(loc.evidence));
    const panel = page.getByRole('complementary', { name: 'Accessibility results' });
    const row = panel.locator('summary').filter({ hasText: /sample the background.*×2/ });
    await row.click({ timeout: 4000 });
    const select = panel.getByRole('combobox', { name: 'Location', exact: true });
    await select.waitFor({ timeout: 4000 });
    assert.equal(await select.locator('option').count(), 2);
    await select.selectOption({ index: 1 });
    assert.equal(await select.evaluate(e => e.selectedIndex), 1);
    const evidence = panel.locator('details[open] .evidence');
    assert.ok((await evidence.allTextContents()).includes(review.locations[1].evidence));
  }
  console.log(
    'Verified rendered contrast, offscreen uncertainty, thresholds and individual locations with reuse on and off.'
  );
}).catch(e => {
  console.error(e);
  process.exitCode = 1;
});
