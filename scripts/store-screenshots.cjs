// Generate five Chrome Web Store images from an isolated, local demo.
// Usage: node scripts/store-screenshots.cjs [output directory]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser, openPageToolbar, until, scanDocument } = require('./agent-browser.cjs');
const demo = 'https://tickets.example/events';
const output = path.resolve(process.argv[2] || 'store/screenshots');
const dataUrl = buffer => 'data:image/png;base64,' + buffer.toString('base64');
const icon = dataUrl(
  fs.readFileSync(path.resolve(__dirname, '../extension/icons/checker-128.png'))
);

// Chrome tiles the toolbar popup when asked for a high-DPI capture. Render
// its live DOM at the original CSS width in a 2x viewport, preserving checked
// controls and focus. Reject a reflow before capturing through the verdict.
async function manualShot(browser, popup) {
  const snapshot = await popup.evaluate(`(()=>{
   const root=document.documentElement.cloneNode(true);
   root.querySelectorAll('script,link').forEach(n=>n.remove());
   const inputs=document.querySelectorAll('input');
   root.querySelectorAll('input').forEach((el,i)=>el.toggleAttribute('checked',inputs[i].checked));
   const end=document.querySelector('#manualChecklist input[type=radio]').closest('fieldset').getBoundingClientRect().bottom;
   return {html:root.outerHTML,width:innerWidth,height:innerHeight,end,headingFocused:document.activeElement.matches('#manualChecklist h2')};
 })()`);
  await popup.evaluate('window.close()').catch(() => {});
  await popup.closed(5000);
  const page = await browser.newPage({
    viewport: { width: snapshot.width, height: snapshot.height },
    deviceScaleFactor: 2
  });
  try {
    await page.setContent('<!doctype html>' + snapshot.html);
    await page.addStyleTag({ path: path.join(__dirname, '../extension/checker.css') });
    if (snapshot.headingFocused) await page.locator('#manualChecklist h2').focus();
    const radio = page.locator('#manualChecklist input[value=pass]');
    assert(await radio.isChecked());
    const bottom = await radio.evaluate(
      el => el.closest('fieldset').getBoundingClientRect().bottom
    );
    assert.equal(bottom, snapshot.end);
    return dataUrl(
      await page.screenshot({
        clip: { x: 0, y: 0, width: snapshot.width, height: Math.ceil(bottom) + 10 }
      })
    );
  } finally {
    await page.close();
  }
}

