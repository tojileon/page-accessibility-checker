const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { identifyCases, semanticVerdict, spacingVerdict } = require('../scripts/act-scoring.cjs');

const cases = identifyCases([
  { ruleId: '6a7281', testcaseId: 'shared' },
  { ruleId: '4e8ab6', testcaseId: 'shared' },
  { ruleId: '6a7281', testcaseId: 'unique' }
]);
const sameFindings = [{ rule: 'aria-valid-attr-value', status: 'fail' }];
const scores = Object.fromEntries(
  cases.map(t => [t.caseKey, semanticVerdict(t.ruleId, sameFindings)])
);
assert.deepEqual(scores, { '6a7281/shared': 'fail', '4e8ab6/shared': 'pass', unique: 'fail' });

// The same page can fail another valid ARIA check. That failure still belongs
// in the page report, but only a finding about the ACT requirement earns credit.
for (const [act, related, unrelated] of [
  ['bc659a', 'meta-refresh', 'meta-refresh-no-exceptions'],
  ['e086e5', 'label', 'field-caption-association'],
  ['5c01ea', 'aria-allowed-attr', 'aria-valid-attr-value'],
  ['6a7281', 'aria-valid-attr-value', 'aria-required-parent'],
  ['6a7281', 'aria-valid-attr-value', 'aria-required-children'],
  ['6cfa84', 'aria-hidden-focus', 'aria-valid-attr-value'],
  ['kb1m8s', 'aria-prohibited-attr', 'aria-required-attr']
]) {
  const findings = [{ rule: unrelated, status: 'fail' }];
  assert.equal(semanticVerdict(act, findings), 'pass');
  assert.equal(semanticVerdict(act, [...findings, { status: 'untested' }]), 'review');
  assert.equal(semanticVerdict(act, [...findings, { rule: related, status: 'review' }]), 'review');
  assert.equal(semanticVerdict(act, [...findings, { rule: related, status: 'fail' }]), 'fail');
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  try {
    const page = await browser.newPage();
    await page.setContent(
      '<style>p {letter-spacing: .1em !important}</style><p>Quarterly revenue</p>'
    );
    await page.addScriptTag({ path: path.resolve('extension/audit-guided.js') });
    const sample = () =>
      page.evaluate(() => globalThis.wcagGuided.sampleSpacing(el => el.localName));
    const blocked = await sample();
    assert.match(blocked.message, /author styles prevented/);
    assert.match(blocked.message, /No new clipping/);
    assert.equal(spacingVerdict(blocked), 'review');
    await page.evaluate(() => {
      globalThis.wcagGuided.restore();
      document.querySelector('style').remove();
    });
    assert.equal(spacingVerdict(await sample()), 'pass');
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
