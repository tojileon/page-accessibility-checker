// Contrast settings, kept in chrome.storage.local. The popup (checker.js) and the
// service worker (audit-worker.js) read the same keys: contrastLevel ('AA' or
// 'AAA') and reuseIdenticalChecks (true unless turned off).
(async () => {
  const el = id => document.getElementById(id);
  const status = el('settingsStatus');
  const stored = await chrome.storage.local.get(['contrastLevel', 'reuseIdenticalChecks']);
  el('standard').value = stored.contrastLevel === 'AAA' ? 'AAA' : 'AA';
  el('reuse').checked = stored.reuseIdenticalChecks !== false;
  el('standard').disabled = el('reuse').disabled = false;
  async function save(values, message) {
    try {
      await chrome.storage.local.set(values);
      status.textContent = message;
    } catch {
      status.textContent = 'Could not save this setting. Try again.';
    }
  }
  el('standard').onchange = () =>
    save(
      { contrastLevel: el('standard').value },
      'Contrast standard set to WCAG 2.2 ' + el('standard').value + '.'
    );
  el('reuse').onchange = () =>
    save(
      { reuseIdenticalChecks: el('reuse').checked },
      el('reuse').checked ? 'Reuse turned on.' : 'Reuse turned off.'
    );
})();
