// Drive the unpacked extension through its real Chrome toolbar action.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright-core');

async function until(read, name, timeout = 15000) {
  const end = Date.now() + timeout;
  do {
    const value = await read();
    if (value) return value;
    await delay(50);
  } while (Date.now() < end);
  throw new Error('Timed out waiting for ' + name);
}

async function toolbar(session, addon, targetId) {
  const popupURL = 'chrome-extension://' + addon.id + '/checker.html';
  const find = async () =>
    (await session.send('Target.getTargets', { filter: [{}] })).targetInfos.find(
      t => t.url === popupURL
    );
  if (!(await find())) await session.send('Extensions.triggerAction', { id: addon.id, targetId });
  const target = await until(find, 'toolbar popup');
  const { sessionId } = await session.send('Target.attachToTarget', {
    targetId: target.targetId,
    flatten: false
  });
  let counter = 0;
  async function evaluate(expression) {
    const id = ++counter;
    const response = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        stop();
        reject(Error('Popup evaluation timed out'));
      }, 5000);
      function stop() {
        clearTimeout(timer);
        session.off('Target.receivedMessageFromTarget', receive);
      }
      function receive(event) {
        if (event.sessionId !== sessionId) return;
        const result = JSON.parse(event.message);
        if (result.id !== id) return;
        stop();
        if (result.error || result.result?.exceptionDetails)
          reject(Error(JSON.stringify(result.error || result.result.exceptionDetails)));
        else resolve(result.result.result.value);
      }
      session.on('Target.receivedMessageFromTarget', receive);
    });
    await session.send('Target.sendMessageToTarget', {
      sessionId,
      message: JSON.stringify({
        id,
        method: 'Runtime.evaluate',
        params: { expression, returnByValue: true, awaitPromise: true }
      })
    });
    return response;
  }
  await until(
    () =>
      evaluate(`(() => {
    const error = document.querySelector('#auditStatus')?.textContent;
    if (error?.startsWith('Page access unavailable.')) throw new Error(error);
    return document.querySelector('#scanAll')?.disabled === false;
  })()`),
    'toolbar initialization'
  );
  return {
    evaluate,
    click: id => evaluate('document.getElementById(' + JSON.stringify(id) + ').click()'),
    clickText: text =>
      evaluate(
        'Array.from(document.querySelectorAll("button")).find(b => b.textContent === ' +
          JSON.stringify(text) +
          ' && b.checkVisibility()).click()'
      ),
    wait: (expression, name) => until(() => evaluate(expression), name),
    closed: timeout => until(async () => !(await find()), 'popup close', timeout)
  };
}

async function readDocumentReport(popup, target, url, state) {
  return popup.evaluate(`(async () => {
    const [frame] = await chrome.scripting.executeScript({
      target:${JSON.stringify(target)},
      func:(url, name) => globalThis.wcagPanel.currentReport(url, name),
      args:${JSON.stringify([url, state])}
    });
    if (typeof frame?.result !== 'string' || !frame.result) throw new Error('No report for the scanned document and state.');
    return frame.result;
  })()`);
}

// The same results as plain data (see data in extension/audit-report.js).
async function readDocumentResults(popup, target, url, state) {
  return popup.evaluate(`(async () => {
    const [frame] = await chrome.scripting.executeScript({
      target:${JSON.stringify(target)},
      func:(url, name) => globalThis.wcagPanel.currentResults(url, name),
      args:${JSON.stringify([url, state])}
    });
    if (!frame?.result?.schema) throw new Error('No results for the scanned document and state.');
    return frame.result;
  })()`);
}

function resolveProfileDir(profileDir) {
  if (profileDir === undefined || profileDir === null) return null;
  if (typeof profileDir !== 'string' || !profileDir.trim())
    throw new Error('Specify a non-empty directory path for --profile-dir.');
  const resolved = path.resolve(profileDir);
  if (resolved === path.parse(resolved).root || resolved === os.homedir())
    throw new Error('Use a dedicated subdirectory for --profile-dir, not root or home.');
  fs.mkdirSync(resolved, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(resolved, 0o700);
    } catch {}
  }
  return resolved;
}

// Validate a Playwright storageState object (cookies + per-origin localStorage).
function assertStorageState(storageState) {
  if (typeof storageState !== 'object' || Array.isArray(storageState))
    throw new Error('Invalid storage state: expected a Playwright storageState JSON object.');
  if (storageState.cookies !== undefined && !Array.isArray(storageState.cookies))
    throw new Error('Invalid storage state: cookies must be an array.');
  if (storageState.origins !== undefined && !Array.isArray(storageState.origins))
    throw new Error('Invalid storage state: origins must be an array.');
}

