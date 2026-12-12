// Report diffing, partial-rerun scope handling, compact summaries and status filters.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execute = promisify(execFile);
const {
  diffReports,
  formatFilteredText
} = require('../skills/page-accessibility-checker/report-tools.cjs');

const cli = path.resolve(__dirname, '../skills/page-accessibility-checker/page-a11y.cjs');

function makeReport({ url = 'http://localhost:3000/', pageState = 'Home', checks, findings }) {
  const count = status => findings.filter(f => f.status === status).length;
  return {
    schema: 'page-accessibility-checker/results@1',
    title: 'Demo',
    url,
    pageState,
    summary: { fail: count('fail'), review: count('review'), untested: count('untested') },
    findings,
    checks: checks.map(id => ({
      id,
      label: id,
      criterion: '1.4.3 AA',
      time: '2026-12-02T00:00:00Z',
      run: 'complete',
      passed: 1
    })),
    notTested: [],
    manual: [],
    coverage: { automatic: [], partial: [], manual: [], noEvidence: [], note: 'test' }
  };
}

async function run() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'checker-diff-'));
  try {
    // Two icons share a review task. Updating one must leave the other unchanged.
    const icons = evidence =>
      makeReport({
        checks: ['graphic'],
        findings: [
          {
            check: 'graphic',
            status: 'review',
            title: 'Check icons',
            criterion: '1.4.11 AA',
            evidence: 'Check each icon',
            locations: [
              { id: 'loc-first', label: 'Save', evidence: '1.2–4.0:1' },
              { id: 'loc-second', label: 'Open', evidence }
            ]
          }
        ]
      });
    const previous = icons('1.1–3.6:1');
    const current = icons('1.1–4.5:1');
    const compared = diffReports(previous, current);
    assert.deepEqual(
      compared.changed.map(c => c.locationId),
      ['loc-second']
    );
    assert.equal(compared.changed[0].beforeEvidence, '1.1–3.6:1');
    assert.equal(compared.changed[0].afterEvidence, '1.1–4.5:1');
    assert.match(formatFilteredText(current), /1.2–4.0:1[\s\S]*1.1–4.5:1/);
    const before = makeReport({
      checks: ['text', 'button'],
      findings: [
        {
          id: 'text-111111111111',
          status: 'fail',
          check: 'text',
          checkLabel: 'Text contrast',
          criterion: '1.4.3 AA',
          title: 'Muted note — text contrast is too low',
          evidence: 'Text · Current: 2.84:1 (#999999 on #ffffff) · Expected: 4.5:1',
          contrast: {
            level: 'AA',
            ratio: 2.84,
            required: 4.5,
            foreground: '#999999',
            background: '#ffffff',
            suggestedForeground: { color: '#767676', ratio: 4.54, swapsLightness: false }
          },
          fix: 'Change the text color.',
          fixConfidence: 'direct',
          verify: 'Remeasure.',
          references: [],
          locations: [
            { id: 'loc-a1', label: 'Note 1', selector: '#n1', tag: 'p', html: '<p id="n1">' },
            { id: 'loc-a2', label: 'Note 2', selector: '#n2', tag: 'p', html: '<p id="n2">' }
          ]
        },
        {
          id: 'text-222222222222',
          status: 'fail',
          check: 'text',
          checkLabel: 'Text contrast',
          criterion: '1.4.3 AA',
          title: 'Subtitle — text contrast is too low',
          evidence: 'Text · Current: 2.50:1 (#aaaaaa on #ffffff) · Expected: 4.5:1',
          fix: 'Change the text color.',
          fixConfidence: 'direct',
          locations: [
            { id: 'loc-sub', label: 'Subtitle', selector: '#sub', tag: 'p', html: '<p id="sub">' }
          ]
        },
        {
          id: 'text-333333333333',
          status: 'review',
          check: 'text',
          checkLabel: 'Text contrast',
          criterion: '1.4.3 AA',
          title: 'Badge — verify text contrast',
          evidence: 'Text over gradient',
          locations: [
            {
              id: 'loc-badge',
              label: 'Badge',
              selector: '#badge',
              tag: 'span',
              html: '<span id="badge">'
            }
          ]
        },
        {
          id: 'button-444444444444',
          status: 'fail',
          check: 'button',
          checkLabel: 'Button names',
          criterion: '4.1.2 A',
          rule: 'button-name',
          title: 'Buttons must have discernible text',
          fix: 'Give the button text.',
          fixConfidence: 'direct',
          locations: [
            {
              id: 'loc-btn',
              label: 'Close',
              selector: '#closeBtn',
              tag: 'button',
              html: '<button id="closeBtn">'
            }
          ]
        }
      ]
    });

    // Partial rerun: only 'text' and newly added 'image' ran ('button' was NOT rerun).
    // loc-a1 fixed, loc-a2 unchanged, loc-sub updated ratio (still fail),
    // loc-badge worsened review -> fail, loc-new added fail.
    const afterRegressed = makeReport({
      checks: ['text', 'image'],
      findings: [
        {
          id: 'text-111111111111',
          status: 'fail',
          check: 'text',
          checkLabel: 'Text contrast',
          criterion: '1.4.3 AA',
          title: 'Muted note — text contrast is too low',
          evidence: 'Text · Current: 2.84:1 (#999999 on #ffffff) · Expected: 4.5:1',
          locations: [
            { id: 'loc-a2', label: 'Note 2', selector: '#n2', tag: 'p', html: '<p id="n2">' }
          ]
        },
        {
          id: 'text-222222222223',
          status: 'fail',
          check: 'text',
          checkLabel: 'Text contrast',
          criterion: '1.4.3 AA',
          title: 'Subtitle — text contrast is too low',
          evidence: 'Text · Current: 3.90:1 (#808080 on #ffffff) · Expected: 4.5:1',
          locations: [
            { id: 'loc-sub', label: 'Subtitle', selector: '#sub', tag: 'p', html: '<p id="sub">' }
          ]
        },
        {
          id: 'text-333333333334',
          status: 'fail',
          check: 'text',
          checkLabel: 'Text contrast',
          criterion: '1.4.3 AA',
          title: 'Badge — text contrast is too low',
          evidence: 'Text · Current: 2.10:1 (#bbbbbb on #ffffff) · Expected: 4.5:1',
          locations: [
            {
              id: 'loc-badge',
              label: 'Badge',
              selector: '#badge',
              tag: 'span',
              html: '<span id="badge">'
            }
          ]
        },
        {
          id: 'text-555555555555',
          status: 'fail',
          check: 'text',
          checkLabel: 'Text contrast',
          criterion: '1.4.3 AA',
          title: 'Footer — text contrast is too low',
          evidence: 'Text · Current: 2.00:1 (#cccccc on #ffffff) · Expected: 4.5:1',
          locations: [
            {
              id: 'loc-new',
              label: 'Footer',
              selector: '#footer',
              tag: 'footer',
              html: '<footer id="footer">'
            }
          ]
        },
        {
          id: 'image-666666666666',
          status: 'fail',
          check: 'image',
          checkLabel: 'Image alternatives',
          criterion: '1.1.1 A',
          rule: 'image-alt',
          title: 'Images must have alternate text',
          locations: [
            { id: 'loc-img', label: 'Hero', selector: '#hero', tag: 'img', html: '<img id="hero">' }
          ]
        }
      ]
    });

    // Clean fix run: only 'text' ran, all text failures fixed, one review remains.
    const afterFixed = makeReport({
      pageState: 'Home fixed',
      checks: ['text'],
      findings: [
        {
          id: 'text-333333333333',
          status: 'review',
          check: 'text',
          checkLabel: 'Text contrast',
          criterion: '1.4.3 AA',
          title: 'Badge — verify text contrast',
          evidence: 'Text over gradient',
          locations: [
            {
              id: 'loc-badge',
              label: 'Badge',
              selector: '#badge',
              tag: 'span',
              html: '<span id="badge">'
            }
          ]
        }
      ]
    });

    const beforePath = path.join(cwd, 'before.json');
    const regressedPath = path.join(cwd, 'after-regressed.json');
    const fixedPath = path.join(cwd, 'after-fixed.json');
    fs.writeFileSync(fixedPath, JSON.stringify(afterFixed, null, 2));

    // Only an explicit passing observation for the same target can verify a repair.
    before.findings[0].locations[0].retestKey = 'note-1';
    afterRegressed.checks[0].verifiedPasses = ['note-1'];
    for (const change of [
      { pageState: 'Other' },
      { filter: { status: 'fail' } },
      { surface: { kind: 'Dialog', title: 'Settings', selector: '#settings' } }
    ]) {
      assert.equal(diffReports(before, { ...afterRegressed, ...change }).summary.fixedFail, 0);
    }
    const withManual = { ...before, manual: [{ label: 'Keyboard', status: 'fail' }] };
    for (const status of ['review', 'untested', 'pass']) {
      const changed = {
        ...before,
        findings: before.findings.map(f => ({
          ...f,
          status: status === 'pass' ? 'review' : status
        })),
        manual: [{ label: 'Keyboard', status }]
      };
      assert.equal(diffReports(withManual, changed).summary.fixedFail, status === 'pass' ? 1 : 0);
    }
    fs.writeFileSync(beforePath, JSON.stringify(before));
    fs.writeFileSync(regressedPath, JSON.stringify(afterRegressed));
    // 1. Diff with regression exits 2 under --fail-on regression, excludes unrun/newly-run checks.
    await assert.rejects(
      execute(
        process.execPath,
        [cli, 'diff', beforePath, regressedPath, '--format', 'json', '--fail-on', 'regression'],
        { cwd }
      ),
      error => {
        assert.equal(error.code, 2);
        const diff = JSON.parse(error.stdout);
        assert.equal(diff.schema, 'page-accessibility-checker/diff@1');
        assert.deepEqual(diff.scope.comparedChecks, ['text']);
        assert.deepEqual(diff.scope.notRerun, ['button']);
        assert.deepEqual(diff.scope.newlyRun, ['image']);
        assert.deepEqual(
          diff.fixed.map(item => item.locationId),
          ['loc-a1']
        );
        assert.deepEqual(
          diff.new.map(item => item.locationId),
          ['loc-new']
        );
        assert.deepEqual(
          diff.unchanged.map(item => item.locationId),
          ['loc-a2']
        );
        const subChange = diff.changed.find(item => item.locationId === 'loc-sub');
        assert.equal(subChange.direction, 'updated');
        const badgeChange = diff.changed.find(item => item.locationId === 'loc-badge');
        assert.equal(badgeChange.direction, 'worsened');
        assert.equal(badgeChange.beforeStatus, 'review');
        assert.equal(badgeChange.afterStatus, 'fail');
        // newFail includes both newly added fail (loc-new) and review->fail (loc-badge).
        assert.equal(diff.summary.newFail, 2);
        assert.equal(diff.summary.fixedFail, 1);
        assert.equal(diff.summary.remainingFail, 4);
        return true;
      }
    );

    // 2. Clean fix diff exits 0 under --fail-on regression and --fail-on fail, but exits 2 under --fail-on review.
    const cleanDiff = await execute(
      process.execPath,
      [cli, 'diff', beforePath, fixedPath, '--format', 'summary', '--fail-on', 'fail'],
      { cwd }
    );
    assert.match(cleanDiff.stdout, /Warning: Page state changed \(Home -> Home fixed\)/);
    assert.match(cleanDiff.stdout, /Not rerun in after \(excluded from fixed\): button/);
    assert.match(cleanDiff.stdout, /Fixed 0 fail, 0 review \| New 0 fail, 0 review/);
    assert.doesNotMatch(cleanDiff.stdout, /UNCHANGED/, 'compact summary omits UNCHANGED');

    await assert.rejects(
      execute(process.execPath, [cli, 'diff', beforePath, fixedPath, '--fail-on', 'review'], {
        cwd
      }),
      error => error.code === 2
    );

    // 3. page-a11y summary FILE.json filters by --status and --checks without a browser.
    const compact = await execute(
      process.execPath,
      [cli, 'summary', beforePath, '--status', 'fail', '--checks', 'text'],
      { cwd }
    );
    assert.match(compact.stdout, /Filter: status=fail checks=text \(showing 2 findings\)/);
    assert.match(compact.stdout, /\[text-111111111111\].*\[direct\]/);
    assert.match(
      compact.stdout,
      /contrast: 2\.84:1 \(#999999 on #ffffff\) req 4\.5:1 AA -> try fg #767676 \(4\.54:1\)/
    );
    assert.doesNotMatch(compact.stdout, /REVIEW/);
    assert.doesNotMatch(compact.stdout, /button-444444444444/);

    const filteredJson = JSON.parse(
      (
        await execute(
          process.execPath,
          [cli, 'summary', beforePath, '--status', 'review', '--format', 'json'],
          { cwd }
        )
      ).stdout
    );
    assert.deepEqual(filteredJson.filter, { status: ['review'] });
    assert.equal(filteredJson.findings.length, 1);
    assert.equal(filteredJson.summary.fail, 3, 'unfiltered summary counts preserved');

    // --fail-on fail still triggers even when displaying only --status review.
    await assert.rejects(
      execute(
        process.execPath,
        [cli, 'summary', beforePath, '--status', 'review', '--fail-on', 'fail'],
        { cwd }
      ),
      error => error.code === 2
    );

    // 4. Manual verdict diffing reflects fixed and regressed manual failures.
    const manualBefore = makeReport({ checks: ['title'], findings: [] });
    manualBefore.manual = [
      { label: 'Keyboard trap', criterion: '2.1.2 A', status: 'fail', note: 'Stuck in modal' },
      { label: 'Reflow', criterion: '1.4.10 AA', status: 'pass' }
    ];
    const manualAfter = makeReport({ checks: ['title'], findings: [] });
    manualAfter.manual = [
      { label: 'Keyboard trap', criterion: '2.1.2 A', status: 'pass' },
      {
        label: 'Reflow',
        criterion: '1.4.10 AA',
        status: 'fail',
        note: 'Horizontal scroll at 320px'
      }
    ];
    const mbPath = path.join(cwd, 'manual-before.json');
    const maPath = path.join(cwd, 'manual-after.json');
    fs.writeFileSync(mbPath, JSON.stringify(manualBefore));
    fs.writeFileSync(maPath, JSON.stringify(manualAfter));
    await assert.rejects(
      execute(
        process.execPath,
        [cli, 'diff', mbPath, maPath, '--format', 'json', '--fail-on', 'regression'],
        { cwd }
      ),
      error => {
        assert.equal(error.code, 2);
        const diff = JSON.parse(error.stdout);
        assert.equal(diff.summary.fixedFail, 1);
        assert.equal(diff.summary.newFail, 1);
        assert.equal(diff.summary.remainingFail, 1);
        assert.equal(diff.manualChanged.length, 2);
        return true;
      }
    );

    // 5. Error validation (exit code 1).
    const badFile = path.join(cwd, 'bad.json');
    fs.writeFileSync(badFile, '{"schema":"other@1"}');
    await assert.rejects(
      execute(process.execPath, [cli, 'diff', badFile, beforePath], { cwd }),
      error => error.code === 1 && /Invalid baseline report/.test(error.stderr)
    );
    await assert.rejects(
      execute(process.execPath, [cli, 'summary', beforePath, '--status', 'bogus'], { cwd }),
      error => error.code === 1 && /Use --status/.test(error.stderr)
    );

    console.log(
      'Report diff, partial-rerun scoping, regression exit codes, compact summaries and status/check filtering passed.'
    );
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
