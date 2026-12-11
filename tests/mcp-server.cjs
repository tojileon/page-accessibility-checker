// End-to-end stdio MCP server test: handshake, tool discovery, live scan_page,
// batch_scan, summarize_report, diff_reports, error handling and clean shutdown.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { spawn } = require('node:child_process');

const cli = path.resolve(__dirname, '../skills/page-accessibility-checker/page-a11y.cjs');

function createClient(child) {
  const pending = new Map();
  let nextId = 1;
  const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  rl.on('line', line => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message;
    try {
      message = JSON.parse(trimmed);
    } catch (error) {
      for (const { reject } of pending.values()) {
        reject(new Error(`Non-JSON line on MCP stdout: ${trimmed} (${error.message})`));
      }
      pending.clear();
      return;
    }
    const waiter = pending.get(message.id);
    if (waiter) {
      pending.delete(message.id);
      waiter.resolve(message);
    }
  });
  return {
    notify(method, params) {
      child.stdin.write(
        JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }) + '\n'
      );
    },
    request(method, params) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        child.stdin.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id,
            method,
            ...(params !== undefined ? { params } : {})
          }) + '\n'
        );
      });
    },
    close() {
      child.stdin.end();
      rl.close();
    }
  };
}

async function run() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'checker-mcp-'));
  const server = http.createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html');
    if (request.url === '/broken') {
      return response.end(
        '<!doctype html><html lang="en"><title>Broken</title><main><button id="unnamed"></button></main></html>'
      );
    }
    if (request.url === '/fixed') {
      return response.end(
        '<!doctype html><html lang="en"><title>Fixed</title><main><button id="unnamed">Save</button></main></html>'
      );
    }
    response.statusCode = 404;
    response.end('<!doctype html><html lang="en"><title>404</title></html>');
  });

  const child = spawn(process.execPath, [cli, 'mcp'], { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', chunk => {
    stderr += chunk;
  });
  const client = createClient(child);

  try {
    await new Promise((resolve, reject) =>
      server.once('error', reject).listen(0, '127.0.0.1', resolve)
    );
    const base = 'http://127.0.0.1:' + server.address().port;

    // 1. Handshake & protocol basics.
    const init = await client.request('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' }
    });
    assert.equal(init.result.protocolVersion, '2025-03-26');
    assert.equal(init.result.serverInfo.name, 'page-accessibility-checker');
    assert.equal(init.result.serverInfo.version, require('../extension/manifest.json').version);
    assert.ok(init.result.capabilities.tools);

    client.notify('notifications/initialized');
    const ping = await client.request('ping');
    assert.deepEqual(ping.result, {});

    // 2. tools/list
    const listed = await client.request('tools/list');
    assert.deepEqual(
      listed.result.tools.map(t => t.name),
      [
        'list_checks',
        'scan_page',
        'batch_scan',
        'diff_reports',
        'summarize_report',
        'explain_report'
      ]
    );

    // 3. list_checks
    const checksRes = await client.request('tools/call', { name: 'list_checks', arguments: {} });
    assert.ok(!checksRes.result.isError);
    const checksData = JSON.parse(checksRes.result.content[0].text);
    assert.ok(checksData.checks.some(c => c.id === 'button'));
    assert.ok(!checksData.checks.some(c => c.id === 'theme'));

    // 4. Live scan_page with reportPath saved silently (no stdout pollution).
    const beforePath = path.join(cwd, 'before.json');
    const scanRes = await client.request('tools/call', {
      name: 'scan_page',
      arguments: {
        url: base + '/broken',
        state: 'Initial',
        checks: ['button'],
        reportPath: beforePath
      }
    });
    assert.ok(!scanRes.result.isError, scanRes.result.content[0].text);
    const beforeReport = JSON.parse(scanRes.result.content[0].text);
    assert.equal(beforeReport.schema, 'page-accessibility-checker/results@1');
    assert.equal(beforeReport.summary.fail, 1);
    assert.equal(beforeReport.findings[0].locations[0].selector, '#unnamed');
    assert.ok(fs.existsSync(beforePath), 'before.json written by scan_page');

    // 5. summarize_report & explain_report on saved baseline.
    const sumRes = await client.request('tools/call', {
      name: 'summarize_report',
      arguments: { reportPath: beforePath, status: ['fail'], format: 'summary' }
    });
    assert.ok(!sumRes.result.isError);
    assert.match(sumRes.result.content[0].text, /FAIL \(1\)/);
    assert.match(sumRes.result.content[0].text, /#unnamed/);

    const expRes = await client.request('tools/call', {
      name: 'explain_report',
      arguments: { reportPath: beforePath, format: 'markdown' }
    });
    assert.ok(!expRes.result.isError);
    assert.match(expRes.result.content[0].text, /## Fix First — High-Impact Failures/);
    assert.match(expRes.result.content[0].text, /Screen reader and voice-control users/);

    // 6. Live batch_scan across broken + fixed targets, saving after.json.
    const afterPath = path.join(cwd, 'after.json');
    const batchRes = await client.request('tools/call', {
      name: 'batch_scan',
      arguments: {
        defaults: { checks: ['button'] },
        targets: [
          { url: base + '/broken', state: 'Broken mobile', viewport: '375x812' },
          { url: base + '/fixed', state: 'Fixed', reportPath: afterPath }
        ]
      }
    });
    assert.ok(!batchRes.result.isError, batchRes.result.content[0].text);
    const batch = JSON.parse(batchRes.result.content[0].text);
    assert.equal(batch.schema, 'page-accessibility-checker/batch@1');
    assert.equal(batch.summary.targets, 2);
    assert.equal(batch.summary.failedTargets, 1);
    assert.equal(batch.results[0].viewport, '375x812');
    assert.equal(batch.results[1].report.summary.fail, 0);

    // 7. diff_reports between before.json and after.json.
    const diffRes = await client.request('tools/call', {
      name: 'diff_reports',
      arguments: { beforePath, afterPath, format: 'json' }
    });
    assert.ok(!diffRes.result.isError);
    const diff = JSON.parse(diffRes.result.content[0].text);
    assert.equal(diff.schema, 'page-accessibility-checker/diff@1');
    assert.equal(
      diff.summary.fixedFail,
      0,
      'A different URL and state cannot verify the previous failure'
    );
    assert.equal(diff.unverified.length, 1);
    assert.equal(diff.summary.newFail, 0);
    assert.equal(diff.summary.remainingFail, 0);

    // 8. Security & error handling: prepare blocked by default, unsafe reportPath rejected,
    // bad args return isError: true; unknown tool/method return JSON-RPC errors.
    const blockedPrepare = await client.request('tools/call', {
      name: 'scan_page',
      arguments: { url: base + '/broken', prepare: './anything.cjs' }
    });
    assert.equal(blockedPrepare.result.isError, true);
    assert.match(blockedPrepare.result.content[0].text, /--allow-prepare/);

    const badExtPath = await client.request('tools/call', {
      name: 'scan_page',
      arguments: { url: base + '/broken', reportPath: path.join(cwd, 'evil.cjs') }
    });
    assert.equal(badExtPath.result.isError, true);
    assert.match(badExtPath.result.content[0].text, /\.json, \.txt, or \.md/);

    const outsidePath = await client.request('tools/call', {
      name: 'scan_page',
      arguments: { url: base + '/broken', reportPath: path.join(os.homedir(), 'outside.json') }
    });
    assert.equal(outsidePath.result.isError, true);
    assert.match(outsidePath.result.content[0].text, /current workspace or temp directory/);

    const outsideProfile = await client.request('tools/call', {
      name: 'scan_page',
      arguments: {
        url: base + '/broken',
        profileDir: path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome')
      }
    });
    assert.equal(outsideProfile.result.isError, true);
    assert.match(outsideProfile.result.content[0].text, /current workspace or temp directory/);

    const rootProfile = await client.request('tools/call', {
      name: 'scan_page',
      arguments: { url: base + '/broken', profileDir: cwd }
    });
    assert.equal(rootProfile.result.isError, true);
    assert.match(rootProfile.result.content[0].text, /dedicated subdirectory/);

    const outsideStorage = await client.request('tools/call', {
      name: 'scan_page',
      arguments: {
        url: base + '/broken',
        storageState: path.join(os.homedir(), 'outside-auth.json')
      }
    });
    assert.equal(outsideStorage.result.isError, true);
    assert.match(outsideStorage.result.content[0].text, /current workspace or temp directory/);

    const outsideRead = await client.request('tools/call', {
      name: 'summarize_report',
      arguments: { reportPath: path.join(os.homedir(), 'nonexistent-secret.json') }
    });
    assert.equal(outsideRead.result.isError, true);
    assert.match(outsideRead.result.content[0].text, /current workspace or temp directory/);

    const metadataUrl = await client.request('tools/call', {
      name: 'scan_page',
      arguments: { url: 'http://169.254.169.254/latest/meta-data/' }
    });
    assert.equal(metadataUrl.result.isError, true);
    assert.match(metadataUrl.result.content[0].text, /metadata URLs are blocked/);

    const batchMetadata = await client.request('tools/call', {
      name: 'batch_scan',
      arguments: { targets: [{ url: 'http://metadata.google.internal/computeMetadata/v1/' }] }
    });
    assert.equal(batchMetadata.result.isError, true);
    assert.match(batchMetadata.result.content[0].text, /metadata URLs are blocked/);

    const batchOutsideReport = await client.request('tools/call', {
      name: 'batch_scan',
      arguments: {
        targets: [
          {
            url: base + '/broken',
            reportPath: path.join(os.homedir(), 'outside-batch.json')
          }
        ]
      }
    });
    assert.equal(batchOutsideReport.result.isError, true);
    assert.match(batchOutsideReport.result.content[0].text, /current workspace or temp directory/);

    const badArgs = await client.request('tools/call', {
      name: 'scan_page',
      arguments: { url: 'ftp://example.com' }
    });
    assert.equal(badArgs.result.isError, true);
    assert.match(badArgs.result.content[0].text, /HTTP or HTTPS/);

    const unknownTool = await client.request('tools/call', { name: 'no_such_tool', arguments: {} });
    assert.equal(unknownTool.error.code, -32602);

    const unknownMethod = await client.request('unknown/method');
    assert.equal(unknownMethod.error.code, -32601);

    // Server remains healthy after errors and shuts down cleanly on stdin close.
    const finalPing = await client.request('ping');
    assert.deepEqual(finalPing.result, {});

    client.close();
    const exitCode = await new Promise(resolve => child.once('exit', resolve));
    assert.equal(exitCode, 0, 'MCP server exited cleanly: ' + stderr);

    console.log(
      'MCP stdio server verified: handshake, list_checks, live scan_page, batch_scan, summarize_report, diff_reports, error handling and clean shutdown passed.'
    );
  } finally {
    if (child.exitCode === null) child.kill();
    server.close();
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