// Keep each capture at high resolution until the final layout. The extension
// itself supplies the UI, marker numbers, report, measurements and verdicts.
async function capture(browser, extension, { overviewOnly = false } = {}) {
  const ctx = browser.contexts()[0],
    page = ctx.pages()[0];
  page.setDefaultTimeout(8000);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(demo).origin
  });
  await page.route(demo, r =>
    r.fulfill({
      path: path.join(__dirname, 'store-demo.html'),
      contentType: 'text/html; charset=utf-8'
    })
  );
  await page.setViewportSize({ width: 1200, height: 766 });
  await page.goto(demo);
  const session = await browser.newBrowserCDPSession(),
    cdp = await ctx.newCDPSession(page);
  const toolbar = () => openPageToolbar(session, extension, page);
  const ui = page.locator('[data-wcag-audit-ui=results]');
  const results = ui.locator('aside');
  const scan = (state, ids) => scanDocument(toolbar, demo, state, ids);
  const snap = async locator => {
    await page.mouse.move(5, 5);
    await page.evaluate(
      () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    );
    const clip = await locator.boundingBox();
    assert(
      clip && clip.width && clip.height && clip.y >= 0 && clip.y + clip.height <= 767,
      'Capture out of view'
    );
    const image = await cdp.send('Page.captureScreenshot', {
      clip: { ...clip, scale: 2 },
      format: 'png'
    });
    return 'data:image/png;base64,' + image.data;
  };
  const shots = {};
  const first = await scan('Event details', []);
  const failures = first.results.findings.filter(f => f.status === 'fail');
  const pair = failures.find(f => f.check === 'text')?.contrast;
  assert(
    pair?.suggestedForeground && failures.some(f => f.rule === 'button-name'),
    JSON.stringify(failures)
  );
  shots.pair = pair;
  await ui.locator('#statusFilters button[data-status=fail]').click();
  await ui.locator('.finding-box .badge.fail').first().waitFor();
  assert.equal(first.results.checks.length, 23);
  assert.equal(failures.length, 2);
  assert.equal(await ui.locator('.finding-box .badge.fail:visible').count(), 2);

  shots.event = await snap(page.locator('main'));
  shots.results = await snap(results);
  if (overviewOnly) return shots;

  // Capture the actual menu, then read exactly what the developer action copied.
  await ui.locator('#copy').click();
  const menu = ui.getByRole('menu', { name: 'Copy report' });
  shots.menu = await snap(menu);
  await menu.getByRole('menuitem', { name: 'Developer report' }).click();
  const copied = await until(async () => {
    const s = await page.evaluate(() => navigator.clipboard.readText());
    return s.includes(demo) && s.includes('developer tasks') && s.replace(/\r/g, '');
  }, 'developer report');
  shots.task = copied.split('\n\n').find(t => t.includes('Button has no accessible name'));
  assert(shots.task?.includes('Verify:') && shots.task.includes('#save'));

  // Keep the measured pair and its real preview in view together.
  await ui.locator('#panelTitle').press('Home');
  assert.equal((await results.boundingBox()).x, 12);
  await ui.locator('#statusFilters button[data-status=all]').click();
  const row = ui.locator('.finding').filter({ hasText: 'text contrast is too low' }).first();
  await row.locator('summary').click();
  const tools = row.locator('.contrast-tools');
  await tools.getByRole('button', { name: 'Preview on page' }).click();
  await tools.evaluate(el => {
    const body = el.closest('#panelBody');
    const lead = el.parentElement.querySelector('p');
    body.scrollTop += lead.getBoundingClientRect().top - body.getBoundingClientRect().top - 10;
  });
  assert.equal(
    await page.locator('#date').evaluate(el => getComputedStyle(el).color),
    await page.evaluate(hex => {
      const span = document.createElement('span');
      span.style.color = hex;
      return span.style.color;
    }, pair.suggestedForeground.color)
  );
  shots.contrast = await snap(results);
  await ui.locator('#close').click();

  // The modal must be open before the toolbar runs. Confirm the page behind it
  // is absent from the actual findings, including the previous button issue.
  await page.locator('#book').click();
  const modal = await scan('Default state', []);
  assert.equal(modal.results.surface?.title, 'Book tickets');
  assert.equal(modal.results.checks.length, 20);
  assert.equal(modal.results.summary.fail, 1);
  assert.match(modal.text, /#seats/);
  assert.doesNotMatch(modal.text, /#save/);
  assert(modal.results.findings.some(f => f.rule === 'dialog-entry'));
  await ui.locator('.finding-box .badge.fail').first().waitFor();
  await ui.locator('#statusFilters button[data-status=fail]').click();
  await until(async () => (await results.boundingBox()).x === 12, 'restore left dock');
  shots.dialog = await snap(page.locator('dialog#booking'));
  shots.scope = await snap(results);
  await ui.locator('#close').click();
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state: 'hidden' });

  // Verify the keyboard path before marking the manual check.
  await page.locator('#save').focus();
  await page.keyboard.press('Tab');
  assert(await page.locator('#book').evaluate(el => el.matches(':focus')));
  await page.keyboard.press('Enter');
  for (const selector of [
    'dialog label select',
    '#seats',
    'footer button:first-child',
    'footer button:last-child'
  ]) {
    assert(await page.locator(selector).evaluate(el => el.matches(':focus')));
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Shift+Tab');
  assert(await page.locator('footer button:last-child').evaluate(el => el.matches(':focus')));
  await page.keyboard.press('Escape');
  assert(await page.locator('#book').evaluate(el => el.matches(':focus')));
  await page.keyboard.press('Shift+Tab');
  assert(await page.locator('#save').evaluate(el => el.matches(':focus')));
  const popup = await toolbar();
  await popup.click('manualTab');
  await popup.wait(
    '!!document.querySelector("#manualChecklist input[type=checkbox]")',
    'manual checklist'
  );
  await popup.evaluate(`(()=>{
   const label=Array.from(document.querySelectorAll('#manualChecklist label')).find(l=>l.textContent.includes('Focus order'));
   label.closest('details').open=true;
   label.querySelector('input').click();
   document.querySelector('#manualChecklist .manual-start button:not(:disabled)').click();
 })()`);
  await popup.wait('!!document.querySelector("#manualChecklist textarea")', 'manual question');
  await popup.evaluate(`(()=>{
   const pass=Array.from(document.querySelectorAll('#manualChecklist input[type=radio]')).find(r=>r.labels[0].textContent.trim()==='Pass');
   pass.click();
 })()`);
  shots.manual = await manualShot(browser, popup);
  return shots;
}
// The left and right columns are separate captures. Keep the actual panel
// chrome intact and put all editorial copy outside the product screenshots.
const styles = `
 *{box-sizing:border-box}
 html,body{margin:0;width:1280px;height:800px;overflow:hidden}
 body{font-family:system-ui,sans-serif;color:#191d36;background:linear-gradient(125deg,#fffaf2 0%,var(--paper) 57%,var(--tint));position:relative}
 .art{position:absolute;right:0;bottom:0;width:1280px;height:800px;pointer-events:none}
 .reverse .art{transform:scaleX(-1)}
 .brand{display:flex;align-items:center;gap:13px;font-size:24px;font-weight:680;letter-spacing:-.35px}
 .brand img{width:46px;height:46px}
 section{position:absolute;top:52px;left:64px;width:640px;bottom:54px}
 h1,p,h2,h3{margin:0}
 h1{margin-top:36px;font-size:70px;font-weight:720;letter-spacing:-.021em;line-height:1.01}
 section p{text-wrap:balance;margin-top:18px;font-size:26px;line-height:1.28;letter-spacing:-.2px;max-width:596px;color:#39394d;font-weight:475}
 .reverse section{left:626px;width:602px}
 .shot,article{box-shadow:0 24px 48px -15px #1916313d,0 5px 12px #1916310d,0 0 0 1px #19163112;display:block}
 .panel{position:absolute;right:68px;top:50%;transform:translateY(-50%);width:458px;border-radius:12px}
 .reverse .panel{left:68px}
 .example{position:absolute;bottom:0;left:0;width:552px;border-radius:21px}
 .booking h1{font-size:68px;margin-top:26px}
 .booking section p{margin-top:14px;max-width:545px}
 .booking .example{width:474px;border-radius:18px}
 .booking .panel{width:458px}
 .manual h1,.contrast h1,.report h1{margin-top:72px;font-size:78px}
 .manual .panel{width:468px;border-radius:18px}
 .manual section p{max-width:540px}
 .keys{display:flex;align-items:center;gap:24px;margin:96px 0 0 9px;transform:rotate(-6deg);width:max-content}
 kbd{display:flex;align-items:center;justify-content:center;gap:13px;width:202px;height:112px;border:2px solid #1c2342;border-radius:23px;background:#fff;font:610 36px system-ui;letter-spacing:-1px;box-shadow:0 11px #aebed4,0 13px 0 1px #1c2342,0 28px 32px -8px #26345655}
 kbd:last-child{background:#ff936f;box-shadow:0 11px #da6348,0 13px 0 1px #1c2342,0 28px 32px -8px #26345655}
 kbd svg{width:38px;height:38px}
 .keys span{font:500 48px system-ui}
 .contrast .panel{width:444px}
 .contrast h1{font-size:76px}
 .contrast section p{max-width:530px}
 .comparison{display:flex;gap:18px;margin-top:64px}
 .sample{background:white;border-radius:19px;padding:20px 24px;display:grid;gap:8px;width:245px}
 .sample strong{font-size:62px;line-height:1.06;letter-spacing:-2px;display:flex;align-items:center;justify-content:space-between}
 .sample i{display:block;width:52px;height:52px;background:currentColor;border-radius:50%}
 .sample small{font-size:18px;color:#45455a;font-weight:600}
 .sample b{font-size:29px;letter-spacing:-.7px;font-variant-numeric:tabular-nums}
 .report .menu{margin-top:46px;width:352px;border-radius:14px}
 .report h1{font-size:69px;margin-top:45px}
 .report section{width:525px}
 .report p{max-width:464px}
 article{width:630px;position:absolute;background:#fff;right:56px;top:50%;transform:translateY(-50%);border-radius:24px;padding:36px 40px}
 article header{display:flex;align-items:center;gap:12px;border-bottom:1px solid #dfdfeb;padding-bottom:22px;margin-bottom:26px;font-size:21px;font-weight:640}
 article header small{margin-left:auto;font-size:17px;color:#50546c;font-weight:500}
 article h2{font-size:34px;letter-spacing:-.6px;line-height:1.12;margin:12px 0}
 article h3{font-size:20px;letter-spacing:-.2px;margin:21px 0 4px}
 article p{font-size:20px;line-height:1.34;color:#363a51;letter-spacing:-.15px}
 article code{display:block;background:#f3f3f8;font:18px/1.35 ui-monospace,Menlo,monospace;padding:14px 16px;border-radius:9px;margin:18px 0}
 article b{font-size:17px;text-transform:uppercase;letter-spacing:1px;color:#aa2634}
`;
const escapeHtml = text =>
  text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Typeset a short excerpt from Copy report. Fail on copy changes instead of
