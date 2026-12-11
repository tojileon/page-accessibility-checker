// Exercise the real toolbar, grouped exports, human decisions and explicit retest evidence.
const assert = require('node:assert/strict');
const { withBrowser, openPageToolbar, scanDocument } = require('../scripts/agent-browser.cjs');
const {
  diffReports,
  formatSummary
} = require('../skills/page-accessibility-checker/report-tools.cjs');
const {
  explainReport,
  formatExplainMarkdown
} = require('../skills/page-accessibility-checker/explain-report.cjs');
const { developer } = require('../extension/audit-tickets.js');
const url = 'http://localhost/checkout';
const markup = `<!doctype html><html lang="en"><title>Checkout</title>
<style>body{background:white;color:black}button{width:80px;height:40px}.weak{color:#999;background:white}#glass{position:fixed;inset:0;background:transparent}</style>
<main><h1>Checkout</h1><button id="empty"></button><button class="weak" id="save">Save</button>
<button class="weak" id="apply">Apply</button><input id="field" value="PRIVATE_ANSWER">
<div id="glass"></div></main></html>`;
withBrowser(async (browser, extension) => {
  const ctx = browser.contexts()[0],
    page = ctx.pages()[0];
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route(url, r => r.fulfill({ contentType: 'text/html', body: markup }));
  await page.goto(url);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost' });
  const session = await browser.newBrowserCDPSession();
  const scan = async ids =>
    scanDocument(() => openPageToolbar(session, extension, page), url, 'Checkout', ids);
  const panel = page.getByRole('complementary', { name: 'Accessibility results' });
  const copy = async (name, within = panel) => {
    await within.getByRole('button', { name, exact: true }).click();
    return page.evaluate(() => navigator.clipboard.readText());
  };
  const first = await scan(['button', 'field', 'text', 'focus']);
  assert.doesNotMatch(first.text, /Aim for a painted foreground/);
  assert.ok(
    first.results.findings.some(f => f.rule === 'focus-partially-obscured' && f.status === 'review')
  );
  assert.ok(!first.results.findings.some(f => f.rule === 'focus-not-obscured'));
  const handoff = await copy('Copy developer report');
  assert.equal(handoff.replace(/\r\n/g, '\n'), developer(first.results));
  assert.match(handoff, /Fix first/);
  assert.match(handoff, /#767676/);
  assert.doesNotMatch(handoff, /PRIVATE_ANSWER|default semantics were not overridden/);
  assert.equal((handoff.match(/color: #999999 → color: #767676/g) || []).length, 1);
  const row = panel.locator('.finding').filter({ hasText: 'Button has no accessible name' });
  await row.locator('summary').click();
  const jira = await copy('Copy as Jira ticket', row);
  assert.match(jira, /Summary: .*Button has no accessible name/);
  assert.match(jira, /Verify:/);
  assert.match(jira, /Describe the action/);
  assert.doesNotMatch(jira, /#field|PRIVATE_ANSWER/);
  assert.equal(await row.locator('.evidence').isVisible(), false);
  await row.getByRole('button', { name: 'Technical evidence' }).click();
  assert.equal(await row.locator('.evidence').isVisible(), true);
  const review = panel.locator('.finding').filter({ hasText: 'Check whether the overlay' }).first();
  await review.locator('summary').click();
  await review.getByLabel(/Observation for this location/).fill('Focus stays visible.');
  await review.getByRole('button', { name: 'Pass', exact: true }).click();
  await panel.getByText(/Tester verdict recorded/).waitFor();
  assert.match(await copy('Copy issue', review), /Focus stays visible/);
  await page.locator('button#empty').evaluate(el => el.setAttribute('aria-label', 'Continue'));
  await row.getByRole('button', { name: 'Retest', exact: true }).click();
  await panel.getByText(/Retest · 1 verified/).waitFor();
  const next = JSON.parse(await copy('Copy JSON'));
  assert.equal(diffReports(first.results, next).summary.fixedFail, 1);
  assert.ok(next.comparison.some(r => r.outcome === 'Not retested'));
  await page.locator('button#empty').evaluate(el => el.removeAttribute('aria-label'));
  const broken = await scan(['button']);
  await page.locator('button#empty').evaluate(el => el.remove());
  const gone = await scan(['button']);
  assert.equal(diffReports(broken.results, gone.results).summary.fixedFail, 0);
  assert.equal(gone.results.comparison.find(r => r.check === 'button').outcome, 'Could not verify');
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.id = 'another';
    document.body.append(b);
    const frame = document.createElement('iframe');
    frame.title = 'Embedded checkout';
    document.body.append(frame);
  });
  const partial = await scan(['button']);
  assert.equal(partial.results.checks.find(c => c.id === 'button').run, 'partial');
  await panel.locator('#statusFilters [data-status=fail]').click();
  await panel.getByLabel('Copy filtered only').check();
  const filtered = JSON.parse(await copy('Copy JSON'));
  assert.equal(filtered.checks[0].run, 'partial');
  assert.deepEqual(filtered.coverage, partial.results.coverage);
  assert.deepEqual(filtered.notTested, partial.results.notTested);
  assert.match(formatSummary(filtered), /status=fail/);
  assert.match(formatExplainMarkdown(explainReport(filtered)), /status=fail/);
  assert.match(await copy('Copy report'), /Coverage incomplete/);
  console.log(
    'Developer tickets, transparent overlays, per-location reviews, retesting and filtered coverage passed.'
  );
}).catch(e => {
  console.error(e);
  process.exitCode = 1;
});