// Apply only the cookies from a Playwright storageState object to a browser context.
async function applyStorageCookies(context, storageState) {
  if (!storageState) return;
  assertStorageState(storageState);
  if (storageState.cookies?.length) await context.addCookies(storageState.cookies);
}

// Apply localStorage entries from a storageState object, scoped to allowedOrigin when given,
// so secrets for one origin are never serialized into init scripts for other origins.
async function applyOriginStorage(page, storageState, allowedOrigin = null) {
  if (!storageState) return;
  assertStorageState(storageState);
  const matching = (storageState.origins || []).filter(
    entry => entry && (!allowedOrigin || entry.origin === allowedOrigin)
  );
  if (!matching.length) return;
  await page.addInitScript(origins => {
    for (const entry of origins) {
      if (!entry || location.origin !== entry.origin) continue;
      for (const item of entry.localStorage || []) {
        try {
          if (localStorage.getItem(item.name) === null)
            localStorage.setItem(item.name, String(item.value));
        } catch {}
      }
    }
  }, matching);
}

// Apply a Playwright storageState object (cookies + per-origin localStorage) to an
// existing CDP browser context and page before navigating.
async function applyStorageState(context, page, storageState, allowedOrigin = null) {
  if (!storageState) return;
  await applyStorageCookies(context, storageState);
  await applyOriginStorage(page, storageState, allowedOrigin);
}

