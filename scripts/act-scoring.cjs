// These ACT cases run the broader field, widget or tree check in the extension. Only
// findings that test the ACT requirement contribute to that case's score.
const requirementRules = {
  // The AAA-only rule covers delays over 20 hours. Level A allows that exception.
  bc659a: ['meta-refresh'],
  bisz58: ['meta-refresh', 'meta-refresh-no-exceptions'],
  // A named field may still have a visible caption whose association needs review.
  e086e5: ['label', 'select-name', 'aria-input-field-name', 'aria-toggle-field-name'],
  '674b10': ['aria-roles'],
  '5f99a7': ['aria-valid-attr'],
  kb1m8s: ['aria-prohibited-attr'],
  ff89c9: ['aria-required-parent', 'aria-required-children', 'listitem', 'tree-group-owner'],
  bc4a75: ['aria-required-children', 'list'],
  '6a7281': ['aria-valid-attr-value'],
  '5c01ea': ['aria-allowed-attr', 'aria-conditional-attr'],
  '4e8ab6': ['aria-required-attr'],
  '6cfa84': ['aria-hidden-focus'],
  '307n5z': ['nested-interactive'],
  '2t702h': ['summary-name']
};

function semanticVerdict(ruleId, findings) {
  const relevant = requirementRules[ruleId];
  return verdictOf(
    relevant
      ? findings.filter(f => relevant.includes(f.rule) || (!f.rule && f.status === 'untested'))
      : findings
  );
}

const verdictOf = findings =>
  findings.some(f => f.status === 'fail')
    ? 'fail'
    : findings.some(f => f.status === 'review' || f.status === 'untested')
      ? 'review'
      : 'pass';

function spacingVerdict(sample) {
  return sample.needsReview ? 'review' : 'pass';
}

// ACT reuses fixture IDs across rules. Qualify shared IDs before selecting a
// subset so a focused run uses exactly the same baseline keys as the full run.
function identifyCases(cases) {
  const seen = new Set();
  const shared = new Set();
  for (const { testcaseId } of cases) {
    if (seen.has(testcaseId)) shared.add(testcaseId);
    seen.add(testcaseId);
  }
  return cases.map(t => ({
    ...t,
    caseKey: shared.has(t.testcaseId) ? t.ruleId + '/' + t.testcaseId : t.testcaseId
  }));
}

module.exports = { identifyCases, semanticVerdict, spacingVerdict, verdictOf };
