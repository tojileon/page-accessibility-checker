// The scan outlives the toolbar popup. Pin each injection to the original
// document, including captures and reruns initiated by the results panel.
importScripts('capture.js', 'audit-checks.js', 'inject-scan.js', 'audit-store.js');

async function runAudit(tab, documentId, url, name, ids, level = 'AA', mode = 'auto', expected) {
  const target = { tabId: tab.id, documentIds: [documentId] };
  async function call(method, ...args) {
    const [frame] = await chrome.scripting.executeScript({
      target,
      func: async (url, method, args) => {
        if (location.href !== url) return { error: 'The page changed. Reopen the extension.' };
        try {
          return { ok: true, value: await globalThis.wcagAudit[method](...args) };
        } catch (error) {
          return { error: error.message };
        }
      },
      args: [url, method, args]
    });
    if (!frame?.result?.ok)
      throw new Error(frame?.result?.error || 'The page could not be checked.');
    return frame.result.value;
  }
  if (!Array.isArray(ids) || !ids.length || !ids.every(id => wcagChecks.some(c => c.id === id)))
    throw new Error('Select a check to run.');
  if (!['AA', 'AAA'].includes(level)) throw new Error('Choose WCAG AA or AAA.');
  // Windows theme comparison measures the same controls as the normal baseline
  // saved for this URL, under an active forced-colors theme such as Night sky.
  const compare = ids.includes('theme');
  let baseline;
  if (compare) {
    const key = 'normal-' + url;
    baseline = (await chrome.storage.local.get(key))[key];
    if (!baseline?.rows) throw new Error('Save a normal baseline for this URL first.');
    const [frame] = await chrome.scripting.executeScript({
      target,
      func: () => matchMedia('(forced-colors: active)').matches
    });
    if (frame?.result !== true)
      throw new Error('Apply Windows Night sky first. Forced colors are inactive.');
  }
  const { reuseIdenticalChecks = true } = await chrome.storage.local.get('reuseIdenticalChecks');
  const run = await call(
    'begin',
    ids,
    name,
    level,
    reuseIdenticalChecks !== false,
    compare ? 'page' : mode,
    expected
  );
  ids = run.ids;
  name = run.name;
  const contrast = ids.filter(id => id === 'text' || id === 'graphic');
  const measured = compare ? [...contrast, 'theme'] : contrast;
  if (measured.length) {
    try {
      await chrome.scripting.executeScript({
        target,
        files: [
          'comparison.js',
          'reports.js',
          ...(await scriptGroup('rendered')),
          'svg-ink.js',
          'reuse.js'
        ]
      });
      const notes = [];
      if (compare) notes.push('Windows theme comparison: controls and their icons only.');
      else if (!run.scoped && contrast.includes('graphic'))
        notes.push(
          ...(await captureImageTiles(tab, target).catch(error => [
            captureNote('Image tile capture failed', error)
          ]))
        );
      const shot = await withCaptureWindow(tab, () =>
        captureScanViewport(tab, target, !compare)
      ).catch(error => {
        notes.push(captureNote('Viewport capture skipped', error));
        return null;
      });
      if (shot) notes.push(...shot.notes);
      await chrome.scripting.executeScript({
        target,
        func: (shot, reuse, ids, notes, level, saved) => {
          globalThis.pageContrast ??= {};
          globalThis.pageContrast.scanInput ??= {};
          Object.assign(globalThis.pageContrast.scanInput, {
            options: {
              mode: saved ? 'compare' : 'scan',
              saved: saved || undefined,
              reuse,
              level,
              auditChecks: ids
            },
            image: shot?.data,
            backdrop: shot?.backdrop,
            captureNotes: notes
          });
        },
        // Comparison verdicts go to wcagAudit.theme; contrast verdicts to the contrast ids.
        args: [shot || null, reuseIdenticalChecks, contrast, notes, level, baseline?.rows || null]
      });
      const [frame] = await injectContrastScan(target);
      if (frame?.result !== true) throw new Error('Contrast measurement did not finish.');
    } catch (error) {
      await call('incomplete', measured, error.message);
    }
  }
  const semantic = ids.filter(id => !measured.includes(id));
  if (semantic.length) {
    try {
      await chrome.scripting.executeScript({
        target,
        files: [
          'vendor/axe.min.js',
          'audit-axe.js',
          'audit-controls.js',
          'audit-fields.js',
          'audit-structure.js',
          'audit-focus.js'
        ]
      });
      await call('semantic', semantic);
    } catch (error) {
      await call('incomplete', semantic, 'Accessibility rules could not finish: ' + error.message);
    }
  }
  await call('finish', ids, name);
  // Keep the results for a reload or a return to this URL in this browser session.
  await auditStore
    .save(target, url)
    .catch(error => call('unsaved', name, error.message).catch(() => {}));
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!['wcag:run', 'wcag:delayed', 'wcag:rerun', 'wcag:saveReview'].includes(message?.type))
    return;
  async function handle() {
    const fromPopup = sender.url === chrome.runtime.getURL('checker.html');
    if (message.type === 'wcag:run' ? !fromPopup : !sender.tab || sender.frameId !== 0)
      throw new Error('Open the extension on the page to scan.');
    const tab = await chrome.tabs.get(fromPopup ? message.tabId : sender.tab.id);
    if (!tab.active || tab.url !== message.url)
      throw new Error('The active page changed. Reopen the extension.');
    const documentId = fromPopup ? message.documentId : sender.documentId;
    if (typeof documentId !== 'string' || typeof message.name !== 'string')
      throw new Error('Reopen this page.');
    await navigator.locks.request('wcag-scan-' + tab.id, { ifAvailable: true }, async lock => {
      if (!lock) throw new Error('Another scan is running on this page.');
      if (message.type === 'wcag:saveReview') {
        await auditStore.save({ tabId: tab.id, documentIds: [documentId] }, message.url);
        return;
      }
      const mode =
        message.type === 'wcag:delayed'
          ? 'overlay'
          : message.type === 'wcag:run'
            ? 'auto'
            : !message.surface
              ? 'page'
              : message.surface.kind === 'Dialog'
                ? 'auto'
                : 'overlay';
      await runAudit(
        tab,
        documentId,
        message.url,
        message.name,
        message.ids,
        message.level,
        mode,
        message.surface
      );
    });
  }
  handle().then(
    () => reply({ ok: true }),
    error => reply({ ok: false, error: error.message })
  );
  return true;
});