async function withBrowser(
  exercise,
  source = path.resolve(__dirname, '../extension'),
  { headed = false, profileDir = null } = {}
) {
  const extension = fs.realpathSync(source);
  const executable = process.env.CHROME_BIN || chromium.executablePath();
  if (!fs.existsSync(executable))
    throw new Error(
      'Chrome for Testing is missing. Run npx playwright-core install chromium from the checker checkout or set CHROME_BIN.'
    );
  const persistent = resolveProfileDir(profileDir);
  const profile = persistent || fs.mkdtempSync(path.join(os.tmpdir(), 'accessibility-toolbar-'));
  const chrome = spawn(executable, [
    ...(headed ? [] : ['--headless']),
    '--remote-debugging-port=0',
    '--user-data-dir=' + profile,
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-crash-restore-bubble',
    '--enable-unsafe-extension-debugging',
    '--disable-extensions-except=' + extension,
    '--load-extension=' + extension,
    'about:blank'
  ]);
  let browser;
  try {
    let output = '';
    chrome.stderr.on('data', data => {
      output = (output + data).slice(-8000);
    });
    let startupError;
    chrome.on('error', error => {
      startupError = error;
    });
    const endpoint = await until(() => {
      if (startupError) throw startupError;
      if (chrome.exitCode !== null || chrome.signalCode)
        throw new Error('Chrome exited during startup. ' + output);
      return /DevTools listening on (ws:\/\/\S+)/.exec(output)?.[1];
    }, 'Chrome startup');
    browser = await chromium.connectOverCDP(endpoint);
    return await exercise(browser, extension);
  } finally {
    // Flush cookies/storage cleanly on persistent profiles before stopping Chrome.
    if (persistent && browser && chrome.exitCode === null && chrome.signalCode === null) {
      const exited = new Promise(resolve => chrome.once('exit', resolve));
      try {
        const closeSession = await browser.newBrowserCDPSession();
        await closeSession.send('Browser.close').catch(() => {});
      } catch {}
      await Promise.race([exited, delay(3000)]);
    }
    await browser?.close().catch(() => {});
    if (chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
      const stopped = new Promise(resolve => chrome.once('exit', resolve));
      chrome.kill();
      await stopped;
    }
    if (!persistent)
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

// Open the extension's toolbar popup for the one tab showing this page.
async function openPageToolbar(session, extension, page) {
  await page.bringToFront();
  const url = page.url();
  const { extensions } = await session.send('Extensions.getExtensions');
  const addon = extensions.find(item => item.path === extension);
  if (!addon) throw new Error('The unpacked checker did not load in Chrome.');
  const { targetInfos } = await session.send('Target.getTargets', { filter: [{ type: 'tab' }] });
  const targets = targetInfos.filter(target => target.url === url);
  if (targets.length !== 1) throw new Error('Keep one tab open at the prepared page URL.');
  return toolbar(session, addon, targets[0].targetId);
}

async function documentTarget(popup, url) {
  // Pin export to the exact Chrome document, even if the same URL is reloaded.
  const target = await popup.evaluate(`(async () => {
    const [frame] = await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>location.href});
    return {tabId:tab.id, documentIds:[frame.documentId], url:frame.result};
  })()`);
  if (target.url !== url) throw new Error('The page changed before the scan.');
  return { tabId: target.tabId, documentIds: target.documentIds };
}

// Run checks from the toolbar as a tester would and read the text report and results.
// An empty ids list runs every automatic check.
async function scanDocument(
  openToolbar,
  url,
  state,
  ids,
  { standard = 'AA', reuse = true, reset = false } = {}
) {
  const popup = await openToolbar();
  const target = await documentTarget(popup, url);
  if (reset) {
    await popup.evaluate(`(async () => {
      // Reset reports without losing Chrome's cross-scan capture quota timer.
      const session = chrome.storage.session;
      const keys = session.getKeys ? await session.getKeys() : Object.keys(await session.get(null));
      await session.remove(keys.filter(key => key !== 'lastViewportCapture'));
      await chrome.scripting.executeScript({
        target: ${JSON.stringify(target)},
        func: () => globalThis.wcagAudit?.clear?.()
      });
    })()`);
  }
  await popup.evaluate(
    `chrome.storage.local.set(${JSON.stringify({
      contrastLevel: standard,
      reuseIdenticalChecks: reuse
    })})`
  );
  await popup.wait(
    `globalThis.contrastSettings?.level === ${JSON.stringify(standard)} && globalThis.contrastSettings?.reuse === ${JSON.stringify(reuse)}`,
    'contrast settings'
  );
  const contrastPair = ids.length === 2 && ids.includes('text') && ids.includes('graphic');
  if (standard === 'AAA' && !contrastPair) {
    await popup.evaluate(`(async () => {
      await chrome.scripting.executeScript({
        target: ${JSON.stringify(target)},
        func: name => globalThis.wcagAudit.changeState(name),
        args: [${JSON.stringify(state)}]
      });
    })()`);
    await popup.evaluate(`(() => {
      const runIds = ${JSON.stringify(ids)}.length
        ? ${JSON.stringify(ids)}
        : wcagChecks.filter(c => !c.optional).map(c => c.id);
      void chrome.runtime
        .sendMessage({
          type: 'wcag:run',
          ids: runIds,
          tabId: tab.id,
          documentId: ${JSON.stringify(target.documentIds[0])},
          url: ${JSON.stringify(url)},
          name: ${JSON.stringify(state)},
          level: 'AAA'
        })
        .then(result => {
          if (result?.ok) window.close();
          else
            document.getElementById('auditStatus').textContent =
              result?.error || 'The scan did not finish.';
        });
    })()`);
  } else {
    await popup.evaluate(`(() => {
      const field = document.getElementById('pageState');
      field.value = ${JSON.stringify(state)};
      field.dispatchEvent(new Event('change', {bubbles:true}));
    })()`);
    await popup.click('automaticTab');
    if (standard === 'AAA' && contrastPair) {
      await popup.evaluate(`(() => {
        const btn = document.getElementById('scan');
        const section = btn.closest('details');
        if (section) section.open = true;
        btn.click();
      })()`);
    } else if (ids.length) {
      await popup.click('chooseChecks');
      // The popup remembers the last selection, so set each box rather than toggle it.
      await popup.evaluate(`Array.from(document.querySelectorAll('#auditChoices input'))
        .filter(input => input.checked !== ${JSON.stringify(ids)}.includes(input.value))
        .forEach(input => input.click())`);
      await popup.click('runSelected');
    } else {
      await popup.click('scanAll');
    }
  }
  await popup.closed(120000);
  const reader = await openToolbar();
  // A dialog scan can create its own named state without replacing the page.
  state = await reader.evaluate(`(async () => {
    const [frame] = await chrome.scripting.executeScript({target:${JSON.stringify(target)},
      func: name => globalThis.wcagAudit.resolvedName(name),args:[${JSON.stringify(state)}]});
    return frame.result;
  })()`);
  const output = {
    text: await readDocumentReport(reader, target, url, state),
    results: await readDocumentResults(reader, target, url, state)
  };
  // Close the popup so the next scan opens a fresh one for its own page.
  await reader.evaluate('window.close()').catch(() => {});
  await reader.closed(15000);
  return output;
}

module.exports = {
  until,
  toolbar,
  withBrowser,
  resolveProfileDir,
  applyStorageCookies,
  applyOriginStorage,
  applyStorageState,
  readDocumentReport,
  readDocumentResults,
  openPageToolbar,
  scanDocument
};
