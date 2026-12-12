// Captures the Chrome Web Store screenshots from the real extension on the W3C
// "Before and After" demonstration page and composes each one at 1280 x 800.
// Usage: node scripts/store-screenshots.cjs [output directory]
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser, openPageToolbar, until } = require('./agent-browser.cjs');

const demo = 'https://www.w3.org/WAI/demos/bad/before/home.html';
const frame = { width: 1280, height: 800, band: 104, inset: 40 };
const view = { width: frame.width - 2 * frame.inset, height: frame.height - frame.band - 24 };
const state = 'Home page';

// Screenshot an extension popup through its own CDP target.
async function popupShot(session, popupUrl) {
  const { targetInfos } = await session.send('Target.getTargets', { filter: [{}] });
  const target = targetInfos.find(t => t.url === popupUrl);
  if (!target) throw new Error('Popup not open');
  const { sessionId } = await session.send('Target.attachToTarget', {
    targetId: target.targetId,
    flatten: false
  });
  const id = 1;
  const data = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Popup screenshot timed out')), 10000);
    function receive(event) {
      if (event.sessionId !== sessionId) return;
      const message = JSON.parse(event.message);
      if (message.id !== id) return;
      clearTimeout(timer);
      session.off('Target.receivedMessageFromTarget', receive);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result.data);
    }
    session.on('Target.receivedMessageFromTarget', receive);
    session.send('Target.sendMessageToTarget', {
      sessionId,
      message: JSON.stringify({ id, method: 'Page.captureScreenshot', params: { format: 'png' } })
    });
  });
  await session.send('Target.detachFromTarget', { sessionId }).catch(() => {});
  return 'data:image/png;base64,' + data;
}

async function closePopup(session, popupUrl) {
  const { targetInfos } = await session.send('Target.getTargets', { filter: [{}] });
  const target = targetInfos.find(t => t.url === popupUrl);
  if (target) await session.send('Target.closeTarget', { targetId: target.targetId });
}

const escapeHtml = text =>
  text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Lay out a caption band above a browser-sized view, with an optional popup
