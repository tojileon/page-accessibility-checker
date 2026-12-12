// Audits the actual toolbar popup and the extension-owned DOM on a local test page.
// Run with the directory extracted from the candidate ZIP and an output JSON path.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright-core');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function until(task, description) {
  const start = Date.now();
  while (Date.now() - start < 15000) {
    const value = await task();
    if (value) return value;
    await wait(70);
  }
  throw new Error('Timeout: ' + description);
}

// The popup is an "other" CDP target and does not get a Playwright Page.
async function attachPopup(session, targetId) {
  const { sessionId } = await session.send('Target.attachToTarget', { targetId, flatten: false });
  let sequence = 0;
  async function send(method, params = {}) {
    const id = ++sequence;
    let timer, receive;
    const result = new Promise((resolve, reject) => {
      receive = event => {
        if (event.sessionId !== sessionId) return;
        const response = JSON.parse(event.message);
        if (response.id !== id) return;
        if (response.error) reject(new Error(response.error.message));
        else resolve(response.result);
      };
      session.on('Target.receivedMessageFromTarget', receive);
      timer = setTimeout(() => reject(new Error(method + ' timeout')), 20000);
    });
    result.catch(() => {});
    try {
      await session.send('Target.sendMessageToTarget', {
        sessionId,
        message: JSON.stringify({ id, method, params })
      });
      return await result;
    } finally {
      session.off('Target.receivedMessageFromTarget', receive);
      clearTimeout(timer);
    }
  }
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (exceptionDetails)
      throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }
  async function key(name, code, modifiers = 0) {
    for (const type of ['keyDown', 'keyUp'])
      await send('Input.dispatchKeyEvent', {
        type,
        key: name,
        code: name === ' ' ? 'Space' : name,
        windowsVirtualKeyCode: code,
        nativeVirtualKeyCode: code,
        modifiers,
        ...(type === 'keyDown' && name === 'Enter' ? { text: '\r' } : {})
      });
  }
  async function activate(selector) {
    assert.ok(
      await evaluate(
        'Boolean(document.querySelector(' + JSON.stringify(selector) + ')?.checkVisibility())'
      ),
      selector
    );
    await evaluate('document.querySelector(' + JSON.stringify(selector) + ').focus()');
    await key('Enter', 13);
  }
  return { send, evaluate, key, activate, targetId };
}

function axeSummary(results) {
  const summarize = rules =>
    rules.map(rule => ({
      rule: rule.id,
      targets: rule.nodes.map(node => ({ selector: node.target, summary: node.failureSummary }))
    }));
  return {
    passes: results.passes.length,
    inapplicable: results.inapplicable.length,
    violations: summarize(results.violations),
    incomplete: summarize(results.incomplete)
  };
}

