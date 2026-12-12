// Exercise the packaged popup and activeTab grant in Chrome for Testing.
// Pass the extracted ZIP directory as the first argument.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

async function run() {
  const extension = fs.realpathSync(process.argv[2] || path.resolve(__dirname, '../extension'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'contrast-profile-'));
  // Extension toolbar actions are exposed on the browser-level CDP session.
  const chrome = spawn(process.env.CHROME_BIN, [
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
  let browser;
  try {
    const endpoint = await new Promise((resolve, reject) => {
      let log = '';
      const timer = setTimeout(() => reject(new Error('Chrome startup timeout')), 12000);
      chrome.stderr.on('data', b => {
        log = (log + b).slice(-6000);
        const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(log);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
      chrome.once('error', error => {
        clearTimeout(timer);
        reject(error);
      });
    });
    browser = await chromium.connectOverCDP(endpoint);
    const ctx = browser.contexts()[0],
      page = ctx.pages()[0];
    const url = 'http://localhost/contrast-test';
    await page.route(url, r =>
      r.fulfill({
        contentType: 'text/html',
        body: `<!doctype html>
      <style>body{background:white;color:black;font:16px Arial} #pane{height:40px;overflow:auto;width:250px}
      .row{height:40px} button{background:none;border:0}
      #surface{background:linear-gradient(90deg,#f1f1f1 90%,#f2f2f2);padding:0 8px}
      img{vertical-align:middle}.layered{position:relative}.layered>div{position:absolute;inset:0;background:#111}.layered>button{position:relative;color:#111}.generated::after{content:"Required";font:16px Arial;color:#888}</style>
      <section id="pane"><div class="row"><button>Visible</button></div><div class="row"><button>Below pane</button></div></section>
      <div id="surface"><button aria-label="Field Control Menu"><img width="15" height="24" src="/dots.svg"></button><button aria-label="Second field menu"><img width="15" height="24" src="/dots.svg"></button></div>
      <button aria-label="Field Control Menu again"><img width="15" height="24" src="/dots.svg"></button>
      <button aria-label="White menu copy"><img width="15" height="24" src="/dots.svg"></button>
      <button id="search">Search</button>
      <div style="background:repeating-linear-gradient(90deg,white 0 2px,#444 2px 4px)">
        <button aria-label="Patterned menu"><img width="15" height="24" src="/dots.svg"></button></div>
      <section class="layered"><div></div><button>Layered label</button></section>
      <button class="generated" aria-label="Generated label"></button>
      <button style="color:#666;background:white" aria-label="AA label">Label</button>
      <button style="font-size:24px;color:#888;background:white" aria-label="Large AA label">Label</button>
      <div aria-disabled="true"><button>Unavailable view</button></div>
      <div class="ui-state-disabled"><button>Custom inactive</button></div>`
      })
    );
    await page.route('**/dots.svg', r =>
      r.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="24"><g fill="#919191"><circle cx="7.5" cy="5" r="2.5"/><circle cx="7.5" cy="12" r="2.5"/><circle cx="7.5" cy="19" r="2.5"/></g></svg>'
      })
    );
    await page.goto(url);
    await page.evaluate(() => Promise.all(Array.from(document.images, i => i.decode())));
    const session = await browser.newBrowserCDPSession();
    const { targetInfos } = await session.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    const targetInfo = targetInfos.find(t => t.url === url);
    assert.ok(targetInfo, 'Find the active Chrome tab');
    const { extensions } = await session.send('Extensions.getExtensions');
    const addon = extensions.find(e => e.path === extension);
    assert.ok(addon, 'Extension should load from the extracted archive');
    assert.equal(await page.evaluate(() => !!document.querySelector('aside')), false);
    async function popup({ openTools = true } = {}) {
      await session.send('Extensions.triggerAction', {
        id: addon.id,
        targetId: targetInfo.targetId
      });
      // Chrome exposes the toolbar bubble as an "other" target.
      let popupInfo, targets;
      const until = Date.now() + 3000;
      do {
        targets = (await session.send('Target.getTargets', { filter: [{}] })).targetInfos;
        popupInfo = targets.find(t => t.url === 'chrome-extension://' + addon.id + '/checker.html');
        if (!popupInfo) await new Promise(done => setTimeout(done, 50));
      } while (!popupInfo && Date.now() < until);
      assert.ok(
        popupInfo,
        'Find toolbar popup among ' + JSON.stringify(targets.map(t => [t.type, t.url]))
      );
      const attached = await session.send('Target.attachToTarget', {
        targetId: popupInfo.targetId,
        flatten: false
      });
      const id = attached.sessionId;
      let counter = 0;
      async function evaluate(expression) {
        const next = ++counter;
        const received = new Promise(resolve => {
          const receive = e => {
            if (e.sessionId !== id) return;
            const msg = JSON.parse(e.message);
            if (msg.id === next) {
              session.off('Target.receivedMessageFromTarget', receive);
              resolve(msg.result);
            }
          };
          session.on('Target.receivedMessageFromTarget', receive);
        });
        await session.send('Target.sendMessageToTarget', {
          sessionId: id,
          message: JSON.stringify({
            method: 'Runtime.evaluate',
            id: next,
            params: { expression, returnByValue: true, awaitPromise: true }
          })
        });
        const response = await received;
        if (response.exceptionDetails)
          throw new Error(
            response.exceptionDetails.exception?.description || response.exceptionDetails.text
          );
        return response.result.value;
      }
      const readyAt = Date.now() + 3000;
      while (!(await evaluate('document.getElementById("scan")?.disabled === false'))) {
        if (Date.now() >= readyAt) throw new Error('Toolbar popup did not initialize');
        await new Promise(done => setTimeout(done, 40));
      }
      if (openTools) await evaluate('document.querySelector("#contrastTools > summary").click()');
      return evaluate;
    }
    let ui = await popup({ openTools: false });
    assert.equal(await ui('document.getElementById("contrastTools").open'), false);
    // Change Settings through storage, as the Settings page does; an open popup follows.
    async function configure(reader, values) {
      await reader(`chrome.storage.local.set(${JSON.stringify(values)})`);
      for (const until = Date.now() + 3000; Date.now() < until; ) {
        const now = await reader('globalThis.contrastSettings');
        if (
          (values.contrastLevel === undefined || now.level === values.contrastLevel) &&
          (values.reuseIdenticalChecks === undefined || now.reuse === values.reuseIdenticalChecks)
        )
          return;
        await new Promise(done => setTimeout(done, 30));
      }
      throw new Error('The popup did not follow the changed settings');
    }
    const visibleScans = `['scanAll','scan','openSettings'].map(id=>{
      const control=document.getElementById(id);
      return {label:control.textContent,visible:control.checkVisibility()};
    })`;
    const [all, contrast, settingsButton] = await ui(visibleScans);
    assert.equal(all.label, 'Check this page');
    assert.equal(contrast.label, 'Scan contrast');
    assert.ok(all.visible, 'The full check is the one main action on launch');
    assert.ok(settingsButton.visible, 'Settings is always one click away');
    assert.ok(!contrast.visible, 'Scan contrast waits in the collapsed contrast tools');
    assert.equal(
      await ui('document.querySelectorAll("#standard,#reuse").length'),
      0,
      'The contrast standard and reuse live on the Settings page'
    );
    assert.equal(
      await ui('document.querySelectorAll("details details").length'),
      0,
      'No popup section sits inside another'
    );
    await ui('document.querySelector("#contrastTools > summary").click()');
    const [, openContrast] = await ui(visibleScans);
    assert.ok(openContrast.visible, 'Contrast tools show Scan contrast');
    assert.equal(
      await ui('el("scanScope").textContent'),
      'Checks text, controls and meaningful graphics at WCAG 2.2 AA, reusing identical measurements. Change this in Settings.'
    );
    // The Settings page saves each change at once and the popup describes it.
    const settingsPage = await ctx.newPage();
    await settingsPage.goto('chrome-extension://' + addon.id + '/settings.html');
    const standardSetting = settingsPage.getByLabel('Contrast standard');
    await settingsPage.waitForFunction(() => !document.getElementById('standard').disabled);
    assert.match(
      await standardSetting.evaluate(n => n.getAttribute('aria-describedby')),
      /standardScope/
    );
    await standardSetting.selectOption('AAA');
    await settingsPage
      .getByRole('status')
      .getByText('Contrast standard set to WCAG 2.2 AAA.')
      .waitFor();
    await settingsPage.getByLabel('Reuse identical contrast measurements').uncheck();
    await settingsPage.getByRole('status').getByText('Reuse turned off.').waitFor();
    // Opening the page closed the popup; a new popup shows the saved settings.
    await settingsPage.close();
    await page.bringToFront();
    ui = await popup();
    assert.match(
      await ui('el("scanScope").textContent'),
      /at WCAG 2\.2 AAA, measuring every occurrence\./
    );
    await configure(ui, { contrastLevel: 'AA', reuseIdenticalChecks: true });
    await ui('document.querySelector("#contrastTools > summary").click()');
    assert.deepEqual(
      await ui(
        `['copy','baseline','compare'].map(id=>document.getElementById(id).checkVisibility())`
      ),
      [false, false, false],
      'Copy waits for something to copy; Night sky controls wait in their own section'
    );
    assert.deepEqual(
      await ui(`[...document.querySelectorAll('[role=status],[aria-live]')].map(node=>node.id)`),
      ['announcer'],
      'The popup has one live region'
    );
    assert.deepEqual(
      await ui(`(async () => {
      const heard = [];
      const read = () => new Promise(done => setTimeout(() => done(document.getElementById('announcer').textContent), 120));
      document.getElementById('status').textContent = 'Measurement saved.';
      heard.push(await read());
      document.getElementById('pairResult').textContent = 'Passes AA';
      heard.push(await read());
      document.getElementById('status').textContent = '';
      document.getElementById('status').textContent = 'Measurement saved.';
      heard.push(await read());
      document.getElementById('status').textContent = '';
      document.getElementById('pairResult').textContent = '';
      return heard;
    })()`),
      ['Measurement saved.', 'Passes AA', 'Measurement saved.'],
      'Each visible message reaches the one live region, including a repeat'
    );
    assert.equal(
      await ui(`(() => {
      document.getElementById('scan').click();
      return ['scanAll','scan','runSelected','baseline','compare'].every(id=>document.getElementById(id).disabled);
    })()`),
      true,
      'Starting contrast disables the other scan actions immediately'
    );
    const panel = page.getByRole('complementary', { name: 'Accessibility results' });
    await panel.waitFor();
    // The contrast scan reports through the shared results panel. Read every
    // finding, including passes and exemptions, from the saved audit state and
    // group it per element as "label | worst status" followed by each check.
    async function auditItems() {
      const reader = await popup();
      const states = await reader(`(async () => {
        const [{ id: tabId }] = await chrome.tabs.query({ active: true, currentWindow: true });
        const [frame] = await chrome.scripting.executeScript({
          target: { tabId },
          func: () => globalThis.wcagAudit.snapshot()
        });
        return frame.result;
      })()`);
      await reader('window.close()').catch(() => {});
      const names = {
        fail: 'Fail',
        review: 'Review needed',
        pass: 'Pass',
        exempt: 'Exempt',
        untested: 'Not tested'
      };
      const state = states.states.find(s => s.pageState === states.active);
      const items = new Map();
      for (const check of state.checks)
        for (const f of check.findings) {
          const label = f.label || '';
          if (!items.has(label)) items.set(label, new Set());
          items.get(label).add(names[f.status] + ' — ' + (f.evidence || f.title));
        }
      const order = ['Fail', 'Review needed', 'Pass', 'Exempt', 'Not tested'];
      const blocks = new Map();
      for (const [label, lines] of items) {
        const worst = order.find(status =>
          [...lines].some(line => line.startsWith(status + ' — '))
        );
        blocks.set(label, {
          status: worst,
          text: label + ' | ' + worst + '\n' + [...lines].join('\n')
        });
      }
      return { state, blocks, all: [...blocks.values()].map(b => b.text).join('\n\n') };
    }
    const item = (all, label) => {
      const block = all.blocks.get(label);
      assert.ok(block, 'No finding for ' + label + ' in\n' + all.all);
      return block;
    };
    // Match an element label exactly or as the last part of a kind or region path.
    const named = (all, name) => {
      const labels = [...all.blocks.keys()].filter(
        label => label === name || label.endsWith(' · ' + name) || label.endsWith(' → ' + name)
      );
      assert.equal(labels.length, 1, 'Expected one finding for ' + name + ' in\n' + all.all);
      return all.blocks.get(labels[0]);
    };
    let items = await auditItems();
    assert.match(
      item(items, 'Field Control Menu').text,
      /Fail — Source icon and rendered background · Current: 2\.790:1 \(#919191 on #f1f1f1\)/
    );
    assert.equal(item(items, 'Patterned menu').status, 'Review needed');
    assert.match(item(items, 'Layered label').text, /Fail — [^\n]*1\.000:1/);
    assert.match(
      item(items, 'Generated label').text,
      /Fail — Generated text[^\n]*3\.545:1[^\n]*4\.5:1/
    );
    assert.equal(item(items, 'AA label').status, 'Pass');
    assert.equal(item(items, 'Large AA label').status, 'Pass');
    assert.equal(item(items, 'Unavailable view').status, 'Exempt');
    assert.match(item(items, 'Custom inactive').text, /Review needed — Activity state/);
    assert.equal(
      await panel
        .getByRole('group', { name: 'Filter findings by status' })
        .getByRole('button', { name: 'Exempt 1', exact: true })
        .count(),
      1,
      'Exempt findings have their own filter'
    );
    await panel.getByText('WCAG 2.2 A/AA · 2 automatic checks', { exact: true }).waitFor();
    const badgeLabels = () =>
      page.evaluate(() =>
        [
          ...document
            .querySelector('[data-wcag-audit-ui]')
            .shadowRoot.querySelectorAll('button.badge')
        ]
          .filter(badge => badge.checkVisibility())
          .map(badge => badge.getAttribute('aria-label'))
      );
    assert.ok(
      !(await badgeLabels()).some(label => /Below pane$/.test(label)),
      'Clipped control must not place a box over the next section'
    );
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'http://localhost'
    });
    async function copyReport() {
      await page.bringToFront();
      await page.evaluate(() => navigator.clipboard.writeText('waiting'));
      await panel.getByRole('button', { name: 'Copy report', exact: true }).click();
      await panel.getByRole('menuitem', { name: 'Detailed audit', exact: true }).click();
      for (const until = Date.now() + 5000; Date.now() < until; ) {
        const text = await page.evaluate(() => navigator.clipboard.readText());
        if (text !== 'waiting') return text;
        await new Promise(done => setTimeout(done, 50));
      }
      throw new Error('Report was not copied');
    }
    const copied = await copyReport();
    assert.match(
      copied,
      /Layered label — text contrast is too low\nText contrast · 1\.4\.3 AA\n[^\n]*1\.000:1/
    );
    assert.match(
      copied,
      /dots icon ×2 — graphic contrast is too low\n[^\n]*\n[^\n]*2\.790:1[^\n]*\nWhere \(2\)\n  Field Control Menu\b[^\n]*\n  Second field menu\b/
    );
    assert.match(item(items, 'Second field menu').text, /Fail — [^\n]*2\.790:1/);
    assert.match(copied, /1 exempt/);
    assert.doesNotMatch(copied, /AA label — /, 'Passing labels stay out of the issue sections');
    // With reuse on, both copies of the dots icon share one page box.
    const badge = page.getByRole('button', { name: /^\d+ Fail ×2 · Field Control Menu$/ });
    await badge.waitFor();
    assert.ok(
      !(await badgeLabels()).some(label => / · Second field menu$/.test(label)),
      'A grouped icon draws one page box'
    );
    await badge.focus();
    await page.keyboard.press('Enter');
    // Both failing copies of the dots icon share one finding named by the image.
    const card = page.getByRole('dialog', {
      name: /dots icon ×2 — graphic contrast is too low/
    });
    await card.waitFor();
    assert.match(await card.innerText(), /2\.790:1/);
    const anchor = await badge.boundingBox(),
      local = await card.boundingBox();
    assert.ok(Math.abs(local.y - anchor.y) < 90, 'Result stays at the control');
    await page.keyboard.press('Escape');
    assert.equal(await card.count(), 0);
    assert.equal(await badge.evaluate(n => n === n.getRootNode().activeElement), true);
    const menuRow = panel
      .locator('.finding')
      .filter({ hasText: 'dots icon ×2 — graphic contrast is too low' });
    // The badge already opened this row; open it only if it is closed.
    await menuRow.locator('details').evaluate(d => d.open || d.querySelector('summary').click());
    await menuRow.getByRole('button', { name: 'Technical evidence' }).click();
    assert.match(await menuRow.innerText(), /Source icon and rendered background/);
    const panelLocation = menuRow.getByRole('button', { name: 'Show on page', exact: true });
    await panelLocation.focus();
    await page.keyboard.press('Enter');
    const back = page.getByRole('button', { name: 'Back to results', exact: true });
    await back.waitFor();
    await page.keyboard.press('Enter');
    await panelLocation.waitFor();
    assert.equal(await panelLocation.evaluate(n => n === n.getRootNode().activeElement), true);
    assert.ok((await panelLocation.boundingBox()).height >= 24);
    const findingsOnly = report =>
      report.slice(report.indexOf('\n\n'), report.indexOf('SCAN DETAILS'));
    const closedAt = Date.now() + 3000;
    while (
      (await session.send('Target.getTargets', { filter: [{}] })).targetInfos.some(t =>
        t.url.endsWith('/checker.html')
      )
    ) {
      if (Date.now() > closedAt) throw new Error('Scan popup did not close');
      await new Promise(done => setTimeout(done, 30));
    }
    // Turning off reuse measures every repeated control again with identical findings.
    ui = await popup();
    await configure(ui, { reuseIdenticalChecks: false });
    await ui('document.getElementById("scan").click()');
    await panel.waitFor();
    const again = await copyReport();
    assert.equal(findingsOnly(again), findingsOnly(copied));
    // With reuse off, every occurrence gets its own page box again.
    await page.getByRole('button', { name: /^\d+ Fail · Field Control Menu$/ }).waitFor();
    // AAA raises text to 7:1 (4.5:1 for large text) under 1.4.6; icons stay at 3:1.
    ui = await popup();
    await configure(ui, { contrastLevel: 'AAA' });
    await ui('document.getElementById("scan").click()');
    await panel
      .getByText('WCAG 2.2 AAA text contrast · 2 automatic checks', { exact: true })
      .waitFor();
    const aaaReport = await copyReport();
    assert.match(
      aaaReport,
      /AA label — text contrast is too low\nText contrast · 1\.4\.6 AAA\n[^\n]*Expected: 7:1/
    );
    assert.match(
      aaaReport,
      /Large AA label — text contrast is too low\nText contrast · 1\.4\.6 AAA\n[^\n]*Expected: 4\.5:1/
    );
    assert.match(
      aaaReport,
      /dots icon ×2 — graphic contrast is too low\n[^\n]*1\.4\.11 AA\n[^\n]*Expected: 3:1/
    );
    // Run same checks again keeps the AAA standard.
    await panel.getByRole('button', { name: /Run same checks? again/i }).click();
    await panel
      .getByText('WCAG 2.2 AAA text contrast · 2 automatic checks', { exact: true })
      .waitFor();
    ui = await popup();
    assert.equal(await ui('globalThis.contrastSettings.level'), 'AAA');
    assert.equal(
      await ui('[...document.querySelectorAll("#auditChoices input")].some(b=>b.value==="theme")'),
      false,
      'The Windows theme comparison is not a choosable check'
    );
    // Night sky: save a normal baseline, add a control, then compare under forced
    // colors. The comparison opens in the shared panel as its own page state.
    await configure(ui, { contrastLevel: 'AA' });
    await ui('document.querySelector("#nightSky > summary").click()');
    await ui('document.getElementById("baseline").click()');
    const waitFor = async (expression, what) => {
      for (const until = Date.now() + 8000; Date.now() < until; ) {
        if (await ui(expression)) return;
        await new Promise(done => setTimeout(done, 50));
      }
      throw new Error(
        what + ': ' + (await ui('document.getElementById("themeStatus").textContent'))
      );
    };
    await waitFor(
      '/Saved normal baseline: \\d+ controls/.test(el("baselineInfo").textContent)',
      'Baseline saved'
    );
    await ui('document.getElementById("compare").click()');
    await waitFor(
      'el("themeStatus").textContent.includes("Apply Windows Night sky first")',
      'Compare refuses normal colors'
    );
    await page.evaluate(() => {
      const added = document.createElement('button');
      added.id = 'addedLater';
      added.textContent = 'Added later';
      document.body.append(added);
    });
    await page.emulateMedia({ forcedColors: 'active' });
    await ui('document.getElementById("compare").click()');
    await panel
      .getByText(/Windows theme comparison: measured in forced colors/)
      .waitFor({ timeout: 20000 });
    assert.match(
      await panel.innerText(),
      /Default state \(Night sky\)/,
      'The comparison is its own page state'
    );
    items = await auditItems();
    assert.equal(items.state.pageState, 'Default state (Night sky)');
    assert.deepEqual(
      items.state.checks.map(check => check.id),
      ['text', 'graphic', 'theme']
    );
    assert.match(named(items, 'Added later').text, /Review needed — New or renamed control/);
    assert.match(named(items, 'Search').text, /Pass — Matched control/);
    // While Night sky is on, the popup stays on the comparison state.
    ui = await popup();
    assert.equal(await ui('el("pageState").value'), 'Default state (Night sky)');
    await ui('window.close()').catch(() => {});
    // With the theme off again, it returns to the normal state and says so.
    await page.emulateMedia({ forcedColors: 'none' });
    await page.evaluate(() => document.getElementById('addedLater').remove());
    ui = await popup();
    assert.equal(await ui('el("pageState").value'), 'Default state');
    assert.match(
      await ui('el("auditStatus").textContent'),
      /Windows contrast themes are off, so the page state is back to “Default state”\. Night sky results stay under “Default state \(Night sky\)”\./
    );
    assert.deepEqual(
      await ui('[...el("knownStates").options].map(o=>o.value)'),
      ['Default state', 'Default state (Night sky)'],
      'The comparison stays available as its own state'
    );
    await ui('document.querySelector("#nightSky > summary").click()');
    assert.equal(await ui('el("removeBaseline").checkVisibility()'), true);
    await ui('el("removeBaseline").click()');
    await waitFor('el("removeBaseline").hidden && !el("baseline").disabled', 'Baseline removed');
    assert.equal(
      await ui(
        'chrome.storage.local.get("normal-" + tab.url).then(stored => Object.keys(stored).length)'
      ),
      0
    );
    assert.equal(await ui('el("openResults").hidden'), false);
    await ui('window.close()').catch(() => {});
    // A read-only article with body copy and a diagram. No table or controls.
    const articleUrl = 'http://localhost/article';
    await page.route(articleUrl, r =>
      r.fulfill({
        contentType: 'text/html',
        body: `<!doctype html>
      <style>body{background:white;color:#777}svg{display:block}</style>
      <h1>Trail guide</h1><p>The dotted line marks the walking track.</p>
      <svg width="80" height="36" aria-label="Trail diagram"><rect x="10" y="8" width="22" height="18" fill="#777"/></svg>`
      })
    );
    await page.goto(articleUrl);
    ui = await popup();
    assert.equal(await ui('document.title'), 'Page accessibility checks');
    await ui('document.querySelector("#manual summary").click()');
    await ui('document.getElementById("capture").onclick()');
    assert.ok(
      await ui('!document.getElementById("selection").hidden'),
      await ui('document.getElementById("status").textContent')
    );
    const mark = await page.locator('rect').boundingBox();
    const viewport = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    const bitmap = await ui('({w:canvas.width,h:canvas.height})');
    const px = Math.floor(((mark.x + 10) * bitmap.w) / viewport.w),
      py = Math.floor(((mark.y + 8) * bitmap.h) / viewport.h);
    async function clickPixel(x, y) {
      await ui(
        `(()=>{const rect=canvas.getBoundingClientRect();canvas.dispatchEvent(new MouseEvent('click',{clientX:rect.left+(${x}+.5)*rect.width/canvas.width,clientY:rect.top+(${y}+.5)*rect.height/canvas.height}));})()`
      );
    }
    await clickPixel(px, py);
    const crop = await ui('region');
    await clickPixel((px - crop.x) * 5 + 2, (py - crop.y) * 5 + 2);
    const outside = Math.ceil(((mark.x + mark.width + 4) * bitmap.w) / viewport.w);
    await clickPixel((outside - crop.x) * 5 + 2, (py - crop.y) * 5 + 2);
    assert.equal(await ui('el("foreground").value+" "+el("background").value'), '#777777 #FFFFFF');
    async function choose(id, value) {
      await ui(
        `(()=>{const e=el(${JSON.stringify(id)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event(e.tagName==="SELECT"?"change":"input"));})()`
      );
    }
    await choose('label', 'Trail key');
    await choose('kind', 'graphic');
    assert.match(await ui('el("pairResult").textContent'), /Pass · 4\.478:1 · Required 3:1/);
    await ui('el("saveMeasurement").onclick()');
    for (const [level, kind, expected] of [
      ['AA', 'normal', 'Fail'],
      ['AA', 'large', 'Pass'],
      ['AAA', 'large', 'Fail'],
      ['AAA', 'normal', 'Fail']
    ]) {
      await choose('manualLevel', level);
      await choose('kind', kind);
      await choose('foreground', '#777');
      await choose('background', 'fff');
      await choose('label', 'Trail key');
      assert.ok((await ui('el("pairResult").textContent')).startsWith(expected));
      await ui('el("saveMeasurement").onclick()');
    }
    assert.equal(await ui('el("results").children.length'), 5);
    assert.equal(
      await ui('globalThis.contrastSettings.level'),
      'AA',
      'Switching the standard for a measurement leaves the Settings standard alone'
    );
    await choose('foreground', 'invalid');
    await choose('background', 'fff');
    assert.ok(await ui('el("saveMeasurement").disabled'));
    await ui(
      'el("copyFilter").value="fail";navigator.clipboard.writeText=async t=>{globalThis.copied=t};el("copy").onclick()'
    );
    const manualReport = await ui('globalThis.copied');
    assert.match(manualReport, /3 matching results/);
    assert.match(manualReport, /Normal text.*required 7:1, WCAG 2.2 AAA, SC 1.4.6/);
    assert.doesNotMatch(manualReport, /Meaningful graphic/);
    await configure(ui, { contrastLevel: 'AAA' });
    assert.equal(await ui('el("manualLevel").value'), 'AAA', 'A Settings change resets it');
    await ui('el("scan").onclick()');
    await panel.waitFor();
    items = await auditItems();
    assert.match(
      item(items, 'Heading · Trail guide').text,
      /Fail — [^\n]*4\.478:1[^\n]*Expected: 4\.5:1/
    );
    assert.match(
      item(items, 'Paragraph · The dotted line marks the walking track.').text,
      /Fail — [^\n]*Expected: 7:1/
    );
    assert.match(
      item(items, 'Graphic · Trail diagram').text,
      /Pass — [^\n]*4\.478:1[^\n]*Expected: 3:1/
    );
    ui = await popup();
    assert.equal(await ui('el("results").children.length'), 5);
    // Same-origin CSS image with a transparent auxiliary layer, followed by
    // an ordinary label overlapping a painted backdrop in the real popup scan.
    const tileUrl = 'http://localhost/tile-check';
    await page.route(tileUrl, r =>
      r.fulfill({
        contentType: 'text/html',
        body: `<style>
      body{background:#f6f6ef}.tile{display:block;width:10px;height:10px;background-image:url('/triangle.svg'),linear-gradient(transparent,transparent);background-size:10px auto}
      section{position:relative}.backing{position:absolute;inset:0;background:#eee}section span{position:relative;color:#333}
      </style><a href="#" aria-label="Vote"><i class="tile"></i></a><section><div class="backing"><b></b></div><span>Visible score</span></section><section><div class="backing" style="background:repeating-linear-gradient(to right,#fff 0 2px,#333 2px 4px)"></div><span>Mixed surface</span></section>`
      })
    );
    await page.route('**/triangle.svg', r =>
      r.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path fill="#999" d="M2 27L16 2l14 25z"/></svg>'
      })
    );
    await page.goto(tileUrl);
    ui = await popup();
    await ui('document.getElementById("scan").click()');
    await panel.waitFor();
    items = await auditItems();
    assert.match(named(items, 'Vote').text, /2\.625:1[^\n]*Expected: 3:1/);
    assert.match(
      named(items, 'Visible score').text,
      /verified rendered backdrop[^\n]*#333333 on #eeeeee/
    );
    assert.equal(named(items, 'Mixed surface').status, 'Review needed');
    assert.equal(
      await page.evaluate(() =>
        [...CSS.highlights.keys()].some(k => k.startsWith('contrast-sample-'))
      ),
      false
    );
    const imageUrl = 'http://localhost/image-pixels';
    await page.route(imageUrl, route =>
      route.fulfill({
        contentType: 'text/html',
        body: `
      <style>body{background:white}img{width:32px;height:32px;border-radius:50%}section{margin-top:1200px}.partial{position:relative;display:inline-block}.partial:after{content:'';position:absolute;right:0;top:0;width:9px;height:32px;background:#357}
      .stack{position:relative;display:inline-block;width:32px;height:32px}.stack a,.stack i{position:absolute;inset:0}.stack i{left:24px;background:#777}.translucent img{opacity:.5}.covered{position:relative;display:inline-block}.covered:after{content:"";position:absolute;inset:6px;background:blue}</style>
      <section><a href="#label"><img style="width:0" src="http://assets.test/Zero.svg">Visible category label</a><span class="stack"><a aria-label="Background artwork" href="#base"><img src="http://assets.test/Textured.svg"></a><a aria-label="Clear over pattern" href="#clear"><img src="http://assets.test/Glass.svg"></a><i></i></span> ${[
        'Strong',
        'Faint',
        'Mixed',
        'Covered',
        'Partial',
        'Translucent',
        'Textured',
        'Soft ramp',
        'Glass'
      ]
        .map(
          name =>
            '<a href="#" class="' +
            (name === 'Covered'
              ? 'covered'
              : ['Partial', 'Textured', 'Soft ramp', 'Glass'].includes(name)
                ? 'partial'
                : name === 'Translucent'
                  ? 'translucent'
                  : '') +
            '" aria-label="' +
            name +
            '"><img src="http://assets.test/' +
            name +
            '.svg"></a>'
        )
        .join(' ')}</section>`
      })
    );
    await page.route('http://assets.test/*.svg', route => {
      const url = route.request().url(),
        fill = url.includes('Faint') ? '#aaa' : '#222';
      if (url.includes('Textured') || url.includes('Soft%20ramp') || url.includes('Glass')) {
        let shapes = '';
        if (url.includes('Textured')) {
          for (let y = 0; y < 32; y++) {
            const paints = y % 2 ? ['#333333', '#c9c9c9'] : ['#353535', '#cbcbcb'];
            for (const [side, fill] of paints.entries())
              shapes +=
                '<rect x="' +
                16 * side +
                '" y="' +
                y +
                '" width="16" height="1" fill="' +
                fill +
                '"/>';
          }
        } else if (url.includes('Soft%20ramp')) {
          shapes =
            '<defs><linearGradient id="r"><stop stop-color="#aaa"/><stop offset="1" stop-color="#bbb"/></linearGradient></defs><rect width="32" height="32" fill="url(#r)"/>';
        }
        return route.fulfill({
          contentType: 'image/svg+xml',
          body:
            '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32">' + shapes + '</svg>'
        });
      }
      return route.fulfill({
        contentType: 'image/svg+xml',
        body:
          '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="white"/><rect x="7" y="7" width="18" height="18" fill="' +
          fill +
          '"/>' +
          (url.includes('Mixed') ? '<rect x="12" y="12" width="8" height="8" fill="red"/>' : '') +
          '</svg>'
      });
    });
    await page.goto(imageUrl);
    ui = await popup();
    await ui('document.getElementById("scan").click()');
    await panel.waitFor({ timeout: 60000 }).catch(async error => {
      throw new Error(error.message + '; popup: ' + (await ui('document.body.innerText')));
    });
    items = await auditItems();
    const row = name => named(items, name);
    assert.equal(row('Visible category label').status, 'Pass');
    assert.doesNotMatch(row('Visible category label').text, /Image icon|Screenshot image/);
    assert.match(row('Strong').text, /Pass — Screenshot image interior · Current: 15\.910:1/);
    assert.match(
      row('Faint').text,
      /Review needed — Screenshot image interior · Current: 2\.323:1/
    );
    assert.match(
      row('Partial').text,
      /Review needed — Screenshot local image edge · Current: 15\.910:1/
    );
    // Chrome's compositor rounds the half-opacity edge one shade differently
    // on Linux and macOS. Check the exact WCAG ratio for the reported shade.
    const translucent = row('Translucent').text;
    const edgeColor = translucent.includes('#8f8f8f') ? '#8f8f8f' : '#909090';
    const edgeRatio = edgeColor === '#8f8f8f' ? '3.234' : '3.193';
    assert.ok(
      [edgeColor + ' on #ffffff', '#ffffff on ' + edgeColor].some(pair =>
        translucent.includes(
          'Review needed — Screenshot local image edge · Current: ' +
            edgeRatio +
            ':1 (' +
            pair +
            ')'
        )
      ),
      translucent
    );
    assert.match(
      row('Textured').text,
      /Review needed — Screenshot exposed image edge · Current: [0-9.]+:1/
    );
    assert.match(
      row('Soft ramp').text,
      /Screenshot comparison: at most [12]\.[0-9]{3}:1 among [0-9]+ changed pixels/
    );
    assert.doesNotMatch(
      row('Clear over pattern').text,
      /Screenshot (?:exposed image edge|local image edge|comparison: at most|image interior)/
    );
    assert.doesNotMatch(
      row('Glass').text,
      /Screenshot exposed image edge|Screenshot comparison: at most/
    );
    assert.doesNotMatch(row('Mixed').text, /Screenshot local image edge/);
    for (const name of ['Mixed', 'Covered'])
      assert.doesNotMatch(row(name).text, /Screenshot image interior/);
    assert.equal(await page.evaluate(() => scrollY), 0);
    console.log(
      'Article popup: captured diagram pixels, named repeated measurements, AA/AAA text and graphics, invalid color handling, persistence and filtered copy passed.'
    );
    console.log(
      'Scan contrast in the shared panel: anchored results, keyboard dismissal, Exempt filter, report, persistent AA/AAA thresholds with rerun, icon threshold, and Night sky comparison as its own page state, returning to the normal state when themes are off, passed.'
    );
    console.log(
      'Extracted extension passed activeTab popup scan, SVG foreground on captured backdrop, scroll clipping, Copy report and identical on/off findings.'
    );
  } finally {
    await browser?.close();
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const stopped = new Promise(resolve => chrome.once('exit', resolve));
      chrome.kill();
      await stopped;
    }
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
