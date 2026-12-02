// One live region for the whole popup. The visible message areas stay beside
// their controls without their own live role, so a screen reader hears only the
// newest message instead of several regions announcing at once.
(() => {
  const announcer = document.getElementById('announcer');
  const sources = [
    'auditStatus',
    'agentPromptStatus',
    'status',
    'baselineInfo',
    'themeStatus',
    'instruction',
    'pairResult'
  ]
    .map(id => document.getElementById(id))
    .filter(Boolean);
  let pending = 0;
  const observer = new MutationObserver(records => {
    // Announce the last message written in this batch. Writing the same text
    // again, such as a second "Measurement saved.", is announced again.
    let text = '';
    for (const record of records) {
      const source = sources.find(candidate => candidate.contains(record.target));
      const current = source?.textContent.trim();
      if (current) text = current;
    }
    if (!text) return;
    clearTimeout(pending);
    if (announcer.textContent !== text) {
      announcer.textContent = text;
      return;
    }
    announcer.textContent = '';
    pending = setTimeout(() => {
      announcer.textContent = text;
    }, 50);
  });
  for (const source of sources)
    observer.observe(source, { childList: true, characterData: true, subtree: true });
})();