// image placed where Chrome opens it below the toolbar.
function composition({ caption, page, popup, body }) {
  const content = body
    ? body
    : `<img class="page" src="${page}">${popup ? `<img class="popup" src="${popup}">` : ''}`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><style>
    *{box-sizing:border-box}
    html,body{margin:0;width:${frame.width}px;height:${frame.height}px;overflow:hidden}
    body{background:#1c1c1e;font-family:system-ui,"Segoe UI",sans-serif;color:#fff}
    h1{margin:0;height:${frame.band}px;display:flex;align-items:center;padding:0 ${frame.inset}px;font-size:34px;font-weight:700;letter-spacing:-.02em}
    .view{position:absolute;left:${frame.inset}px;top:${frame.band}px;width:${view.width}px;height:${view.height}px;border-radius:10px;overflow:hidden;background:#fff;box-shadow:0 10px 30px #0008}
    .page{display:block;width:${view.width}px;height:${view.height}px}
    .popup{position:absolute;top:0;right:24px;border-radius:0 0 8px 8px;box-shadow:0 8px 28px #0006,0 0 0 1px #0002}
  </style><h1>${escapeHtml(caption)}</h1><div class="view">${content}</div></html>`;
}

async function compose(browser, html, file) {
  const page = await browser.contexts()[0].newPage();
  await page.setViewportSize({ width: frame.width, height: frame.height });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: file });
  await page.close();
  console.log(file);
}

async function main() {
  const output = path.resolve(process.argv[2] || 'store/screenshots');
  fs.mkdirSync(output, { recursive: true });
  await withBrowser(async (browser, extension) => {
    const context = browser.contexts()[0];
    const page = context.pages()[0];
    // Size the real window rather than emulating a viewport, so that Chrome's
    // own tab capture (used by the contrast tools) matches what is shown.
    const cdp = await context.newCDPSession(page);
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    for (let attempt = 0; attempt < 3; attempt++) {
      const inner = await page.evaluate(() => [innerWidth, innerHeight]);
      if (inner[0] === view.width && inner[1] === view.height) break;
      const { bounds } = await cdp.send('Browser.getWindowBounds', { windowId });
      await cdp.send('Browser.setWindowBounds', {
        windowId,
        bounds: {
          width: bounds.width + view.width - inner[0],
          height: bounds.height + view.height - inner[1]
        }
      });
      await page.waitForTimeout(200);
    }
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: 'https://www.w3.org'
    });
    await page.goto(demo, { waitUntil: 'networkidle' });
    const session = await browser.newBrowserCDPSession();
    const { extensions } = await session.send('Extensions.getExtensions');
    const popupUrl =
      'chrome-extension://' + extensions.find(e => e.path === extension).id + '/checker.html';
    const shot = file => path.join(output, file);
    const pageShot = async () =>
      'data:image/png;base64,' + (await page.screenshot()).toString('base64');

    // 1. Run every automatic check, then show the failures on the page.
    let popup = await openPageToolbar(session, extension, page);
    await popup.evaluate(`(() => {
      const field = document.getElementById('pageState');
      field.value = ${JSON.stringify(state)};
      field.dispatchEvent(new Event('change', {bubbles:true}));
    })()`);
    await popup.click('automaticTab');
    await popup.click('scanAll');
    await popup.closed(180000);
    const host = page.locator('[data-wcag-audit-ui]');
    await host.waitFor();
    await host.locator('#statusFilters button[data-status="issues"]').click();
    await host.locator('#statusFilters').evaluate(el => el.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(500);
    await compose(
      browser,
      composition({
        caption: 'Match numbered boxes to findings in the results list',
        page: await pageShot()
      }),
      shot('1-results.png')
    );

    // 2. Open a numbered result beside its element, choosing a badge clear of the panel.
    const badges = host.locator('.finding-box button.badge');
    let badge;
    for (let i = 0; i < (await badges.count()); i++) {
      const box = await badges.nth(i).boundingBox();
      if (box && box.x < view.width - 520 && box.y > 120 && box.y < view.height - 260) {
        badge = badges.nth(i);
        break;
      }
    }
    if (!badge) throw new Error('No numbered badge clear of the results panel');
    await badge.focus();
    await page.keyboard.press('Enter');
    await host.getByRole('dialog').waitFor();
    await page.waitForTimeout(300);
    await compose(
      browser,
      composition({ caption: 'Read the evidence beside the element', page: await pageShot() }),
      shot('2-evidence.png')
    );
    await page.keyboard.press('Escape');

    // The detailed export supplies the measurement for shot 4. Show the
    // prioritised developer export, including a complete task, in shot 5.
    async function copyReport(name, expected) {
      await host.getByRole('button', { name: 'Copy report', exact: true }).click();
      await host.getByRole('menuitem', { name, exact: true }).click();
      return until(async () => {
        const value = await page.evaluate(() => navigator.clipboard.readText());
        return value.includes(demo) && value.includes(expected) && value.replace(/\r\n/g, '\n');
      }, name);
    }
    const report = await copyReport('Detailed audit', 'CONFIRMED FAILURES');
    const developer = await copyReport('Developer report', 'developer tasks');

    // Close the results so the popup shots show the page itself.
    await host.locator('#close').click();
    await page.waitForTimeout(300);

    // 3. Manual checklist with a recorded verdict.
    popup = await openPageToolbar(session, extension, page);
    await popup.click('manualTab');
    await popup.wait(
      '!!document.querySelector("#manualChecklist input[type=checkbox]")',
      'manual list'
    );
    await popup.evaluate(`(() => {
      const group = document.querySelector('#manualChecklist details');
      group.open = true;
      group.querySelector('input[type=checkbox]').click();
      document.querySelector('#manualChecklist .manual-start button:not(:disabled)').click();
    })()`);
    await popup.wait('!!document.querySelector("#manualChecklist textarea")', 'manual question');
    await popup.evaluate(`(() => {
      const note = document.querySelector('#manualChecklist textarea');
      note.value = 'The heading image and navigation images have no text alternative, so their content is lost to screen reader users.';
      note.dispatchEvent(new Event('input', {bubbles:true}));
      const fail = Array.from(document.querySelectorAll('#manualChecklist input[type=radio]'))
        .find(r => /fail/i.test(r.labels[0]?.textContent || r.value)) || document.querySelector('#manualChecklist input[type=radio]');
      fail.click();
    })()`);
    await compose(
      browser,
      composition({
        caption: 'Record the tests automation cannot do',
        page: await pageShot(),
        popup: await popupShot(session, popupUrl)
      }),
      shot('3-manual.png')
    );
    await closePopup(session, popupUrl);

    // 4. Sample the first failing text pair in the report from a capture of the page.
    const [, name, fg, bg] =
      /^Text · (.+?) — text contrast is too low\n[^\n]*\nText · Current: [\d.]+:1 \((#[0-9a-f]{6}) on (#[0-9a-f]{6})\)/m.exec(
        report
      );
    const pixels = await page.evaluate(
      async ({ name, fg, bg, image }) => {
        const el = Array.from(document.querySelectorAll('b, a, span, p, td')).find(
          n => n.textContent.trim() === name && n.checkVisibility()
        );
        const r = el.getBoundingClientRect();
        const img = new Image();
        img.src = image;
        await img.decode();
        const canvas = new OffscreenCanvas(img.width, img.height);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
        const find = target => {
          for (let y = Math.floor(r.top); y < r.bottom; y++)
            for (let x = Math.floor(r.left); x < r.right; x++) {
              const d = ctx.getImageData(x, y, 1, 1).data;
              if (target.every((v, i) => v === d[i])) return { x, y };
            }
        };
        return { fg: find(rgb(fg)), bg: find(rgb(bg)) };
      },
      { name, fg, bg, image: await pageShot() }
    );
    if (!pixels.fg || !pixels.bg) throw new Error('Could not locate the sampled colours');
    popup = await openPageToolbar(session, extension, page);
    await popup.evaluate(`(() => {
      for (const el of [document.querySelector('#contrastTools'), document.querySelector('#manual')]) el.open = true;
      document.getElementById('label').value = ${JSON.stringify(name)};
      document.getElementById('capture').click();
    })()`);
    await popup.wait('!document.querySelector("#selection").hidden', 'capture');
    const sample = ({ x, y }) =>
      popup.evaluate(`(() => {
        const set = (id, v) => { const f = document.getElementById(id); f.value = v; f.dispatchEvent(new Event('input', {bubbles:true})); f.dispatchEvent(new Event('change', {bubbles:true})); };
        set('pixelX', ${x}); set('pixelY', ${y});
        document.getElementById('magnifyPixel').click();
        document.getElementById('samplePixel').click();
      })()`);
    await sample(pixels.fg);
    await sample(pixels.bg);
    await popup.wait('/:1/.test(document.getElementById("pairResult").textContent)', 'ratio');
    await popup.evaluate(`document.getElementById('pairResult').scrollIntoView({block:'center'})`);
    await compose(
      browser,
      composition({
        caption: 'Measure contrast from the rendered page',
        page: await pageShot(),
        popup: await popupShot(session, popupUrl)
      }),
      shot('4-contrast.png')
    );
    await closePopup(session, popupUrl);

    // 5. Show the header and first task without cutting off the next task.
    const excerpt = developer.split('\n\n').slice(0, 2).join('\n\n');
    if (!excerpt.includes('Verify:')) throw new Error('First task lacks a verification step');
    const body = `<pre style="margin:0;height:100%;padding:28px;font:16px/1.45 ui-monospace,Menlo,monospace;color:#1c1c1e;white-space:pre-wrap;overflow-wrap:anywhere;overflow:hidden">${escapeHtml(excerpt)}</pre>`;
    await compose(
      browser,
      composition({ caption: 'Copy a report developers can act on', body }),
      shot('5-report.png')
    );
  });
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
