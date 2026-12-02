// Smarter CLI options: --viewport, --standard aaa, --no-reuse, --wait-for, --header and batch scans.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execute = promisify(execFile);

const cli = path.resolve(__dirname, '../skills/page-accessibility-checker/page-a11y.cjs');

async function run() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'checker-batch-'));
  const thirdPartyHeaders = [];
  const thirdParty = http.createServer((request, response) => {
    thirdPartyHeaders.push({ url: request.url, headers: { ...request.headers } });
    response.setHeader('Content-Type', 'text/plain');
    response.end('ok');
  });
  let thirdPartyBase = '';
  const server = http.createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html');
    if (request.url === '/responsive') {
      return response.end(`<!doctype html><html lang="en"><title>Responsive</title>
        <style>
          #mobileMenu { display: none; }
          @media (max-width: 500px) { #mobileMenu { display: inline-block; } }
        </style>
        <main><button id="desktopBtn">Home</button><button id="mobileMenu"></button></main></html>`);
    }
    if (request.url === '/aaa') {
      return response.end(`<!doctype html><html lang="en"><title>AAA</title>
        <style>body{background:#fff;font:16px Arial}</style>
        <main><p id="aaaText" style="color:#666">Passes AA (5.74:1), fails AAA (7:1)</p></main></html>`);
    }
    if (request.url === '/async') {
      return response.end(`<!doctype html><html lang="en"><title>Async</title><main id="root"></main>
        <script>
          setTimeout(() => {
            const btn = document.createElement('button');
            btn.id = 'asyncReady';
            document.getElementById('root').append(btn);
          }, 250);
        </script></html>`);
    }
    if (request.url === '/authed') {
      if (
        request.headers['x-test-auth'] !== 'secret-token' ||
        request.headers.authorization !== 'Bearer super-secret'
      ) {
        response.statusCode = 401;
        return response.end(
          '<!doctype html><html lang="en"><title>Denied</title><main>Denied</main></html>'
        );
      }
      return response.end(
        `<!doctype html><html lang="en"><title>Authed</title><main>Welcome<img src="${thirdPartyBase}/pixel.png" alt=""></main></html>`
      );
    }
    response.statusCode = 404;
    response.end('<!doctype html><html lang="en"><title>Not found</title></html>');
  });

  try {
    await new Promise((resolve, reject) =>
      thirdParty.once('error', reject).listen(0, '127.0.0.1', resolve)
    );
    thirdPartyBase = 'http://127.0.0.1:' + thirdParty.address().port;
    await new Promise((resolve, reject) =>
      server.once('error', reject).listen(0, '127.0.0.1', resolve)
    );
    const base = 'http://127.0.0.1:' + server.address().port;

    // 1. Flag validation (exit code 1).
    for (const bad of [
      ['scan', base + '/responsive', '--viewport', 'abc'],
      ['scan', base + '/responsive', '--viewport', '100x500'],
      ['scan', base + '/aaa', '--standard', 'aaaa'],
      ['scan', base + '/authed', '--header', 'MissingColon']
    ]) {
      await assert.rejects(
        execute(process.execPath, [cli, ...bad], { cwd }),
        error => error.code === 1
      );
    }

    // 2. --wait-for waits for async rendered UI before scanning.
    const asyncJson = JSON.parse(
      (
        await execute(
          process.execPath,
          [
            cli,
            'scan',
            base + '/async',
            '--wait-for',
            '#asyncReady',
            '--checks',
            'button',
            '--format',
            'json'
          ],
          { cwd }
        )
      ).stdout
    );
    assert.equal(asyncJson.summary.fail, 1);
    assert.equal(asyncJson.findings[0].locations[0].selector, '#asyncReady');

    // 3. --header passes custom request headers ONLY to the target origin (never third-party subresources).
    const authedJson = JSON.parse(
      (
        await execute(
          process.execPath,
          [
            cli,
            'scan',
            base + '/authed',
            '--header',
            'X-Test-Auth: secret-token',
            '--header',
            'Authorization: Bearer super-secret',
            '--checks',
            'title',
            '--format',
            'json'
          ],
          { cwd }
        )
      ).stdout
    );
    assert.equal(authedJson.title, 'Authed');
    assert.equal(authedJson.summary.fail, 0);
    assert.ok(thirdPartyHeaders.length >= 1, 'third-party subresource was requested');
    for (const hit of thirdPartyHeaders) {
      assert.equal(
        hit.headers.authorization,
        undefined,
        'Authorization header must not leak to third-party origins'
      );
      assert.equal(
        hit.headers['x-test-auth'],
        undefined,
        'custom auth header must not leak to third-party origins'
      );
    }

    // 4. --standard aaa + --no-reuse with contrast pair (Scan contrast toolbar path).
    const aaaPair = JSON.parse(
      (
        await execute(
          process.execPath,
          [
            cli,
            'scan',
            base + '/aaa',
            '--checks',
            'text,graphic',
            '--standard',
            'aaa',
            '--no-reuse',
            '--format',
            'json'
          ],
          { cwd }
        )
      ).stdout
    );
    assert.equal(aaaPair.summary.fail, 1);
    assert.equal(aaaPair.findings[0].criterion, '1.4.6 AAA');
    assert.equal(aaaPair.findings[0].contrast.level, 'AAA');
    assert.equal(aaaPair.findings[0].contrast.required, 7);

    // 5. Batch scan in one Chrome session across viewports, AA/AAA standards and per-target reports.
    const planPath = path.join(cwd, 'audit-plan.json');
    fs.writeFileSync(
      planPath,
      JSON.stringify(
        {
          defaults: { standard: 'AA', reuse: true },
          targets: [
            {
              url: base + '/responsive',
              state: 'Desktop',
              viewport: '1280x720',
              checks: ['button'],
              report: 'desktop.json'
            },
            {
              url: base + '/responsive',
              state: 'Mobile',
              viewport: '375x812',
              checks: ['button']
            },
            {
              url: base + '/aaa',
              state: 'AAA text',
              standard: 'AAA',
              reuse: false,
              checks: ['text'],
              report: 'aaa.json'
            }
          ]
        },
        null,
        2
      )
    );

    await assert.rejects(
      execute(process.execPath, [cli, 'batch', planPath, '--format', 'json', '--fail-on', 'fail'], {
        cwd
      }),
      error => {
        assert.equal(error.code, 2);
        // Stdout must stay pure JSON even when per-target report files are saved.
        const batch = JSON.parse(error.stdout);
        assert.equal(batch.schema, 'page-accessibility-checker/batch@1');
        assert.equal(batch.summary.targets, 3);
        assert.equal(batch.summary.failedTargets, 2);
        assert.equal(batch.summary.errors, 0);
        assert.equal(batch.summary.fail, 2);
        assert.equal(batch.results[0].report.summary.fail, 0, 'Desktop passes button check');
        assert.equal(batch.results[1].report.summary.fail, 1, 'Mobile catches #mobileMenu');
        assert.equal(batch.results[1].report.findings[0].locations[0].selector, '#mobileMenu');
        assert.equal(batch.results[2].report.summary.fail, 1, 'AAA catches #aaaText');
        assert.equal(batch.results[2].report.findings[0].criterion, '1.4.6 AAA');
        assert.equal(batch.results[2].reuse, false);
        return true;
      }
    );

    const savedDesktop = JSON.parse(fs.readFileSync(path.join(cwd, 'desktop.json'), 'utf8'));
    assert.equal(savedDesktop.schema, 'page-accessibility-checker/results@1');
    assert.equal(savedDesktop.summary.fail, 0);
    const savedAaa = JSON.parse(fs.readFileSync(path.join(cwd, 'aaa.json'), 'utf8'));
    assert.equal(savedAaa.schema, 'page-accessibility-checker/results@1');
    assert.equal(savedAaa.summary.fail, 1);

    console.log(
      'Smarter CLI options (--viewport, --standard aaa, --no-reuse, --wait-for, --header) and single-session batch scanning passed.'
    );
  } finally {
    thirdParty.close();
    server.close();
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