// silently publishing an empty section or substituting a made-up diagnosis.
function excerpt(task) {
  const lines = task.split('\n');
  const line = prefix => {
    const match = lines.find(l => l.startsWith(prefix));
    assert(match, 'Missing ' + prefix);
    return escapeHtml(match.slice(prefix.length));
  };
  const [priority, problem] = lines[0].split(' · ').map(escapeHtml);
  return `<article><header><svg width="26" height="26" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linejoin="round"><path d="M5 2h9l5 5v15H5zM14 2v6h5M8 12h8M8 16h6"/></svg>Developer report<small>Excerpt</small></header>
 <b>${priority} · WCAG ${escapeHtml(lines[1])}</b><h2>${problem}</h2>
 <p>${escapeHtml(lines[2])}</p>
 <code>${line('Observed opening tag: ')}</code>
 <h3>Fix</h3><p>${line('Fix: ')}</p>
 <h3>Verify</h3><p>${line('Verify: ')}</p></article>`;
}
function layouts(s) {
  const sample = (title, color, ratio) =>
    `<div class="sample shot"><small>${title}</small><strong style="color:${color}">Aa<i></i></strong><b>${ratio}:1</b></div>`;
  return [
    {
      file: '1-results.png',
      type: 'results',
      colors: ['#ffe5d0', '#ffaf91', '#ff825f'],
      headline: 'Spot WCAG issues<br>on the page',
      copy: 'Match numbered markers to findings and see what to fix first.',
      extra: `<img class="example shot" src="${s.event}">`,
      panel: s.results
    },
    {
      file: '2-dialog.png',
      type: 'booking reverse',
      colors: ['#e7e4ff', '#b9b4ff', '#8575e7'],
      headline: 'Scan just the<br>open dialog',
      copy: 'Check labels and review focus without mixing in results from the page behind it.',
      extra: `<img class="example shot" src="${s.dialog}">`,
      panel: s.scope
    },
    {
      file: '3-manual.png',
      type: 'manual',
      colors: ['#d7efff', '#a5c9ff', '#5694ef'],
      headline: 'Test keyboard<br>navigation',
      copy: 'Follow the manual checks and record how focus moves through a task.',
      extra: `<div class="keys"><kbd><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M5 17 16 5l11 12h-6v10H11V17z"/></svg>Shift</kbd><span>+</span><kbd>Tab<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 16h20m-9-9 9 9-9 9M28 6v20"/></svg></kbd></div>`,
      panel: s.manual
    },
    {
      file: '4-contrast.png',
      type: 'contrast reverse',
      colors: ['#d5f4ec', '#8cdacf', '#21aea3'],
      headline: 'Preview a<br>contrast fix',
      copy: 'Try a suggested text colour and see how the contrast ratio changes.',
      extra: `<div class="comparison">${sample('Measured', s.pair.foreground, s.pair.ratio)}${sample('Suggested', s.pair.suggestedForeground.color, s.pair.suggestedForeground.ratio)}</div>`,
      panel: s.contrast
    },
    {
      file: '5-report.png',
      type: 'report',
      colors: ['#ffe5d0', '#ffaf91', '#ff825f'],
      headline: 'Share a fix with<br>your team',
      copy: 'Give developers the issue, its impact and steps to verify the fix.',
      extra: `<img class="menu shot" src="${s.menu}">`,
      article: excerpt(s.task)
    }
  ];
}
function composition({
  type,
  colors: [paper, tint, accent],
  headline,
  copy,
  extra,
  panel,
  article
}) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><style>${styles}</style>
 <body class="${type}" style="--paper:${paper};--tint:${tint}">
 <svg class="art" viewBox="0 0 1280 800" fill="none">
 <circle cx="1150" cy="775" r="532" stroke="${accent}" stroke-width="155" opacity=".38"/>
 <circle cx="1150" cy="775" r="365" fill="${accent}" opacity=".74"/>
 <circle cx="1150" cy="775" r="641" stroke="${accent}" stroke-width="2" opacity=".55"/>
 </svg>
 <section><div class="brand"><img src="${icon}">Page Accessibility Checker</div>
 <h1>${headline}</h1><p>${escapeHtml(copy)}</p>${extra}</section>
 ${article || `<img class="panel shot" src="${panel}">`}</body></html>`;
}
async function render(browser, shots) {
  const page = await browser.contexts()[0].newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  fs.mkdirSync(output, { recursive: true });
  for (const slide of layouts(shots)) {
    await page.setContent(composition(slide), { waitUntil: 'load' });
    const layout = await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map(img => img.decode()));
      const bounds = selector => document.querySelector(selector).getBoundingClientRect();
      const title = bounds('h1'),
        copy = bounds('section p'),
        extra = bounds('section > :last-child'),
        product = bounds('article,.panel');
      return {
        titleLines: Math.round(
          title.height / parseFloat(getComputedStyle(document.querySelector('h1')).lineHeight)
        ),
        gap: extra.top - copy.bottom,
        margin: Math.min(product.top, innerHeight - product.bottom, innerHeight - extra.bottom)
      };
    });
    console.log(slide.file, layout);
    assert(
      layout.gap >= 12 && layout.margin >= 25 && layout.titleLines === 2,
      'Check spacing on ' + slide.file
    );
    await page.screenshot({ path: path.join(output, slide.file) });
  }
  await page.close();
}
module.exports = { capture, icon };
if (require.main === module)
  withBrowser(async (browser, ext) => render(browser, await capture(browser, ext))).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
