// Run the CLI from another project and verify the state it actually inspected.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execute = promisify(execFile);

async function run() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'checker-project-'));
  const cli = path.resolve(__dirname, '../skills/page-accessibility-checker/page-a11y.cjs');
  const server = http.createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html');
    if (request.url === '/text')
      return response.end(`<!doctype html><html lang="en"><title>Text</title><main>
      <p id="hidden" style="color:#fff;background:#fff" aria-hidden="true">Hidden words</p>
      <p id="symbols" style="color:#000;background:#666">----=====++++***%%%</p>
      <button id="close" style="color:#666;background:#000;border:0" aria-label="Close">X</button>
      <button id="key" style="color:#666;background:#000;border:0" aria-label="X">X</button>
      <p id="shadow" style="color:#aaa;background:#fff"></p>
      <p id="low" style="color:#999;background:#fff">Low contrast words</p>
      <script>document.getElementById('shadow').attachShadow({mode:'open'}).textContent='Shadow words'</script>
      </main></html>`);
    if (request.url === '/text-fixed')
      return response.end(`<!doctype html><html lang="en"><title>Text</title><main>
      <p id="hidden" style="color:#fff;background:#fff" aria-hidden="true">Hidden words</p>
      <p id="symbols" style="color:#000;background:#666">----=====++++***%%%</p>
      <button id="close" style="color:#fff;background:#000;border:0" aria-label="Close">X</button>
      <button id="key" style="color:#fff;background:#000;border:0" aria-label="X">X</button>
      <p id="shadow" style="color:#555;background:#fff"></p>
      <p id="low" style="color:#767676;background:#fff">Low contrast words</p>
      <script>document.getElementById('shadow').attachShadow({mode:'open'}).textContent='Shadow words'</script>
      </main></html>`);
    response.end(`<!doctype html><html lang="en"><title>Billing</title>
      <button onclick="document.querySelector('dialog').showModal()">Edit billing</button>
      <dialog aria-label="Billing settings"><button id="unnamed"></button></dialog></html>`);
  });
  try {
    const listed = await execute(process.execPath, [cli, 'checks'], { cwd });
    assert.match(listed.stdout, /^button\tButton names\t/m);
    assert.doesNotMatch(listed.stdout, /^theme\t/m);
    assert.match(listed.stderr, /Compare Night sky/);
    await assert.rejects(
      execute(process.execPath, [cli, 'practice', '--checks', 'button,theme'], { cwd }),
      error => error.code === 1 && error.stderr.includes('Compare Night sky')
    );
    await new Promise((resolve, reject) =>
      server.once('error', reject).listen(0, '127.0.0.1', resolve)
    );
    const url = 'http://127.0.0.1:' + server.address().port + '/billing';
    fs.writeFileSync(
      path.join(cwd, 'open.cjs'),
      `module.exports = async page => {
      await page.getByRole('button', {name:'Edit billing'}).click();
      await page.getByRole('dialog', {name:'Billing settings'}).waitFor();
    };`
    );
    const args = [
      cli,
      'scan',
      url,
      '--state',
      'Billing dialog open',
      '--checks',
      'button',
      '--prepare',
      'open.cjs',
      '--report',
      'billing.txt'
    ];
    await execute(process.execPath, args, { cwd });
    const output = path.join(cwd, 'billing.txt');
    const report = fs.readFileSync(output, 'utf8');
    assert.ok(report.startsWith('Billing\n' + url + '\nBilling dialog open\n'));
    assert.match(report, /button-name[\s\S]*#unnamed/);
    assert.match(report, /Most recent run: Button names\n/);
    assert.match(report, /Not tested: Text contrast/);
    assert.match(report, /MANUAL CHECKS\nNot tested/);
    await assert.rejects(
      execute(
        process.execPath,
        [cli, 'scan', url, '--checks', 'unknown', '--report', 'billing.txt'],
        { cwd }
      ),
      error => error.code === 1 && error.stderr.includes('Unknown check')
    );
    assert.equal(fs.readFileSync(output, 'utf8'), report);
    // CI use: structured results and a distinct exit code for failures.
    await assert.rejects(
      execute(process.execPath, [...args.slice(0, -2), '--format', 'json', '--fail-on', 'fail'], {
        cwd
      }),
      error => {
        assert.equal(error.code, 2);
        assert.match(error.stderr, /1 confirmed failures and 0 findings needing review/);
        const results = JSON.parse(error.stdout);
        assert.equal(results.schema, 'page-accessibility-checker/results@1');
        assert.equal(results.pageState, 'Billing dialog open');
        assert.equal(results.summary.fail, 1);
        const unnamed = results.findings.find(f => f.rule === 'button-name');
        assert.equal(unnamed.status, 'fail');
        assert.equal(unnamed.check, 'button');
        assert.match(unnamed.id, /^button-[0-9a-f]{12}$/);
        assert.equal(unnamed.fixConfidence, 'direct');
        assert.deepEqual(
          unnamed.locations.map(l => l.selector),
          ['#unnamed']
        );
        assert.match(unnamed.locations[0].id, /^loc-[0-9a-f]{12}$/);
        assert.equal(unnamed.locations[0].tag, 'button');
        assert.equal(unnamed.locations[0].html, '<button id="unnamed">');
        assert.deepEqual(
          results.checks.map(c => [c.id, c.run]),
          [['button', 'complete']]
        );
        assert.ok(results.coverage.automatic.includes('4.1.2'));
        assert.ok(results.coverage.noEvidence.includes('1.4.3'));
        assert.match(results.coverage.note, /not a conformance statement/);
        return true;
      }
    );
    // Text contrast cases found by the W3C ACT Rules test cases.
    const text = JSON.parse(
      (
        await execute(
          process.execPath,
          [cli, 'scan', url.replace('/billing', '/text'), '--checks', 'text', '--format', 'json'],
          { cwd }
        )
      ).stdout
    );
    const verdict = id =>
      text.findings
        .filter(f => f.locations.some(l => l.selector?.endsWith('#' + id)))
        .map(f => f.status)
        .join();
    assert.equal(verdict('low'), 'fail');
    assert.equal(verdict('shadow'), 'fail');
    for (const id of ['hidden', 'symbols']) assert.equal(verdict(id), 'review', id);
    // The Close glyph belongs to graphic contrast. The literal key is text.
    assert.equal(verdict('close'), '');
    assert.equal(verdict('key'), 'fail');
    const lowContrast = text.findings.find(f => f.locations.some(l => l.selector === '#low'));
    assert.equal(lowContrast.contrast.level, 'AA');
    assert.equal(lowContrast.contrast.required, 4.5);
    assert.equal(lowContrast.contrast.foreground, '#999999');
    assert.equal(lowContrast.contrast.background, '#ffffff');
    assert.equal(lowContrast.contrast.suggestedForeground.color, '#767676');
    assert.match(
      text.findings.find(f => f.locations.some(l => l.selector?.endsWith('#hidden'))).evidence,
      /no one can perceive it/
    );
    // Compact filtered summary and live before/after diff on fixed contrast.
    fs.writeFileSync(path.join(cwd, 'text-before.json'), JSON.stringify(text, null, 2));
    const fixedSummary = await execute(
      process.execPath,
      [
        cli,
        'scan',
        url.replace('/billing', '/text-fixed'),
        '--checks',
        'text',
        '--format',
        'json',
        '--report',
        'text-after.json'
      ],
      { cwd }
    );
    assert.match(fixedSummary.stdout, /Saved .*text-after\.json/);
    const liveDiff = JSON.parse(
      (
        await execute(
          process.execPath,
          [
            cli,
            'diff',
            'text-before.json',
            'text-after.json',
            '--format',
            'json',
            '--fail-on',
            'fail'
          ],
          { cwd }
        )
      ).stdout
    );
    assert.equal(liveDiff.summary.fixedFail, 0, 'A different URL is not proof of a fix');
    assert.equal(liveDiff.unverified.filter(f => f.status === 'fail').length, 3);
    assert.equal(liveDiff.summary.newFail, 0);
    assert.equal(liveDiff.summary.remainingFail, 0);
    const scanSummary = await execute(
      process.execPath,
      [
        cli,
        'scan',
        url,
        '--state',
        'Billing dialog open',
        '--checks',
        'button',
        '--prepare',
        'open.cjs',
        '--format',
        'summary',
        '--status',
        'fail'
      ],
      { cwd }
    );
    assert.match(scanSummary.stdout, /FAIL \(1\)/);
    assert.match(scanSummary.stdout, /#unnamed.*<button id="unnamed">/);
    // A passing scan exits 0 with --fail-on, and the report file is written.
    const passing = await execute(
      process.execPath,
      [
        cli,
        'scan',
        url,
        '--checks',
        'title',
        '--fail-on',
        'review',
        '--report',
        'title.json',
        '--format',
        'json'
      ],
      { cwd }
    );
    assert.match(passing.stdout, /Saved .*title\.json/);
    const titleResults = JSON.parse(fs.readFileSync(path.join(cwd, 'title.json'), 'utf8'));
    assert.deepEqual(titleResults.summary, { fail: 0, review: 0, untested: 0 });
    for (const bad of [
      ['--format', 'xml'],
      ['--fail-on', 'warning']
    ])
      await assert.rejects(
        execute(process.execPath, [cli, 'scan', url, ...bad], { cwd }),
        error => error.code === 1 && /Use --/.test(error.stderr)
      );
    const example = path.join(path.dirname(cli), 'examples/measure-pair.cjs');
    const measurement = await execute(
      process.execPath,
      [cli, 'interact', url, '--workflow', example],
      { cwd }
    );
    assert.match(measurement.stdout, /#999999 on #FFFFFF \| 2\.849:1 \| Fail/);
    console.log(
      'Prepared dialog, selected checks, external project, report preservation, JSON results, failure exit codes and toolbar measurement passed.'
    );
  } finally {
    server.close();
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
