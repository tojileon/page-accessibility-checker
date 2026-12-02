// Auth workflows: page-a11y login (--save-auth and --profile-dir), --storage-state
// (cookies + localStorage), persistent --profile-dir, and batch auth reuse.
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
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'checker-auth-'));
  const server = http.createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html');
    if (request.url === '/login') {
      response.setHeader('Set-Cookie', 'session=ok-cookie; Path=/; HttpOnly');
      return response.end(`<!doctype html><html lang="en"><title>Login</title><main id="root"></main>
        <script>
          localStorage.setItem('authToken', 'ok-token');
          const done = document.createElement('p');
          done.id = 'signedIn';
          done.textContent = 'Signed in';
          document.getElementById('root').append(done);
        </script></html>`);
    }
    if (request.url === '/protected') {
      const hasCookie = String(request.headers.cookie || '').includes('session=ok-cookie');
      if (!hasCookie) {
        response.statusCode = 401;
        return response.end(
          '<!doctype html><html lang="en"><title>Please sign in</title><main><p>Unauthorized</p></main></html>'
        );
      }
      return response.end(`<!doctype html><html lang="en"><title>Dashboard</title><main id="root"></main>
        <script>
          if (localStorage.getItem('authToken') === 'ok-token') {
            const btn = document.createElement('button');
            btn.id = 'memberAction';
            document.getElementById('root').append(btn);
          } else {
            document.getElementById('root').textContent = 'Missing token';
          }
        </script></html>`);
    }
    response.statusCode = 404;
    response.end('<!doctype html><html lang="en"><title>404</title></html>');
  });

  try {
    await new Promise((resolve, reject) =>
      server.once('error', reject).listen(0, '127.0.0.1', resolve)
    );
    const base = 'http://127.0.0.1:' + server.address().port;

    // 1. Validation checks (exit code 1).
    await assert.rejects(
      execute(process.execPath, [cli, 'login', base + '/login'], { cwd }),
      error => error.code === 1 && /--save-auth/.test(error.stderr)
    );
    await assert.rejects(
      execute(
        process.execPath,
        [cli, 'scan', base + '/protected', '--storage-state', 'nope.json'],
        {
          cwd
        }
      ),
      error => error.code === 1 && /Cannot read storage state/.test(error.stderr)
    );
    await assert.rejects(
      execute(
        process.execPath,
        [cli, 'scan', base + '/protected', '--profile-dir', path.parse(cwd).root],
        { cwd }
      ),
      error => error.code === 1 && /dedicated subdirectory/.test(error.stderr)
    );

    // 2. Unauthenticated scan sees the 401 login screen.
    const unauth = JSON.parse(
      (
        await execute(
          process.execPath,
          [cli, 'scan', base + '/protected', '--checks', 'button', '--format', 'json'],
          { cwd }
        )
      ).stdout
    );
    assert.equal(unauth.title, 'Please sign in');
    assert.equal(unauth.summary.fail, 0);

    // 3. page-a11y login --save-auth captures HttpOnly cookies + localStorage.
    const authPath = path.join(cwd, 'auth.json');
    await execute(
      process.execPath,
      [
        cli,
        'login',
        base + '/login',
        '--save-auth',
        authPath,
        '--wait-for',
        '#signedIn',
        '--headless'
      ],
      { cwd }
    );
    const savedAuth = JSON.parse(fs.readFileSync(authPath, 'utf8'));
    assert.ok(savedAuth.cookies.some(c => c.name === 'session' && c.value === 'ok-cookie'));
    assert.ok(
      savedAuth.origins.some(
        o =>
          o.origin === base &&
          o.localStorage.some(entry => entry.name === 'authToken' && entry.value === 'ok-token')
      )
    );
    if (process.platform !== 'win32') {
      const mode = fs.statSync(authPath).mode & 0o777;
      assert.equal(mode, 0o600, 'auth file uses owner-only permissions');
    }

    // 4. scan --storage-state restores both cookie and localStorage before page JS runs.
    const authedScan = JSON.parse(
      (
        await execute(
          process.execPath,
          [
            cli,
            'scan',
            base + '/protected',
            '--storage-state',
            authPath,
            '--checks',
            'button',
            '--format',
            'json'
          ],
          { cwd }
        )
      ).stdout
    );
    assert.equal(authedScan.title, 'Dashboard');
    assert.equal(authedScan.summary.fail, 1);
    assert.equal(authedScan.findings[0].locations[0].selector, '#memberAction');

    // 5. page-a11y login --profile-dir persists session across separate CLI scans and enforces 0700.
    const profileDir = path.join(cwd, 'test-profile');
    fs.mkdirSync(profileDir, { mode: 0o755 });
    await execute(
      process.execPath,
      [
        cli,
        'login',
        base + '/login',
        '--profile-dir',
        profileDir,
        '--wait-for',
        '#signedIn',
        '--headless'
      ],
      { cwd }
    );
    assert.ok(fs.existsSync(profileDir), 'persistent profile directory kept on disk');
    if (process.platform !== 'win32') {
      const dirMode = fs.statSync(profileDir).mode & 0o777;
      assert.equal(dirMode, 0o700, 'pre-existing profile directory tightened to 0700');
    }

    const profileScan = JSON.parse(
      (
        await execute(
          process.execPath,
          [
            cli,
            'scan',
            base + '/protected',
            '--profile-dir',
            profileDir,
            '--checks',
            'button',
            '--format',
            'json'
          ],
          { cwd }
        )
      ).stdout
    );
    assert.equal(profileScan.title, 'Dashboard');
    assert.equal(profileScan.summary.fail, 1);
    assert.equal(profileScan.findings[0].locations[0].selector, '#memberAction');

    // 6. batch config with storageState reuses saved auth session.
    const batchPath = path.join(cwd, 'auth-batch.json');
    fs.writeFileSync(
      batchPath,
      JSON.stringify({
        storageState: 'auth.json',
        targets: [{ url: base + '/protected', state: 'Protected', checks: ['button'] }]
      })
    );
    const batchOut = JSON.parse(
      (await execute(process.execPath, [cli, 'batch', batchPath, '--format', 'json'], { cwd }))
        .stdout
    );
    assert.equal(batchOut.summary.fail, 1);
    assert.equal(batchOut.results[0].report.title, 'Dashboard');

    console.log(
      'Auth workflows passed: page-a11y login (--save-auth, --profile-dir), --storage-state (HttpOnly cookie + localStorage), persistent profile reuse and batch auth.'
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
