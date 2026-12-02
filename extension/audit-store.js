// Keeps each page's audit results, manual records and drafts in
// chrome.storage.session so they survive a reload or a return to the same URL.
// Session storage stays in memory and is cleared when Chrome quits. Only the
// toolbar popup and the service worker read or write it; page scripts never do.
// Callers: audit-worker.js (after a scan) and audit-popup.js (restore, manual
// records and page state changes).
globalThis.auditStore = (() => {
  const prefix = 'audit:';
  const keep = 20;

  async function snapshot(target, url) {
    const [frame] = await chrome.scripting.executeScript({
      target,
      func: url => (location.href === url ? globalThis.wcagAudit?.snapshot() : null),
      args: [url]
    });
    return frame?.result || null;
  }

  // Drop the oldest pages beyond the limit, or all other pages when space runs out.
  async function prune(current, limit) {
    const all = await chrome.storage.session.get(null);
    const others = Object.entries(all)
      .filter(([key]) => key.startsWith(prefix) && key !== current)
      .sort(([, a], [, b]) => String(b.savedAt).localeCompare(String(a.savedAt)));
    const remove = others.slice(Math.max(0, limit - 1)).map(([key]) => key);
    if (remove.length) await chrome.storage.session.remove(remove);
  }

  async function save(target, url) {
    const data = await snapshot(target, url);
    if (!data) return;
    data.savedAt = new Date().toISOString();
    const key = prefix + url;
    try {
      await chrome.storage.session.set({ [key]: data });
    } catch {
      await prune(key, 1);
      try {
        await chrome.storage.session.set({ [key]: data });
      } catch {
        throw new Error(
          'These results are too large to keep after a reload. Copy the report before you reload or leave the page.'
        );
      }
    }
    await prune(key, keep);
  }

  async function load(url) {
    const key = prefix + url;
    const { [key]: data } = await chrome.storage.session.get(key);
    return data?.url === url ? data : null;
  }

  async function remove(url) {
    await chrome.storage.session.remove(prefix + url);
  }

  return { save, load, remove };
})();
