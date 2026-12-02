// Render the retained contrast results in the scanned document's isolated world.
globalThis.pageContrast ??= {};
globalThis.pageContrast.showResults = function ({
  items,
  lines,
  frames,
  controlCount,
  mode,
  level,
  hasViewportCapture,
  captureNotes = [],
  reuseChecks,
  reusedControls,
  reusedImages,
  reusedColorPairs
}) {
  const language = globalThis.wcagLanguage;
  const profile =
    'WCAG 2.2 ' +
    level +
    (mode === 'compare' ? ' · Control and icon contrast' : ' · Page contrast');
  function writeParts(element, parts) {
    if (language) language.render(element, parts);
    else
      element.textContent = parts
        .map(part => (typeof part === 'string' ? part : part.text))
        .join('');
  }

  const iconGroups = new Map();
  for (const item of items) {
    for (const check of item.iconChecks || []) {
      if (!iconGroups.has(check.iconKey)) iconGroups.set(check.iconKey, []);
      iconGroups
        .get(check.iconKey)
        .push({ n: check.sourceNode, details: check.line, status: check.status, owner: item });
    }
  }
  const repeatedIcons = Array.from(iconGroups.values()).filter(group => group.length > 1);
  // Groups affect the overlay only. Every original control stays in the report.
  let groupIcons = reuseChecks && mode === 'scan';
  const returnFocus = document.activeElement;
  const host = document.createElement('div');
  host.lang = 'en';
  host.style.cssText =
    'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important';
  document.documentElement.append(host);
  globalThis.pageContrast ??= {};
  globalThis.pageContrast.overlay = host;
  const root = host.attachShadow({ mode: 'open' });
  globalThis.pageContrast?.createResultsPanel(root);
  const panel = root.querySelector('aside');
  root.querySelector('#scopeCount').textContent =
    mode === 'compare'
      ? items.length + ' comparison results'
      : controlCount + ' controls · ' + (items.length - controlCount) + ' content items';
  const reuseSummary = document.createElement('div');
  reuseSummary.id = 'reuseSummary';
  reuseSummary.dataset.controls = String(reusedControls);
  reuseSummary.dataset.images = String(reusedImages);
  reuseSummary.dataset.pairs = String(reusedColorPairs);
  reuseSummary.textContent = reuseChecks
    ? 'Reused checks: ' +
      reusedControls +
      ' whole controls, ' +
      reusedImages +
      ' image analyses, ' +
      reusedColorPairs +
      ' color pairs.'
    : 'Identical-check reuse is off.';
  const settings = root.querySelector('#settings');
  const findings = root.querySelector('#findings');
  const totals = new Map();
  for (const item of items) totals.set(item.status, (totals.get(item.status) || 0) + 1);
  const breakdown = Array.from(totals, ([status, count]) => count + ' ' + status).join(' · ');
  root.querySelector('#profile').textContent = profile;
  settings.append(reuseSummary);
  const filters = root.querySelector('#statusFilters');
  const issuesFilter = 'Fail + Review needed';
  let selectedStatus = 'All';
  function matchesStatus(status, filter = selectedStatus) {
    if (filter === issuesFilter) return status === 'Fail' || status === 'Review needed';
    return filter === 'All' || status === filter;
  }
  function filterFindings(status) {
    selectedStatus = status;
    closeCard();
    for (const row of findings.children) row.hidden = !matchesStatus(row.dataset.status);
    for (const marker of iconMarks) marker.filterOccurrences();
    root.querySelector('#empty').hidden = Boolean(
      findings.querySelector(':scope > :not([hidden])')
    );
    for (const button of filters.children)
      button.setAttribute('aria-pressed', String(button.dataset.status === status));
    position();
  }
  for (const status of ['All', issuesFilter, 'Fail', 'Review needed', 'Pass', 'Exempt']) {
    let count = 0;
    for (const [itemStatus, total] of totals) if (matchesStatus(itemStatus, status)) count += total;
    if (!count && status !== 'All' && status !== issuesFilter) continue;
    const button = document.createElement('button');
    button.dataset.status = status;
    button.textContent = status + ' ' + count;
    button.setAttribute('aria-pressed', String(status === 'All'));
    button.onclick = () => filterFindings(status);
    filters.append(button);
  }
  root.querySelector('#empty').hidden = items.length > 0;
  const reasons = new Map();
  for (const item of items)
    if (item.status === 'Review needed') {
      for (const part of item.reviewParts || []) reasons.set(part, (reasons.get(part) || 0) + 1);
    }
  const reasonText = Array.from(reasons)
    .sort((a, b) => b[1] - a[1])
    .map(([part, count]) => part + ' (' + count + ')')
    .join(', ');
  if (reasonText) {
    const details = document.createElement('details'),
      title = document.createElement('summary'),
      body = document.createElement('p');
    title.textContent = 'Why items need review';
    body.textContent =
      'Items with each unresolved check. An item can appear in several counts. ' + reasonText;
    details.append(title, body);
    settings.append(details);
  }
  const groupToggle = document.createElement('button');
  groupToggle.textContent = 'Show all control boxes';
  if (repeatedIcons.length && groupIcons) settings.prepend(groupToggle);
  const groupInfo = document.createElement('div');
  if (repeatedIcons.length && groupIcons) {
    groupInfo.textContent =
      repeatedIcons.length +
      ' repeated icon groups · ' +
      repeatedIcons.reduce((v, g) => v + g.length, 0) +
      ' occurrences';
    settings.append(groupInfo);
  }
  function decodeName(file) {
    try {
      return decodeURIComponent(file)
        .replace(/\.(svg|png|gif|webp|jpe?g)(?:\.\w+)?$/i, '')
        .replace(/[_-]+/g, ' ');
    } catch {
      return 'Image';
    }
  }
  const iconName = n => {
    if (n.alt || n.title) return n.alt || n.title;
    const file = (n.currentSrc || '').split(/[?#]/)[0].split('/').pop();
    return file && file.length < 100 && !n.src.startsWith('data:') ? decodeName(file) : 'Image';
  };
  const groupLines = groupIcons
    ? repeatedIcons.map(
        group =>
          iconName(group[0].n) +
          ' ×' +
          group.length +
          ' | ' +
          group.map(o => o.owner.title.split('.')[0]).join(', ')
      )
    : [];
  const summaryText = [
    'Page Contrast Checker ' + (globalThis.chrome?.runtime?.getManifest?.().version || 'scan'),
    profile,
    root.querySelector('#scopeCount').textContent,
    breakdown,
    reasonText && 'Unresolved checks in Review needed items (counts can overlap): ' + reasonText,
    reuseSummary.textContent,
    groupInfo.textContent,
    ...groupLines,
    (matchMedia('(forced-colors: active)').matches ? 'Forced colors active' : 'Normal colors') +
      ' · ' +
      (hasViewportCapture ? 'Viewport capture available' : 'Source analysis only'),
    ...captureNotes.map(note => 'Capture note: ' + note)
  ]
    .filter(Boolean)
    .join('\n');
  globalThis.pageContrast ??= {};
  globalThis.pageContrast.scanSummary = summaryText;
  const reports = globalThis.pageContrast?.reports,
    copyFilter = document.createElement('select');
  const feedback = root.querySelector('#copyFeedback');
  if (reports) {
    const label = document.createElement('label');
    label.append('Results to copy ', copyFilter);
    reports.setup(copyFilter);
    panel.querySelector('footer').prepend(label);
    copyFilter.onchange = () => {
      feedback.textContent = '';
    };
  }
  const copyResults = root.querySelector('#copy');
  function showCopyFeedback(message) {
    feedback.textContent = message;
    if (root.activeElement === copyResults && panel.scrollHeight > panel.clientHeight)
      panel.scrollTop = panel.scrollHeight;
  }
  copyResults.onclick = async () => {
    const report = reports
      ? reports.format(summaryText, lines, [], copyFilter.value)
      : [summaryText, ...lines].join('\n\n');
    if (!report) {
      showCopyFeedback('No matching results to copy.');
      return;
    }
    try {
      await navigator.clipboard.writeText(report);
      showCopyFeedback('Copied.');
    } catch {
      showCopyFeedback('Use Copy results in the toolbar.');
    }
  };
  function titleParts(v) {
    if (!v.nameParts) return [v.title];
    const number = v.title.match(/^\d+\. /)?.[0];
    return number ? [number, ...v.nameParts] : v.nameParts;
  }
  // Created before the rows; it is appended after the panel, so the DOM order is unchanged.
  const resultCard = globalThis.pageContrast.createResultCard({
    host,
    root,
    panel,
    writeParts,
    titleParts,
    position: () => position(),
    close
  });
  const { closeCard, escapeCard, outsideCard, exposePageFocus, stopFrameFocus } = resultCard;
  const marks = globalThis.pageContrast.createResultMarks({
    items,
    language,
    writeParts,
    repeatedIcons,
    groupIcons,
    host,
    root,
    panel,
    findings,
    matchesStatus,
    groupToggle,
    groupInfo,
    iconName,
    titleParts,
    resultCard
  });
  const { attachOverlay, position, iconMarks } = marks;
  for (const v of items) {
    const box = document.createElement('details'),
      summary = document.createElement('summary'),
      info = document.createElement('p');
    const name = document.createElement('span'),
      state = document.createElement('span'),
      separator = document.createElement('span');
    name.className = 'name';
    writeParts(name, titleParts(v));
    state.className = 'state';
    state.dataset.status = v.status;
    state.textContent = v.status;
    separator.className = 'sr';
    separator.textContent = ' · ';
    summary.append(name, separator, state);
    info.textContent = v.details;
    box.append(summary, info);
    if (!v.n) {
      box.className = 'missing';
      box.dataset.status = v.status;
      findings.append(box);
      continue;
    }
    const row = document.createElement('div');
    row.className = 'finding';
    row.dataset.status = v.status;
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = true;
    const checkLabel = document.createElement('label');
    check.id = 'box-' + marks.nextLocationId();
    checkLabel.htmlFor = check.id;
    checkLabel.className = 'sr';
    writeParts(checkLabel, ['Show box for ', ...titleParts(v)]);
    check.title = 'Show box';
    v.check = check;
    v.box = box;
    check.onchange = position;
    row.append(check, checkLabel, box);
    findings.append(row);
    attachOverlay(v, v.title.split('.')[0] + ' ' + v.status, box, summary);
  }
  marks.init();
  position();
  frames.forEach(win => win.addEventListener('scroll', position, true));
  window.addEventListener('scroll', position, true);
  window.addEventListener('resize', position);
  function close() {
    stopFrameFocus();
    document.removeEventListener('focusin', exposePageFocus, true);
    window.removeEventListener('keydown', escapeCard, true);
    window.removeEventListener('pointerdown', outsideCard, true);
    frames.forEach(win => {
      try {
        win.removeEventListener('scroll', position, true);
      } catch {
        /* The frame navigated cross-origin; its listener went with the old document. */
      }
    });
    window.removeEventListener('scroll', position, true);
    window.removeEventListener('resize', position);
    const ownedFocus = document.activeElement === host;
    host.remove();
    if (ownedFocus && returnFocus?.isConnected) returnFocus.focus?.({ preventScroll: true });
    delete globalThis.pageContrast?.overlay;
    delete globalThis.pageContrast?.cleanup;
  }
  globalThis.pageContrast ??= {};
  globalThis.pageContrast.cleanup = close;
  root.querySelector('#close').onclick = close;
  root.querySelector('#panelTitle').focus({ preventScroll: true });
};