async function main() {
  const extension = fs.realpathSync(process.argv[2] || 'extension');
  const output = process.argv[3];
  const axeCode = fs.readFileSync(path.join(extension, 'vendor', 'axe.min.js'), 'utf8');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wcag-audit-'));
  const manifest = JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json'), 'utf8'));
  const buildHash = createHash('sha256');
  const fileList = fs.readdirSync(extension, { recursive: true }).sort();
  for (const file of fileList) {
    if (fs.statSync(path.join(extension, file)).isFile()) {
      buildHash
        .update(file)
        .update('\0')
        .update(fs.readFileSync(path.join(extension, file)))
        .update('\0');
    }
  }
  const evidence = {
    version: manifest.version,
    sourceTreeSha256: buildHash.digest('hex'),
    date: new Date().toISOString(),
    platform: os.platform() + ' ' + os.release() + ' ' + os.arch(),
    states: {},
    activities: []
  };
  const chrome = spawn(process.env.CHROME_BIN || chromium.executablePath(), [
    '--headless',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profile,
    '--no-first-run',
    '--no-default-browser-check',
    '--enable-unsafe-extension-debugging',
    '--disable-extensions-except=' + extension,
    '--load-extension=' + extension,
    'about:blank'
  ]);
  let browser,
    log = '';
  chrome.stderr.on('data', chunk => {
    log = (log + chunk).slice(-4000);
  });
  try {
    const endpoint = await until(() => {
      if (chrome.exitCode !== null || chrome.signalCode) throw new Error('Chrome exited: ' + log);
      return /DevTools listening on (ws:\/\/[^\s]+)/.exec(log)?.[1];
    }, 'Chrome startup');
    browser = await chromium.connectOverCDP(endpoint);
    evidence.browser = browser.version();
    const ctx = browser.contexts()[0],
      page = ctx.pages()[0],
      session = await browser.newBrowserCDPSession();
    const url = 'http://localhost/release-audit';
    const testPage =
      '<!doctype html><html lang="en"><title>Account settings</title><main><h1>Account settings</h1>' +
      '<section aria-label="Profile"><button id="save-profile">Save</button></section>' +
      '<section aria-label="Notifications"><button id="save-notifications">Save</button></section>' +
      '<div id="fixtures"></div></main></html>';
    await page.route(url, route => route.fulfill({ contentType: 'text/html', body: testPage }));
    await page.goto(url);
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'http://localhost'
    });
    const addon = await until(
      async () =>
        (await session.send('Extensions.getExtensions')).extensions.find(e => e.path === extension),
      'extension load'
    );
    assert.ok(addon, 'Extension loaded');
    const tabTarget = (
      await session.send('Target.getTargets', { filter: [{ type: 'tab' }] })
    ).targetInfos.find(t => t.url === url).targetId;
    const popupUrl = 'chrome-extension://' + addon.id + '/checker.html';
    async function getPopup() {
      const targets = (await session.send('Target.getTargets', { filter: [{}] })).targetInfos;
      return targets.find(t => t.url === popupUrl)?.targetId;
    }
    async function openPopup(waitForScanControls = true) {
      if (!(await getPopup()))
        await session.send('Extensions.triggerAction', { id: addon.id, targetId: tabTarget });
      const popup = await attachPopup(session, await until(getPopup, 'toolbar popup'));
      await until(
        () =>
          popup.evaluate(
            'document.readyState==="complete" && Boolean(document.getElementById("scanScope").textContent)'
          ),
        'popup ready'
      );
      if (waitForScanControls)
        await until(
          () => popup.evaluate("!document.getElementById('scanAll').disabled"),
          'scan controls ready'
        );
      return popup;
    }
    async function closePopup() {
      const targetId = await getPopup();
      if (targetId) await session.send('Target.closeTarget', { targetId });
      await until(async () => !(await getPopup()), 'popup dismissed');
    }
    const axeOptions = {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']
      }
    };
    let ui = await openPopup();
    async function probePopup(label) {
      await ui.evaluate(axeCode);
      const expression =
        '(async()=>(' +
        axeSummary.toString() +
        ')(await axe.run(document,' +
        JSON.stringify(axeOptions) +
        ')))()';
      const results = await ui.evaluate(expression);
      const dimensions = await ui.evaluate(
        '({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,height:innerHeight})'
      );
      const tree = await ui.send('Accessibility.getFullAXTree');
      const controls = tree.nodes
        .filter(
          n =>
            !n.ignored &&
            [
              'tab',
              'checkbox',
              'radio',
              'button',
              'textbox',
              'combobox',
              'spinbutton',
              'DisclosureTriangle'
            ].includes(n.role?.value)
        )
        .map(n => [n.role.value, n.name?.value]);
      evidence.states[label] = { dimensions, controls, ...results };
      console.log(
        label,
        results.violations.map(v => v.rule),
        dimensions
      );
    }
    async function probeHost(label, selector) {
      await page.addScriptTag({ content: axeCode });
      const result = await page.evaluate(
        async ({ selector, options }) => axe.run(document.querySelector(selector), options),
        { selector, options: axeOptions }
      );
      evidence.states[label] = axeSummary(result);
      // axe cannot always resolve a shadow tree's backdrop. For an opaque, solid
      // extension-owned surface record the computed text pair as additional evidence.
      const targets = evidence.states[label].incomplete
        .filter(x => x.rule === 'color-contrast')
        .flatMap(x => x.targets);
      evidence.states[label].computedTextPairs = await page.evaluate(
        paths => {
          function luminance(rgb) {
            const linear = rgb.map(n => {
              const v = n / 255;
              return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
            });
            return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
          }
          function rgb(value) {
            const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value);
            return match && match.slice(1).map(Number);
          }
          return paths.map(parts => {
            const path = parts.flat(Infinity);
            let scope = document,
              el;
            for (const selector of path) {
              el = scope?.querySelector(selector);
              scope = el?.shadowRoot;
            }
            if (!el) return { path, unresolved: 'Element unavailable' };
            const style = getComputedStyle(el),
              fg = rgb(style.color);
            for (let n = el; n; n = n.parentElement) {
              const css = getComputedStyle(n),
                bg = rgb(css.backgroundColor);
              if (
                css.opacity !== '1' ||
                css.backgroundImage !== 'none' ||
                css.mixBlendMode !== 'normal'
              )
                break;
              if (fg && bg) {
                const a = luminance(fg),
                  b = luminance(bg);
                return {
                  path,
                  foreground: style.color,
                  background: css.backgroundColor,
                  ratio: Number(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2))
                };
              }
              if (css.backgroundColor !== 'rgba(0, 0, 0, 0)') break;
            }
            return { path, unresolved: 'Opaque solid surface unavailable' };
          });
        },
        targets.map(t => t.selector)
      );
      if (label.startsWith('Retained')) {
        evidence.states[label].badgePopupTargets = await page.evaluate(selector => {
          const scope = document.querySelector(selector).shadowRoot;
          return Array.from(scope.querySelectorAll('[aria-haspopup=dialog]'), b => {
            const target = scope.getElementById(b.getAttribute('aria-controls'));
            return {
              label: b.textContent,
              referencedDialog: target?.getAttribute('role') === 'dialog'
            };
          });
        }, selector);
      }
      console.log(
        label,
        evidence.states[label].violations.map(v => v.rule)
      );
    }
    async function activity(name, fn) {
      try {
        await fn();
        evidence.activities.push({ name, outcome: 'pass' });
      } catch (e) {
        evidence.activities.push({ name, outcome: 'fail', detail: e.message });
        console.error(name, e.message);
      }
    }
    await probePopup('Toolbar popup');
    await activity(
      'Scan contrast has a visible scope and matching accessible description',
      async () => {
        await ui.activate('#contrastTools > summary');
        const scope = await ui.evaluate("document.getElementById('scanScope').innerText");
        assert.equal(
          await ui.evaluate("document.getElementById('scanScope').checkVisibility()"),
          true
        );
        const tree = await ui.send('Accessibility.getFullAXTree');
        const scan = tree.nodes.find(
          node => node.role?.value === 'button' && node.name?.value === 'Scan contrast'
        );
        assert.equal(scan?.description?.value, scope);
        await ui.activate('#contrastTools > summary');
      }
    );
    await activity(
      'Scan controls recover after a comparison without a saved baseline',
      async () => {
        await ui.activate('#nightSky > summary');
        await ui.activate('#compare');
        await until(
          () =>
            ui.evaluate(
              "document.getElementById('themeStatus').textContent.includes('Save a normal baseline')"
            ),
          'comparison error'
        );
        assert.equal(
          await ui.evaluate(
            "['scanAll','scan','baseline','compare'].every(id=>!document.getElementById(id).disabled) && document.getElementById('runSelected').disabled"
          ),
          true
        );
        assert.equal(await ui.evaluate('document.activeElement.id'), 'compare');
        await ui.activate('#nightSky > summary');
      }
    );
    await ui.activate('#agentSetup > summary');
    assert.equal(await ui.evaluate('document.querySelector("#agentSetup").open'), true);
    await probePopup('Agent setup instructions');
    evidence.axeVersion = await ui.evaluate('axe.version');
    await activity('Copy the setup prompt from the popup using the keyboard', async () => {
      const prompt = await ui.evaluate("document.getElementById('agentPrompt').textContent");
      const link = await ui.evaluate("document.querySelector('#agentPrompt a').href");
      assert.ok(prompt.includes(link) && prompt.includes('[page URL]'));
      await ui.activate('#copyAgentPrompt');
      await until(
        () =>
          ui.evaluate(
            "document.getElementById('agentPromptStatus').textContent.startsWith('Prompt copied.')"
          ),
        'prompt copied'
      );
      // Read from the focused toolbar target while it still owns the clipboard.
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
      try {
        assert.equal(await ui.evaluate('navigator.clipboard.readText()'), prompt);
      } finally {
        await ctx.clearPermissions();
        await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], {
          origin: 'http://localhost'
        });
      }
    });
    await ui.activate('#agentSetup > summary');
    await ui.activate('#chooseChecks');
    await probePopup('Automatic selection');
    await ui.activate('#manualTab');
    await until(
      () => ui.evaluate('!!document.querySelector("#manualChecklist input[type=checkbox]")'),
      'manual list'
    );
    await probePopup('Manual selection');
    await ui.activate('#manualChecklist details > summary');
    await ui.evaluate(
      'document.querySelector("#manualChecklist details[open] input[type=checkbox]").focus()'
    );
    await ui.key(' ', 32);
    await ui.activate('#manualChecklist .manual-start button:not(:disabled)');
    await until(
      () => ui.evaluate('!!document.querySelector("#manualChecklist textarea")'),
      'manual question'
    );
    await probePopup('Manual question');
    await activity('Draft note and hide/resume on the same document', async () => {
      await ui.evaluate('document.querySelector("#manualChecklist textarea").focus()');
      await ui.send('Input.insertText', { text: 'Audit keyboard note' });
      await ui.evaluate(
        'Array.from(document.querySelectorAll("#manualChecklist button")).find(b=>b.textContent.includes("Hide panel")).focus()'
      );
      await Promise.race([
        ui.key('Enter', 13),
        until(async () => !(await getPopup()), 'popup hidden')
      ]);
      await until(async () => !(await getPopup()), 'popup hidden');
      ui = await openPopup();
      await until(
        () =>
          ui.evaluate(
            'document.querySelector("#manualChecklist textarea")?.value==="Audit keyboard note"'
          ),
        'manual draft restored'
      );
    });
    await activity('Save a manual outcome with the keyboard', async () => {
      await ui.evaluate('document.querySelector("#manualChecklist input[type=radio]").focus()');
      await ui.key(' ', 32);
      await ui.evaluate(
        'Array.from(document.querySelectorAll("#manualChecklist button")).find(b=>b.textContent.includes("Save")).focus()'
      );
      await ui.key('Enter', 13);
      await until(
        () => ui.evaluate('!document.querySelector("#manualChecklist textarea")'),
        'manual summary'
      );
      await probePopup('Manual completion');
    });
    await ui.activate('#automaticTab');
    async function showContrastTools() {
      await ui.evaluate(
        'for(const el of [document.querySelector("#contrastTools"),document.querySelector("#manual")]) el.open=true'
      );
    }
    await showContrastTools();
    await ui.evaluate('document.querySelector("#foreground").focus()');
    await ui.send('Input.insertText', { text: 'oops' });
    await probePopup('Legacy measurement invalid input');
    await activity('Invalid hex identifies the affected field', async () => {
      assert.equal(
        await ui.evaluate('document.querySelector("#foreground").getAttribute("aria-invalid")'),
        'true'
      );
      assert.match(
        await ui.evaluate('document.querySelector("#pairResult").textContent'),
        /foreground/i
      );
    });
    await ui.activate('#capture');
    await until(() => ui.evaluate('!document.querySelector("#selection").hidden'), 'capture ready');
    await activity('Keyboard sample of actual captured image pixels', async () => {
      await ui.activate('#magnifyPixel');
      await ui.activate('#samplePixel');
      await ui.activate('#samplePixel');
      assert.match(
        await ui.evaluate('document.querySelector("#pairResult").textContent'),
        /1\.000:1/
      );
    });
    await probePopup('Legacy screenshot sampler');
    await closePopup();
    ui = await openPopup();
    await page.evaluate(() => {
      for (let i = 0; i < 40; i++) {
        const b = document.createElement('button');
        b.id = 'action-' + i;
        b.textContent = '';
        b.style.cssText = 'width:30px;height:30px';
        document.querySelector('#fixtures').append(b);
      }
    });
    await ui.activate('#chooseChecks');
    await ui.evaluate(
      'Array.from(document.querySelectorAll("label")).find(l=>/Button names/i.test(l.textContent)).control.focus()'
    );
    await ui.key(' ', 32);
    await activity('Start scan and expose status without reading the page', async () => {
      const started = await ui.evaluate(`(async () => {
        document.querySelector('#runSelected').click();
        await Promise.resolve();
        return {announcement:document.getElementById('announcer').textContent, busy:['runSelected','scanAll','scan'].every(id=>document.getElementById(id).disabled), text:document.querySelector('#auditStatus').textContent,
          live:[...document.querySelectorAll('[role=status],[aria-live]')].map(node=>node.id)};
      })()`);
      assert.equal(started.busy, true);
      assert.deepEqual(started.live, ['announcer'], 'The popup has one live region');
      assert.match(started.announcement, /scanning/i);
      assert.match(started.text, /scanning/i);
    });
    const panelHost = '[data-wcag-audit-ui]';
    const show = page.getByRole('button', { name: 'Show on page', exact: true }).first();
    const host = page.locator(panelHost);
    await host.waitFor();
    const firstFinding = host.locator('#findings .finding summary').first();
    if (await firstFinding.count()) await firstFinding.click();
    await show.waitFor();
    await probeHost('Developer results with 40 failing locations', panelHost);
    if (await host.locator('.resize-edge').count()) {
      await activity('Dock results and reset the panel using the keyboard', async () => {
        const title = host.locator('#panelTitle');
        const panel = host.locator('aside');
        const initial = await panel.boundingBox();
        await title.press('Home');
        assert.equal((await panel.boundingBox()).x, 12);
        await title.press('Shift+ArrowRight');
        assert.equal((await panel.boundingBox()).width, initial.width + 32);
        await probeHost('Resized results docked left', panelHost);
        await title.press('0');
        assert.deepEqual(await panel.boundingBox(), initial);
        assert.ok(await title.evaluate(el => el.matches(':focus')));
      });
    }
    await activity('Open a numbered finding with Enter and return focus with Escape', async () => {
      const badge = host.locator('.finding-box button.badge').first();
      await badge.focus();
      await page.keyboard.press('Enter');
      const card = host.getByRole('dialog');
      await card.waitFor();
      assert.equal(await badge.getAttribute('aria-expanded'), 'true');
      assert.ok(
        await card
          .getByRole('button', { name: 'Close result' })
          .evaluate(el => el === el.getRootNode().activeElement)
      );
      await probeHost('Open numbered finding and results panel', panelHost);
      await page.keyboard.press('Escape');
      assert.ok(await badge.evaluate(el => el === el.getRootNode().activeElement));
    });
    async function copyFormat(name) {
      await host.getByRole('button', { name: 'Copy report', exact: true }).press('Enter');
      await host.getByRole('menuitem', { name, exact: true }).press('Enter');
    }
    await activity('Detailed audit contains every failing location', async () => {
      await copyFormat('Detailed audit');
      const report = await page.evaluate(() => navigator.clipboard.readText());
      assert.ok(report.includes('action-0') && report.includes('action-39'), report.slice(0, 500));
    });
    await activity('Developer report groups repeated failures with a fix and retest', async () => {
      await copyFormat('Developer report');
      const report = await page.evaluate(() => navigator.clipboard.readText());
      assert.match(report, /1 to fix/);
      assert.match(report, /Where \(40 evidence locations\)/);
      assert.match(report, /Fix: /);
      assert.match(report, /Verify: /);
      assert.match(report, /38 more in the detailed report/);
    });
    await activity('Jira ticket preserves all locations and WCAG guidance', async () => {
      await host.getByRole('button', { name: 'Copy as Jira ticket', exact: true }).press('Enter');
      const ticket = await page.evaluate(() => navigator.clipboard.readText());
      assert.match(ticket, /^Summary: Button has no accessible name/);
      assert.equal(new Set(ticket.match(/action-\d+/g)).size, 40);
      assert.match(ticket, /www\.w3\.org/);
    });
    await activity('Show and return to selected location using keyboard', async () => {
      await show.focus();
      await page.keyboard.press('Enter');
      const back = page.getByRole('button', { name: /return to|back to/i }).first();
      await back.waitFor({ timeout: 2500 });
      await back.focus();
      await page.keyboard.press('Enter');
      await show.waitFor({ timeout: 2500 });
    });
    await page.setViewportSize({ width: 320, height: 568 });
    await probeHost('Results at 320 CSS px', panelHost);
    await page.emulateMedia({ forcedColors: 'active' });
    await probeHost('Results with forced colours', panelHost);
    await page.emulateMedia({ forcedColors: 'none' });
    await activity('Reflow of long results at 320 CSS px', async () => {
      const body = page
        .getByRole('complementary', { name: 'Accessibility results' })
        .locator('.body');
      assert.ok(await body.evaluate(el => el.scrollWidth <= el.clientWidth));
      const close = page.getByRole('button', { name: 'Close accessibility results' });
      await close.focus();
      assert.ok(
        await close.evaluate(
          el =>
            el.getBoundingClientRect().right <= innerWidth && el.getBoundingClientRect().left >= 0
        )
      );
      await page.keyboard.press('Enter');
    });
    await page.evaluate(() => document.querySelector('#fixtures').replaceChildren());
    ui = await openPopup();
    await ui.activate('#chooseChecks');
    await ui.evaluate(
      'const b=document.querySelector("#auditChoices input[value=button]"); if(!b.checked)b.click()'
    );
    await ui.activate('#runSelected');
    const resultsPanel = page.getByRole('complementary', { name: 'Accessibility results' });
    await resultsPanel.waitFor();
    await until(
      async () => /\bFail 0\b|Confirmed failures \(0\)/i.test(await resultsPanel.innerText()),
      'clean scan'
    );
    await probeHost('No confirmed failures', panelHost);
    await activity('Removed controls stay unverified on retest', async () => {
      await copyFormat('JSON');
      const report = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
      assert.equal(report.comparison.filter(r => r.outcome === 'Could not verify').length, 40);
      assert.ok(!report.comparison.some(r => r.outcome === 'Verified pass'));
    });
    await page.getByRole('button', { name: 'Close accessibility results' }).click();
    const worker = ctx
      .serviceWorkers()
      .find(worker => worker.url().startsWith('chrome-extension://' + addon.id + '/'));
    await activity('Reopened popup waits for the current tab scan lock', async () => {
      await worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        await new Promise(acquired => {
          void navigator.locks.request(
            'wcag-scan-' + tab.id,
            () =>
              new Promise(release => {
                globalThis.releaseTestScan = release;
                acquired();
              })
          );
        });
      });
      try {
        ui = await openPopup(false);
        await until(
          () =>
            ui.evaluate(
              "document.getElementById('auditStatus').textContent.includes('scan is running')"
            ),
          'existing scan'
        );
        assert.equal(
          await ui.evaluate(
            "['scanAll','scan','baseline','compare'].every(id=>document.getElementById(id).disabled)"
          ),
          true
        );
      } finally {
        await worker.evaluate(() => {
          globalThis.releaseTestScan();
          delete globalThis.releaseTestScan;
        });
      }
      await until(
        () =>
          ui.evaluate(
            "!document.getElementById('scan').disabled && !document.getElementById('scanAll').disabled"
          ),
        'scan controls available'
      );
      await closePopup();
    });
    ui = await openPopup();
    await ui.activate('#contrastTools > summary');
    await ui.activate('#scan');
    // Scan contrast opens the shared results panel; audit it at the contrast scan.
    const legacyPanel = page.getByRole('complementary', { name: 'Accessibility results' });
    await legacyPanel.waitFor();
    // Audit the panel's shadow root together with its sibling page boxes.
    await legacyPanel.evaluate(el =>
      el.getRootNode().host.setAttribute('data-audit-legacy-sample', '')
    );
    await probeHost('Scan contrast results and page boxes', '[data-audit-legacy-sample]');
    for (const sample of [
      { width: 1024, double: true, spacing: false },
      { width: 320, double: false, spacing: true },
      { width: 320, double: true, spacing: true }
    ]) {
      await page.setViewportSize({ width: sample.width, height: 568 });
      await activity(
        'Contrast scan reading area at ' +
          sample.width +
          'px, double text ' +
          sample.double +
          ', spacing ' +
          sample.spacing,
        async () => {
          const handle = await legacyPanel.evaluateHandle((el, settings) => {
            const scope = el.getRootNode();
            const fonts = Array.from(scope.querySelectorAll('*'), n => [
              n,
              getComputedStyle(n).fontSize
            ]);
            const modified = [];
            for (const [n, font] of fonts) {
              modified.push([n, n.getAttribute('style')]);
              if (settings.double)
                n.style.setProperty('font-size', parseFloat(font) * 2 + 'px', 'important');
              if (!settings.spacing) continue;
              n.style.setProperty('line-height', '1.5', 'important');
              n.style.setProperty('letter-spacing', '.12em', 'important');
              n.style.setProperty('word-spacing', '.16em', 'important');
              if (n.tagName === 'P') n.style.setProperty('margin-bottom', '2em', 'important');
            }
            return modified;
          }, sample);
          try {
            const dimensions = await legacyPanel.evaluate(el => {
              const scroll = el.querySelector('#panelBody'),
                inner = scroll.getBoundingClientRect();
              return {
                width: scroll.clientWidth,
                scrollWidth: scroll.scrollWidth,
                readingArea: inner.height
              };
            });
            (evidence.legacyTextResize ||= []).push({
              viewportWidth: sample.width,
              double: sample.double,
              spacing: sample.spacing,
              ...dimensions
            });
            assert.ok(
              dimensions.scrollWidth <= dimensions.width && dimensions.readingArea >= 32,
              JSON.stringify(dimensions)
            );
            if (sample.double && sample.spacing) {
              evidence.narrowPanelExports = {};
              for (const [format, message] of [
                ['Detailed audit', 'Report copied.'],
                ['Developer report', 'Developer report copied.'],
                ['JSON', 'JSON report copied.']
              ]) {
                await copyFormat(format);
                await legacyPanel.getByText(message, { exact: true }).waitFor();
                const afterCopy = await legacyPanel.evaluate(el => {
                  const footer = el.querySelector('.copy-bar').getBoundingClientRect();
                  const visibleInFooter = element => {
                    const rect = element.getBoundingClientRect();
                    return rect.top >= footer.top && rect.bottom <= footer.bottom;
                  };
                  const copy = el.querySelector('#copy');
                  const body = el.querySelector('#panelBody');
                  return {
                    readingArea: body.getBoundingClientRect().height,
                    fitsWidth: body.scrollWidth <= body.clientWidth,
                    copyFocused: el.getRootNode().activeElement === copy,
                    copyVisible: visibleInFooter(copy),
                    feedbackVisible: visibleInFooter(el.querySelector('#copyFeedback'))
                  };
                });
                evidence.narrowPanelExports[format] = afterCopy;
                if (format === 'Detailed audit') evidence.narrowPanelAfterCopy = afterCopy;
                assert.ok(
                  afterCopy.readingArea >= 32 && afterCopy.fitsWidth,
                  JSON.stringify(afterCopy)
                );
                assert.ok(
                  afterCopy.copyFocused && afterCopy.copyVisible && afterCopy.feedbackVisible,
                  format + ' ' + JSON.stringify(afterCopy)
                );
              }
            }
          } finally {
            await handle.evaluate(modified =>
              modified.forEach(([n, style]) =>
                style === null ? n.removeAttribute('style') : n.setAttribute('style', style)
              )
            );
            await handle.dispose();
          }
        }
      );
    }
    await activity('Legacy panel lets the user reveal a focused host control', async () => {
      await page.evaluate(() => {
        const target = document.querySelector('#save-profile');
        target.style.cssText = 'position:fixed;bottom:30px;right:30px;width:54px;height:30px';
        target.focus();
      });
      const locator = page.locator('#save-profile');
      async function exposed() {
        return locator.evaluate(el => {
          const r = el.getBoundingClientRect();
          // Ignore transparent extension marks; the opaque results panel itself can obscure the focus.
          const p = document
            .querySelector('[data-audit-legacy-sample]')
            ?.shadowRoot.querySelector('aside');
          if (!p || !p.checkVisibility()) return true;
          const a = p.getBoundingClientRect();
          return r.left < a.left || r.right > a.right || r.top < a.top || r.bottom > a.bottom;
        });
      }
      if (!(await exposed())) await page.keyboard.press('Escape');
      assert.ok(
        await exposed(),
        'Host button entirely covered by the results panel, including after Escape.'
      );
      assert.ok(await locator.evaluate(el => document.activeElement === el));
    });
    if (await legacyPanel.isVisible())
      await legacyPanel.getByRole('button', { name: 'Close accessibility results' }).click();
    await closePopup();
    await page.goto('chrome://version/');
    ui = await openPopup(false);
    await until(
      () =>
        ui.evaluate('document.querySelector("#auditStatus").textContent.includes("unavailable")'),
      'restricted page status'
    );
    await probePopup('Scan unavailable on restricted page');
    await activity('Restricted page explains the unavailable action', async () => {
      assert.equal(
        await ui.evaluate(
          "['scanAll','scan','runSelected'].every(id=>document.getElementById(id).disabled)"
        ),
        true
      );
      assert.equal(
        await ui.evaluate('document.querySelector("#auditStatus").textContent'),
        'Page access unavailable. Chrome doesn’t allow extensions on this page. Open the extension on a web page.',
        "Chrome's developer error text stays out of the popup"
      );
    });
    // Chrome toolbar bubbles size themselves and reject device metrics override.
    // Load the exact popup document as a separate extension tab for adjustable viewport sampling.
    await closePopup();
    const popupPage = await ctx.newPage();
    await popupPage.setViewportSize({ width: 320, height: 568 });
    await popupPage.goto(popupUrl);
    await popupPage.locator('#chooseChecks').click();
    await popupPage.addScriptTag({ url: 'chrome-extension://' + addon.id + '/vendor/axe.min.js' });
    async function probeReflow(label) {
      const dimensions = await popupPage.evaluate(() => ({
        width: innerWidth,
        scrollWidth: document.documentElement.scrollWidth
      }));
      const result = await popupPage.evaluate(
        async options => axe.run(document, options),
        axeOptions
      );
      evidence.states[label] = { dimensions, ...axeSummary(result) };
      console.log(
        label,
        evidence.states[label].violations.map(v => v.rule),
        dimensions
      );
    }
    await probeReflow('Extension document at 320 CSS px');
    await popupPage.emulateMedia({ forcedColors: 'active' });
    await probeReflow('Extension document with forced colours');
    await popupPage.emulateMedia({ forcedColors: 'none' });
    await popupPage.locator('#contrastTools > summary').click();
    await popupPage.locator('#manual > summary').click();
    await popupPage.evaluate(() => {
      const fonts = Array.from(document.body.querySelectorAll('*'), el => [
        el,
        parseFloat(getComputedStyle(el).fontSize)
      ]);
      for (const [el, size] of fonts)
        el.style.setProperty('font-size', size * 2 + 'px', 'important');
    });
    await probeReflow('Extension document at 200 percent text size and 320 CSS px');
    await popupPage.evaluate(() => {
      const style = document.createElement('style');
      style.textContent =
        '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}';
      document.head.append(style);
    });
    await probeReflow('Extension document with increased text spacing and 200 percent text size');
    // The Settings page holds the contrast standard and reuse.
    await popupPage.goto('chrome-extension://' + addon.id + '/settings.html');
    await popupPage.waitForFunction(() => !document.getElementById('standard').disabled);
    await popupPage.addScriptTag({ url: 'chrome-extension://' + addon.id + '/vendor/axe.min.js' });
    await probeReflow('Settings page at 320 CSS px');
    await popupPage.emulateMedia({ colorScheme: 'dark' });
    await probeReflow('Settings page in dark mode');
    await popupPage.emulateMedia({ colorScheme: 'light' });
    evidence.gate =
      Object.values(evidence.states).some(
        s => s.violations.length || (s.dimensions && s.dimensions.scrollWidth > s.dimensions.width)
      ) || evidence.activities.some(a => a.outcome === 'fail')
        ? 'Automated issues'
        : 'Automated sample passed';
    console.log(evidence.gate);
    if (evidence.gate === 'Automated issues') process.exitCode = 1;
  } catch (e) {
    evidence.interrupted = e.message;
    throw e;
  } finally {
    if (output) fs.writeFileSync(output, JSON.stringify(evidence, null, 2) + '\n');
    await browser?.close();
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const stopped = new Promise(resolve => chrome.once('exit', resolve));
      chrome.kill();
      await stopped;
    }
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
main().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
