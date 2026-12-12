// Runs in the inspected tab's isolated world. Re-injection must preserve a finding in progress.
(() => {
  if (globalThis.wcagPanel) return;

  const { node, button, watchFrameFocus, filterOptions, matchesStatus } = globalThis.wcagUi.dom;
  const { manualStatus, collect, manualLine, scanLines, format, data } = globalThis.wcagUi.report;
  let host, root, panel, compact, notice, previousFocus, selectedButton;
  let savedState, rerun, saveReview, selectionLabel, listeners;
  let openedURL, activeBadge, feedbackTimer;
  const activePreviews = new Map();

  function restorePreviewKey(key) {
    const entries = activePreviews.get(key);
    if (!entries) return;
    for (const { el, prop, value, priority } of entries) {
      if (!el?.isConnected) continue;
      if (value) el.style.setProperty(prop, value, priority);
      else el.style.removeProperty(prop);
    }
    activePreviews.delete(key);
  }

  function restoreAllPreviews() {
    for (const key of [...activePreviews.keys()]) restorePreviewKey(key);
  }

  function togglePreview(key, elements, prop, color) {
    if (activePreviews.has(key)) {
      restorePreviewKey(key);
      announce('Original page color restored.');
      return false;
    }
    const saved = [];
    for (const el of elements) {
      if (!el?.isConnected) continue;
      saved.push({
        el,
        prop,
        value: el.style.getPropertyValue(prop),
        priority: el.style.getPropertyPriority(prop)
      });
      el.style.setProperty(prop, color, 'important');
    }
    if (!saved.length) {
      announce('Element is no longer visible on the page.');
      return false;
    }
    activePreviews.set(key, saved);
    announce(`Previewing ${color} on ${saved.length} location${saved.length === 1 ? '' : 's'}.`);
    return true;
  }

  let stopFrameFocus, pageBoxes, view, tabOrderLayer, tabOrderFrame;

  function fallbackTabOrder() {
    const sel =
      'a[href],area[href],button,input:not([type=hidden]),select,textarea,summary,[tabindex],[contenteditable]:not([contenteditable=false])';
    const items = [...document.querySelectorAll(sel)].filter(
      el =>
        !el.closest('[data-wcag-audit-ui],[inert]') &&
        !el.matches(':disabled') &&
        (el.tabIndex >= 0 || (el.isContentEditable && !el.hasAttribute('tabindex'))) &&
        el.checkVisibility?.({ visibilityProperty: true })
    );
    return items
      .map((el, i) => ({ el, i, order: el.tabIndex > 0 ? el.tabIndex : 0 }))
      .sort((a, b) =>
        a.order > 0 && b.order > 0
          ? a.order - b.order || a.i - b.i
          : a.order > 0
            ? -1
            : b.order > 0
              ? 1
              : a.i - b.i
      )
      .map(item => item.el);
  }

  function clearTabOrder() {
    if (tabOrderFrame) cancelAnimationFrame(tabOrderFrame);
    tabOrderFrame = 0;
    tabOrderLayer?.remove();
    tabOrderLayer = null;
  }

  // The outline and tab order are live tools. A dismissed control has no
  // live contents, even when its saved report is available.
  function liveScope(surface) {
    if (!surface) return document;
    const surfaces = globalThis.wcagUi.surfaces;
    const candidate = surfaces.find(surface.kind === 'Dialog' ? 'auto' : 'overlay');
    return surfaces.same(surfaces.describe(candidate), surface) ? candidate : null;
  }
  function drawTabOrder() {
    tabOrderFrame = 0;
    if (!tabOrderLayer || !root) return;
    const scope = liveScope(savedState.surface);
    if (!scope) {
      tabOrderLayer.replaceChildren();
      return;
    }
    const controls = (
      globalThis.wcagFocus?.tabOrder?.(scope === document ? undefined : scope) ||
      fallbackTabOrder().filter(
        el => scope === document || globalThis.wcagUi.surfaces.contains(scope, el)
      )
    ).slice(0, 150);
    const points = [];
    const pills = [];
    controls.forEach((el, index) => {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return;
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return;
      const x = Math.max(12, Math.min(innerWidth - 12, r.left + 8));
      const y = Math.max(12, Math.min(innerHeight - 12, r.top + 8));
      points.push(`${Math.round(x)},${Math.round(y)}`);
      const pill = node('span', String(index + 1));
      pill.className = 'tab-order-pill';
      pill.style.left = `${x}px`;
      pill.style.top = `${y}px`;
      pills.push(pill);
    });
    tabOrderLayer.replaceChildren();
    if (points.length > 1) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      line.setAttribute('points', points.join(' '));
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', '#0066cc');
      line.setAttribute('stroke-width', '2');
      line.setAttribute('stroke-dasharray', '4 3');
      line.setAttribute('opacity', '0.75');
      svg.append(line);
      tabOrderLayer.append(svg);
    }
    tabOrderLayer.append(...pills);
  }

  function queueTabOrder() {
    if (tabOrderLayer && !tabOrderFrame) tabOrderFrame = requestAnimationFrame(drawTabOrder);
  }
  // Page boxes read the panel's current elements and can select a badge.
  const pageBoxState = {
    get host() {
      return host;
    },
    get root() {
      return root;
    },
    get panel() {
      return panel;
    },
    get compact() {
      return compact;
    },
    get activeBadge() {
      return activeBadge;
    },
    set activeBadge(badge) {
      activeBadge = badge;
    },
    closeBadgeCard: (...args) => closeBadgeCard(...args),
    displayEvidence: (...args) => view.displayEvidence(...args)
  };
  // The location view and the result rows read the panel's current state.
  const panelState = {
    get openedURL() {
      return openedURL;
    },
    get pageBoxes() {
      return pageBoxes;
    },
    get panel() {
      return panel;
    },
    set selectedButton(control) {
      selectedButton = control;
    },
    showResults: (...args) => showResults(...args),
    announce: (...args) => announce(...args),
    closeBadgeCard: (...args) => closeBadgeCard(...args),
    showLocation: (...args) => view.showLocation(...args),
    saveReview: () => saveReview?.(),
    issueActions(groups) {
      const actions = node('div');
      actions.className = 'ticket-actions';
      const checks = [...new Set(groups.map(g => g.check).filter(Boolean))];
      const selected = new Set(groups.flatMap(g => g.locations));
      function copyIssue(jira) {
        const report = data({
          ...savedState,
          comparison: null,
          scanCoverage: globalThis.wcagUi.report.coverageSets(savedState),
          scanLimits: savedState.checks.filter(
            c => globalThis.wcagUi.report.runStatus(c) !== 'complete'
          ).length,
          checks: checks.map(check => ({
            ...check,
            findings: check.findings.filter(f => selected.has(f))
          })),
          manual: groups.map(g => g.manualResult).filter(Boolean)
        });
        return copyContent(
          savedState,
          globalThis.wcagUi.tickets.developer(report, true, jira),
          jira ? 'Jira ticket' : 'Developer issue',
          jira ? 'Jira ticket copied.' : 'Issue copied.'
        );
      }
      actions.append(
        button('Copy issue', () => copyIssue(false)),
        button('Copy as Jira ticket', () => copyIssue(true))
      );
      if (rerun && checks.length) {
        const retest = button('Retest', async () => {
          const current = savedState;
          if (retest.getAttribute('aria-disabled') === 'true') return;
          retest.setAttribute('aria-disabled', 'true');
          announce('Retesting this issue.');
          try {
            const ids = current.selection?.includes('theme')
              ? current.selection
              : checks.map(c => c.id);
            const next = await rerun(ids, checks[0].level);
            if (next?.checks) open(next, rerun, saveReview);
          } catch (error) {
            announce('Could not retest. ' + error.message);
          } finally {
            retest.removeAttribute('aria-disabled');
          }
        });
        actions.append(retest);
      }
      return actions;
    },
    togglePreview: (...args) => togglePreview(...args)
  };
  const rows = globalThis.wcagUi.addFindingRows(panelState);

  // The panel, row, filter and marker styles come from the contrast results shell.
  const css = `
    @media(min-width:481px) and (min-height:461px){aside{max-height:min(760px,88vh)}}
    #copy::after{content:"▾" / "";margin-inline-start:6px}
    #report-formats,#manual-copy{pointer-events:auto;position:fixed;background:var(--surface);color:var(--text);color-scheme:light dark;border:1px solid var(--border);border-radius:10px;box-shadow:0 8px 28px var(--shadow);font:14px/1.45 system-ui,"Segoe UI",sans-serif;overflow:auto;overflow-wrap:anywhere;overscroll-behavior:contain;max-height:calc(100dvh - 12px);max-width:calc(100vw - 12px)}
    #report-formats{inset:auto;margin:0;padding:6px;width:264px}
    #report-formats button{display:block;width:100%;text-align:left;border-color:transparent;font-weight:600;padding:8px;scroll-margin:6px}
    #report-formats button:hover,#report-formats button:focus{background:var(--sunken)}
    #report-formats button:focus-visible{outline-offset:-2px}
    #report-formats span{display:block;font-size:13px;font-weight:400}
    #manual-copy{width:540px;padding:16px}
    #manual-copy::backdrop{background:#0006}
    #manual-copy p{margin:8px 0 12px}
    #manual-copy textarea{height:min(34dvh,18em);min-height:4em;resize:vertical;padding:8px;font:13px/1.45 ui-monospace,monospace}
    #manual-copy div{display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:12px}
    #manual-copy button{min-height:36px;max-width:100%}
    .ticket-actions{display:flex;gap:5px;flex-wrap:wrap;margin:8px 0}
    .ticket-actions button,.copy-bar button{font-size:13px;padding:5px 8px}
    .ticket-actions textarea{min-height:3em}
    .ticket-actions label{width:100%}
    .ticket-actions button[aria-pressed=true]{color:var(--on-accent);background:var(--accent)}
    .priority{font-size:14px;margin:12px 0 4px;color:var(--text)}
    .coverage{margin:6px 0;font-size:13px}
    .coverage summary{padding:6px 0;font-weight:600}
    .compact{position:fixed;z-index:4;right:8px;bottom:8px;max-width:calc(100vw - 16px);max-height:48vh;overflow:auto;pointer-events:auto;background:var(--surface);color:var(--text);border:1px solid var(--frame);border-radius:6px;padding:8px;font:14px/1.45 system-ui,"Segoe UI",sans-serif;overflow-wrap:anywhere}
    .compact.at-top{bottom:auto;top:8px}
    .compact#localResult{right:auto;bottom:auto}
    .compact:not(#localResult) .local-head,.compact:not(#localResult) .local-evidence{display:none}
    .compact.from-box>.back,.compact:not(.from-box) .local-head button{display:none}
    .compact button,aside button,aside select,aside input[type=search]{max-width:100%}
    .panel-filters{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 9px}
    .panel-filters select,.panel-filters input[type=search]{flex:1 1 120px;min-width:0;font:inherit;font-size:13px;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:6px;padding:5px 8px;min-height:32px}
    .panel-filters input[type=search]::placeholder{color:var(--muted)}
    .contrast-tools{display:grid;gap:6px;margin:6px 0 8px;padding:8px;background:var(--sunken);border-radius:5px;font-size:13px}
    .contrast-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
    .swatch{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:4px;border:1px solid var(--border);flex:none;forced-color-adjust:none}
    .swatch i{display:block;width:10px;height:10px;border-radius:2px;forced-color-adjust:none}
    .contrast-tools button{font-size:12px;padding:3px 8px;min-height:28px}
    .contrast-tools button[aria-pressed=true]{background:var(--accent);color:var(--on-accent);border-color:var(--accent)}
    .tab-order-layer{position:fixed;inset:0;pointer-events:none;z-index:1}
    .tab-order-layer svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
    .tab-order-pill{position:absolute;min-width:22px;height:22px;padding:0 5px;border-radius:11px;background:#0066cc;color:#fff;border:2px solid #fff;box-shadow:0 1px 4px #0006;font:700 11px/18px system-ui;text-align:center;transform:translate(-50%,-50%);forced-color-adjust:none}
    @media(forced-colors:active){.tab-order-pill{background:Highlight;color:HighlightText;border-color:Canvas}}
    .tools button[aria-pressed=true]{background:var(--accent);color:var(--on-accent);border-color:var(--accent)}
    #pageOutline{margin:0 0 12px;border-bottom:1px solid var(--divider)}
    #pageOutline>summary{padding:8px 0;font-weight:600}
    .outline-body{padding-bottom:10px;display:grid;gap:6px;font-size:13px}
    .outline-list{list-style:none;margin:0;padding:0;display:grid;gap:4px}
    .outline-item button{width:100%;text-align:left;display:flex;align-items:baseline;gap:6px;font-size:13px;padding:4px 8px;min-height:30px}
    .outline-tag{font-size:11px;font-weight:700;padding:1px 5px;border-radius:4px;background:var(--sunken);color:var(--text);border:1px solid var(--frame);flex:none}
    .outline-skip{font-size:11px;font-weight:700;padding:1px 5px;border-radius:4px;background:var(--review-bg);color:var(--review);flex:none}
    #scopeCount{overflow-wrap:anywhere;margin:0 0 4px}.panel-head>div{min-width:0}
    .finding details,.unmarked details{min-width:0}.unmarked{border-bottom:1px solid var(--divider)}
    .aria-component{border-bottom:1px solid var(--divider);padding:6px 0;overflow-wrap:anywhere}
    .aria-component>summary{padding:6px 0}.aria-component>summary>span{display:block;color:var(--muted);font-size:13px}
    .aria-component>div{font-size:13px}.aria-component>div>p{margin:6px 0}
    .finding label{display:grid;gap:3px;font-size:13px}.finding select{width:100%}
    .finding .open-location{margin:4px 0 8px}.state[data-status="Not tested"]{background:var(--exempt-bg);color:var(--exempt)}.badge.untested,.badge.exempt{background:#e9edf0;color:#41535b}
    .outline.untested,.outline.exempt{--ink:#52636b}.finding-box:focus-within{z-index:1}
    .finding-box .badge{white-space:nowrap}
    .marker{pointer-events:none;cursor:default}.marker .badge{pointer-events:none;white-space:nowrap}
    :host([data-frame-focus]) .marker{display:none}
    .notice{font-size:13px;margin:8px 0 0;padding:8px;background:var(--sunken);border-radius:5px}
    .copy-bar .copy-scope{flex:1 0 100%;grid-column:1/-1;display:flex;align-items:center;gap:6px;font-size:13px;color:var(--text);cursor:pointer;min-height:24px}
    .copy-bar .copy-scope input{width:16px;height:16px;margin:0;flex:none;accent-color:var(--accent)}
    textarea{display:block;width:100%;min-height:7em;font:inherit;color:var(--text);background:var(--surface);border:1px solid var(--border);border-radius:6px}
  `;

  function announce(message) {
    if (!notice) return;
    clearTimeout(feedbackTimer);
    notice.textContent = message;
    const focused = root.activeElement;
    if (focused && notice.parentElement.contains(focused)) {
      // Reveal the feedback while keeping the active footer control in view at high zoom.
      const nearest = {
        block: 'nearest',
        inline: 'nearest',
        behavior: 'instant',
        container: 'nearest'
      };
      notice.scrollIntoView(nearest);
      focused.scrollIntoView(nearest);
    }
  }

  function closeBadgeCard(focus = false, returnTo = activeBadge) {
    if (!activeBadge) return;
    activeBadge.setAttribute('aria-expanded', 'false');
    activeBadge = null;
    compact.classList.remove('from-box');
    compact.hidden = true;
    view.hideMarker();
    if (focus) returnTo?.focus({ preventScroll: true });
  }

  function showResults(focus = true) {
    if (!host) return false;
    closeBadgeCard();
    view.hideMarker();
    pageBoxes?.layer.style.removeProperty('display');
    if (pageBoxes && !pageBoxes.layer.hidden) pageBoxes.refresh();
    compact.hidden = true;
    panel.hidden = false;
    if (focus) (selectedButton || root.querySelector('#panelTitle')).focus();
    return true;
  }

  async function copyContent(state, text, label, successMessage) {
    if (openedURL !== location.href) {
      announce('The page address changed. Scan the current page before copying its report.');
      return;
    }
    const owner = root;
    const current = () => owner === root && state === savedState && openedURL === location.href;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      if (current()) globalThis.wcagUi.copy.manualCopy(owner, label, text);
      return;
    }
    if (!current()) return;
    announce(successMessage);
    feedbackTimer = setTimeout(() => {
      notice.textContent = '';
    }, 4000);
  }

  function close(restoreFocus = true) {
    restoreAllPreviews();
    clearTabOrder();
    if (!host) return;
    view.hideMarker();
    pageBoxes?.stop();
    pageBoxes = null;
    clearTimeout(feedbackTimer);
    listeners.abort();
    stopFrameFocus?.();
    const focusWasInside = !!root.activeElement;
    host.remove();
    host = root = panel = compact = view = notice = selectionLabel = selectedButton = null;
    if (restoreFocus && focusWasInside && previousFocus?.isConnected)
      previousFocus.focus({ preventScroll: true });
  }

  function open(state, onRerun, onReview) {
    saveReview = onReview;
    const prior = root?.activeElement ? previousFocus : globalThis.wcagUi.surfaces.active();
    close(false);
    savedState = state;
    rerun = onRerun;
    openedURL = location.href;
    previousFocus = prior;
    host = node('div');
    host.setAttribute('data-wcag-audit-ui', 'results');
    host.lang = 'en';
    host.style.cssText =
      'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important;display:block!important;';
    root = host.attachShadow({ mode: 'open' });
    globalThis.pageContrast?.createResultsPanel(root);
    root.append(node('style', css));
    panel = root.querySelector('aside');
    panel.tabIndex = -1;
    root.querySelector('#panelTitle').textContent = 'Accessibility results';
    const dismiss = root.querySelector('#close');
    dismiss.setAttribute('aria-label', 'Close accessibility results');
    dismiss.onclick = () => close();
    const scrollArea = root.querySelector('#panelBody');
    scrollArea.classList.add('body');
    const pageHeading = root.querySelector('#scopeCount');
    // A long page title or state can wrap to many lines at high zoom. Keep
    // this context with the scrollable findings so the header leaves room to read.
    scrollArea.prepend(pageHeading);
    if (state.title) {
      const title = node('span', state.title);
      if (state.titleLanguage !== undefined) title.lang = state.titleLanguage;
      pageHeading.append(title);
    }
    if (state.title && state.pageState) pageHeading.append(' · ');
    if (state.pageState) pageHeading.append(state.pageState);
    const checks = state.checks || [];
    root.querySelector('#profile').textContent =
      (checks.some(check => check.level === 'AAA')
        ? 'WCAG 2.2 AAA text contrast'
        : 'WCAG 2.2 A/AA') +
      ' · ' +
      checks.length +
      ' automatic check' +
      (checks.length === 1 ? '' : 's');
    const recentIds = new Set((state.selection || []).filter(id => checks.some(c => c.id === id)));
    const hasEarlierChecks = recentIds.size > 0 && checks.some(c => !recentIds.has(c.id));
    const recentChecks = checks.filter(c => recentIds.has(c.id));
    const recentLabel =
      recentChecks.length <= 2
        ? recentChecks.map(c => c.label).join(', ')
        : `${recentChecks.length} checks`;
    const restored = checks.filter(check => check.restored);
    const notices = [];
    if (state.surface) notices.push(globalThis.wcagUi.report.surfaceLabel(state));
    if (hasEarlierChecks)
      notices.push(
        `Showing the most recent run (${recentLabel}). Switch the check filter to All checks to view earlier checks kept in this state.`
      );
    if (restored.length)
      notices.push(
        'Saved before the page reloaded: ' +
          restored.map(check => check.label).join(', ') +
          '. Run ' +
          (restored.length === 1 ? 'it' : 'them') +
          ' again to check the current page. Boxes appear only where the same element is still found.'
      );
    if (checks.some(check => check.id === 'theme'))
      notices.push(
        'Windows theme comparison: measured in forced colors against the normal baseline saved for this page. Text and icon contrast here cover controls only.'
      );
    if (state.saveNote) notices.push(state.saveNote);
    root.querySelector('#profile').after(
      ...notices.map(text => {
        const notice = node('p', text);
        notice.className = 'notice';
        return notice;
      })
    );
    const report = globalThis.wcagUi.report;
    const coverage = node('details');
    coverage.className = 'coverage';
    const stats = report.coverageSets(state);
    coverage.append(
      node('summary', 'WCAG coverage · ' + stats.noEvidence.length + ' criteria without evidence'),
      node('p', report.scope(state)),
      node('p', report.coverage(state).join('\n'))
    );
    root.querySelector('#profile').after(coverage);
    if (state.comparison?.length) {
      const details = node('details');
      details.className = 'coverage';
      const verified = state.comparison.filter(r => r.outcome === 'Verified pass').length;
      details.append(
        node(
          'summary',
          'Retest · ' +
            verified +
            ' verified passes · ' +
            (state.comparison.length - verified) +
            ' other results'
        )
      );
      for (const line of globalThis.wcagUi.tickets.comparisonLines(state.comparison))
        details.append(node('p', line));
      coverage.before(details);
    }
    const ruleGroups = collect(state, true);
    const manual = state.manual || [];
    for (const result of manual.filter(r => manualStatus(r) === 'fail')) {
      ruleGroups.push({
        finding: { status: 'fail', title: result.label, criterion: result.criterion },
        locations: [],
        manualResult: result
      });
    }
    const priority = ['high', 'medium', 'review', 'untested', 'pass', 'exempt'];
    const labels = [
      'Fix first',
      'Fix next',
      'Review manually',
      'Could not test',
      'Passing observations',
      'Exempt'
    ];
    for (const g of ruleGroups)
      g.rank = g.manualResult
        ? 0
        : priority.indexOf(
            globalThis.wcagUi.tickets.priority(
              { ...g.finding, check: g.check.id },
              g.locations.length
            )
          );
    ruleGroups.sort((a, b) => a.rank - b.rank);
    const components = globalThis.wcagUi.components;
    const sections = components.sections(ruleGroups);
    const groups = sections.flatMap(section => section.groups);
    groups.forEach((group, i) => {
      group.number = i + 1;
      group.checked = group.finding.status !== 'pass';
      group.visible = true;
    });
    pageBoxes = globalThis.wcagUi.addPageBoxes(pageBoxState, groups);
    const findings = root.querySelector('#findings');
    const bands = new Map();
    for (const section of sections) {
      const first = section.groups[0];
      const rank = first.rank;
      if (!bands.has(rank)) {
        const heading = node('h3', labels[rank]);
        heading.className = 'priority';
        findings.append(heading);
        bands.set(rank, { heading, items: [] });
      }
      bands.get(rank).items.push(...section.groups);
      const parent = section.component ? rows.drawComponent(section) : findings;
      for (const group of section.groups) {
        group.row = rows.drawFinding(group);
        parent.append(group.row);
      }
      if (section.component) {
        section.update();
        findings.append(parent);
      }
    }
    const filters = root.querySelector('#statusFilters');
    const empty = root.querySelector('#empty');
    let activeStatus = 'all';
    let activeCheck = hasEarlierChecks ? 'recent' : 'all';
    let searchTerm = '';
    const statusChips = [];
    let copyScope, copyFilteredInput;

    function isFiltered() {
      return activeStatus !== 'all' || activeCheck !== 'all' || searchTerm.trim() !== '';
    }

    function syncCopyScope() {
      if (!copyScope || !copyFilteredInput) return;
      const filtered = isFiltered();
      copyScope.hidden = !filtered;
      if (!filtered) copyFilteredInput.checked = false;
    }

    function activeCheckLabel() {
      if (activeCheck === 'all') return 'All checks';
      if (activeCheck === 'recent') return `Most recent run (${recentLabel})`;
      if (activeCheck === 'manual') return 'Manual checks';
      return checks.find(c => c.id === activeCheck)?.label || activeCheck;
    }

    function filterDescription() {
      const parts = [];
      if (activeStatus !== 'all')
        parts.push(`Status: ${filterOptions[activeStatus] || activeStatus}`);
      if (activeCheck !== 'all') parts.push(`Check: ${activeCheckLabel()}`);
      const trimmed = searchTerm.trim();
      if (trimmed) parts.push(`Search: "${trimmed}"`);
      return parts.join(' · ');
    }

    function buildFilteredState() {
      const visibleGroups = groups.filter(g => g.visible);
      const visibleFindings = new Set(
        visibleGroups.flatMap(g => (g.manualResult ? [] : g.locations))
      );
      const visibleManual = new Set(visibleGroups.map(g => g.manualResult).filter(Boolean));
      const trimmed = searchTerm.trim();
      const narrowedByFinding = activeStatus !== 'all' || Boolean(trimmed);
      const scopedChecks =
        activeCheck === 'manual'
          ? []
          : checks
              .filter(c =>
                activeCheck === 'all'
                  ? true
                  : activeCheck === 'recent'
                    ? recentIds.has(c.id)
                    : c.id === activeCheck
              )
              .map(check => {
                const matched = (check.findings || []).filter(f => visibleFindings.has(f));
                if (narrowedByFinding && !matched.length) return null;
                return {
                  ...check,
                  findings: matched,
                  originalRun: report.runStatus(check),
                  originalPassed:
                    check.passed ?? check.findings.filter(f => f.status === 'pass').length,
                  ...(narrowedByFinding
                    ? { passed: matched.filter(f => f.status === 'pass').length }
                    : {})
                };
              })
              .filter(Boolean);
      const scopedManual =
        !narrowedByFinding && (activeCheck === 'all' || activeCheck === 'manual')
          ? manual
          : manual.filter(r => visibleManual.has(r));
      const includeStatuses =
        activeStatus === 'pass' || activeStatus === 'exempt' ? [activeStatus] : [];
      const description = filterDescription();
      return {
        ...state,
        checks: scopedChecks,
        manual: scopedManual,
        scanLimits: checks.filter(c => report.runStatus(c) !== 'complete').length,
        scanSummary: {
          checks: checks.length,
          incomplete: checks.filter(c => report.runStatus(c) !== 'complete').map(c => c.id),
          untested: ruleGroups.filter(g => g.finding.status === 'untested').length
        },
        scanCoverage: report.coverageSets(state),
        filter: {
          description,
          includeStatuses,
          meta: {
            status: activeStatus,
            statusLabel: filterOptions[activeStatus] || activeStatus,
            check: activeCheck,
            checkLabel: activeCheckLabel(),
            ...(trimmed ? { search: trimmed } : {}),
            description
          }
        }
      };
    }

    function searchBlob(group) {
      if (group.searchText !== undefined) return group.searchText;
      const f = group.finding;
      const parts = [
        f.title,
        globalThis.wcagUi.tickets.advice({ ...f, check: group.check?.id }).problem,
        f.rule,
        f.criterion,
        f.evidence,
        ...(f.component
          ? [
              components.heading(f.component),
              ...components.lines(components.issues([group])[0]).map(([, value]) => value)
            ]
          : []),
        group.check?.label,
        group.check?.id,
        ...(group.locations || []).flatMap(loc => [loc.label, loc.selector, loc.evidence])
      ];
      group.searchText = parts.filter(Boolean).join(' ').toLowerCase();
      return group.searchText;
    }

    function matchesCheck(group) {
      if (activeCheck === 'all') return true;
      if (activeCheck === 'recent') return Boolean(group.check && recentIds.has(group.check.id));
      if (activeCheck === 'manual') return Boolean(group.manualResult);
      return group.check?.id === activeCheck;
    }

    function applyFilters() {
      const needle = searchTerm.trim().toLowerCase();
      const inScope = groups.filter(matchesCheck);
      for (const { value, name, chip } of statusChips) {
        const count = inScope.filter(group => matchesStatus(value, group.finding.status)).length;
        chip.textContent = name + ' ' + count;
      }
      let visibleCount = 0;
      for (const group of groups) {
        const statusOk = matchesStatus(activeStatus, group.finding.status);
        const checkOk = matchesCheck(group);
        const searchOk = !needle || searchBlob(group).includes(needle);
        group.visible = statusOk && checkOk && searchOk;
        group.row.hidden = !group.visible;
        if (group.visible) visibleCount++;
      }
      for (const { heading, items } of bands.values()) heading.hidden = !items.some(g => g.visible);
      empty.hidden = visibleCount > 0;
      for (const section of sections) section.update?.();
      pageBoxes.update(activeStatus);
      syncCopyScope();
    }

    for (const [value, name] of Object.entries(filterOptions)) {
      const count = groups.filter(group => matchesStatus(value, group.finding.status)).length;
      if (value === 'exempt' && !count) continue;
      const chip = button(name + ' ' + count, () => {
        activeStatus = value;
        if (value === 'pass')
          for (const g of groups)
            if (g.finding.status === 'pass' && g.checkbox && !g.touched) {
              g.checked = g.checkbox.checked = true;
            }
        for (const control of filters.children)
          control.setAttribute('aria-pressed', String(control === chip));
        applyFilters();
      });
      chip.dataset.status = value;
      chip.setAttribute('aria-pressed', String(value === 'all'));
      filters.append(chip);
      statusChips.push({ value, name, chip });
    }

    if (groups.length > 1 || hasEarlierChecks) {
      const filterRow = node('div');
      filterRow.className = 'panel-filters';
      const distinctChecks = new Map();
      for (const group of groups) {
        if (group.manualResult) distinctChecks.set('manual', 'Manual checks');
        else if (group.check) distinctChecks.set(group.check.id, group.check.label);
      }
      if (distinctChecks.size > 1 || hasEarlierChecks) {
        const select = node('select');
        select.id = 'checkFilter';
        select.setAttribute('aria-label', 'Filter findings by check');
        if (hasEarlierChecks) select.add(new Option(`Most recent run (${recentLabel})`, 'recent'));
        select.add(new Option('All checks', 'all'));
        for (const [id, label] of distinctChecks) select.add(new Option(label, id));
        select.value = activeCheck;
        select.onchange = () => {
          activeCheck = select.value;
          applyFilters();
        };
        filterRow.append(select);
      }
      if (groups.length > 1) {
        const search = node('input');
        search.type = 'search';
        search.id = 'findingSearch';
        search.placeholder = 'Search findings…';
        search.setAttribute('aria-label', 'Search findings');
        search.oninput = () => {
          searchTerm = search.value;
          applyFilters();
        };
        filterRow.append(search);
      }
      if (filterRow.childElementCount) filters.after(filterRow);
    }
    if (hasEarlierChecks) applyFilters();

    const tabOrderBtn = button('Show tab order', () => {
      if (tabOrderLayer) {
        clearTabOrder();
        tabOrderBtn.textContent = 'Show tab order';
        announce('Tab order overlay hidden.');
      } else {
        tabOrderLayer = node('div');
        tabOrderLayer.className = 'tab-order-layer';
        tabOrderLayer.setAttribute('aria-hidden', 'true');
        root.append(tabOrderLayer);
        drawTabOrder();
        tabOrderBtn.textContent = 'Hide tab order';
        announce('Tab order overlay shown.');
      }
    });
    tabOrderBtn.id = 'toggleTabOrder';
    root.querySelector('.tools')?.append(tabOrderBtn);
    empty.hidden = groups.length > 0;
    const settings = root.querySelector('#settings');
    for (const line of scanLines(state)) settings.append(node('div', line));
    settings.append(node('strong', 'Manual checks'));
    if (!manual.length) settings.append(node('div', 'Not tested'));
    for (const result of manual) settings.append(node('div', manualLine(result)));

    const outlineDetails = node('details');
    outlineDetails.id = 'pageOutline';
    outlineDetails.append(
      node('summary', (state.surface?.kind || 'Page') + ' outline (headings and landmarks)')
    );
    const outlineBody = node('div');
    outlineBody.className = 'outline-body';
    outlineDetails.append(outlineBody);
    outlineDetails.addEventListener('toggle', () => {
      if (!outlineDetails.open) return;
      outlineBody.replaceChildren();
      const scope = liveScope(state.surface);
      if (!scope) {
        outlineBody.append(node('p', 'Reopen the scanned control to explore its outline.'));
        return;
      }
      const { authoredText } = globalThis.wcagUi.dom;
      const jumpTo = (el, text) => {
        if (!el?.isConnected) {
          announce('This element is no longer on the page.');
          return;
        }
        el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
        announce(`Scrolled to ${text}.`);
      };
      const headingEls = [...scope.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')].filter(
        el =>
          !el.closest('[data-wcag-audit-ui]') && el.checkVisibility?.({ visibilityProperty: true })
      );
      outlineBody.append(node('strong', `Headings (${headingEls.length})`));
      if (!headingEls.length) {
        outlineBody.append(node('div', 'No visible headings found.'));
      } else {
        const list = node('ul');
        list.className = 'outline-list';
        let prevLevel = 0;
        for (const el of headingEls.slice(0, 60)) {
          const level = /^h([1-6])$/.test(el.localName)
            ? Number(el.localName[1])
            : Math.max(1, Math.min(6, Number(el.getAttribute('aria-level')) || 2));
          const skipped = prevLevel > 0 && level > prevLevel + 1;
          prevLevel = level;
          const text =
            (el.getAttribute('aria-label') || authoredText(el, true) || '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 90) || '(Empty heading)';
          const li = node('li');
          li.className = 'outline-item';
          li.style.paddingLeft = `${Math.min(level - 1, 5) * 10}px`;
          const jump = button('', () => jumpTo(el, `H${level} ${text}`));
          const tag = node('span', `H${level}`);
          tag.className = 'outline-tag';
          jump.append(tag, node('span', text));
          if (skipped) {
            const warn = node('span', 'Skipped');
            warn.className = 'outline-skip';
            jump.append(warn);
          }
          li.append(jump);
          list.append(li);
        }
        outlineBody.append(list);
      }

      const landmarkSel =
        'main,nav,aside,header,footer,[role=main],[role=navigation],[role=complementary],[role=banner],[role=contentinfo],[role=search],[role=region][aria-label],[role=region][aria-labelledby]';
      const landmarkEls = [...scope.querySelectorAll(landmarkSel)].filter(el => {
        if (
          el.closest('[data-wcag-audit-ui]') ||
          !el.checkVisibility?.({ visibilityProperty: true })
        )
          return false;
        if (
          (el.localName === 'header' || el.localName === 'footer') &&
          !el.hasAttribute('role') &&
          el.closest('article,aside,main,nav,section')
        )
          return false;
        return true;
      });
      outlineBody.append(node('strong', `Landmarks (${landmarkEls.length})`));
      if (!landmarkEls.length) {
        outlineBody.append(node('div', 'No visible landmarks found.'));
      } else {
        const list = node('ul');
        list.className = 'outline-list';
        const roleNames = {
          header: 'banner',
          footer: 'contentinfo',
          nav: 'navigation',
          aside: 'complementary',
          main: 'main'
        };
        for (const el of landmarkEls.slice(0, 40)) {
          const role = el.getAttribute('role')?.trim() || roleNames[el.localName] || el.localName;
          const labelledBy = (el.getAttribute('aria-labelledby') || '')
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map(id => authoredText(document.getElementById(id)))
            .join(' ')
            .trim();
          const name = (el.getAttribute('aria-label') || labelledBy || '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 70);
          const li = node('li');
          li.className = 'outline-item';
          const jump = button('', () => jumpTo(el, name ? `${role} ${name}` : role));
          const tag = node('span', role);
          tag.className = 'outline-tag';
          jump.append(tag, node('span', name || '(unnamed)'));
          li.append(jump);
          list.append(li);
        }
        outlineBody.append(list);
      }
    });
    root.querySelector('#options')?.after(outlineDetails);
    notice = root.querySelector('#copyFeedback');
    const copyBar = root.querySelector('.copy-bar');
    copyScope = node('label');
    copyScope.className = 'copy-scope';
    copyScope.hidden = true;
    copyFilteredInput = node('input');
    copyFilteredInput.type = 'checkbox';
    copyFilteredInput.id = 'copyFiltered';
    copyScope.append(copyFilteredInput, 'Copy filtered only');
    copyBar.prepend(copyScope);
    syncCopyScope();
    const copyReport = root.querySelector('#copy');
    listeners = new AbortController();
    function reportOption(label, description, render, confirmation) {
      return [
        label,
        description,
        () => {
          const filtered = isFiltered() && copyFilteredInput.checked;
          const scope = filtered ? buildFilteredState() : state;
          return copyContent(
            state,
            render(scope),
            filtered ? 'Filtered ' + (label === 'JSON' ? label : label.toLowerCase()) : label,
            filtered
              ? 'Filtered ' +
                  (label === 'JSON'
                    ? confirmation
                    : confirmation[0].toLowerCase() + confirmation.slice(1))
              : confirmation
          );
        }
      ];
    }
    globalThis.wcagUi.copy.addReportMenu(
      copyReport,
      [
        reportOption(
          'Developer report',
          'Prioritised fixes and examples',
          scope => globalThis.wcagUi.tickets.developer(data(scope)),
          'Developer report copied.'
        ),
        reportOption(
          'Detailed audit',
          'All locations and technical evidence',
          format,
          'Report copied.'
        ),
        reportOption(
          'JSON',
          'Structured results for tools',
          scope => JSON.stringify(data(scope), null, 2) + '\n',
          'JSON report copied.'
        )
      ],
      listeners.signal
    );
    if (onRerun) {
      const again = button('Run same checks again', async () => {
        if (again.getAttribute('aria-disabled') === 'true') return;
        again.setAttribute('aria-disabled', 'true');
        announce('Running the selected checks.');
        try {
          const next = await onRerun(state.selection || state.checks.map(c => c.id));
          if (next?.checks) open(next, onRerun, onReview);
        } catch (error) {
          announce(`Could not rerun checks. ${error.message}`);
        } finally {
          again.removeAttribute('aria-disabled');
        }
      });
      copyReport.before(again);
    }
    view = globalThis.wcagUi.addLocationView(panelState);
    ({ compact, selectionLabel } = view);
    root.append(view.marker, compact);
    const surfaces = globalThis.wcagUi.surfaces;
    const parent = surfaces.modal();
    surfaces.mount(host, parent);
    globalThis.wcagUi.addPanelLayout(panel, listeners.signal);
    parent?.addEventListener('close', () => close(false), { once: true, signal: listeners.signal });
    const options = { capture: true, passive: true, signal: listeners.signal };
    const clearStaleResults = () => {
      if (openedURL !== location.href) reset();
    };
    window.addEventListener('popstate', clearStaleResults, options);
    window.addEventListener('pagehide', restoreAllPreviews, options);
    window.addEventListener('hashchange', clearStaleResults, options);
    window.navigation?.addEventListener('currententrychange', clearStaleResults, options);
    window.addEventListener('scroll', view.queuePosition, options);
    window.addEventListener('resize', view.queuePosition, options);
    window.addEventListener('scroll', queueTabOrder, options);
    window.addEventListener('resize', queueTabOrder, options);
    document.addEventListener(
      'pointerdown',
      event => {
        if (!activeBadge) return;
        const path = event.composedPath();
        if (!path.includes(compact) && !path.includes(activeBadge.parentElement)) closeBadgeCard();
      },
      options
    );
    // Keep page controls visible when keyboard navigation leaves our non-modal panel.
    document.addEventListener(
      'focusin',
      event => {
        host.toggleAttribute('data-page-focus', event.target !== host);
        if (
          event.target === host ||
          event.target === document.body ||
          !(event.target instanceof Element)
        )
          return;
        closeBadgeCard();
        const rect = event.target.getBoundingClientRect();
        if (view.marked) {
          view.hideMarker();
          selectionLabel.textContent = 'Results minimized';
        }
        if (!panel.hidden) {
          const bounds = panel.getBoundingClientRect();
          if (
            rect.right <= bounds.left ||
            rect.left >= bounds.right ||
            rect.top >= bounds.bottom ||
            rect.bottom <= bounds.top
          )
            return;
          panel.hidden = true;
          compact.hidden = false;
          selectionLabel.textContent = 'Results minimized';
        }
        compact.classList.toggle('at-top', rect.bottom > innerHeight / 2);
      },
      options
    );
    root.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      event.preventDefault();
      if (activeBadge) closeBadgeCard(true);
      else if (panel.hidden) showResults();
      else close();
    });
    root.querySelector('#panelTitle').focus({ preventScroll: true });
    stopFrameFocus = watchFrameFocus(host, () => [panel, compact]);
  }

  function restore() {
    if (openedURL !== location.href || !savedState) return false;
    if (!host) open(savedState, rerun, saveReview);
    return showResults();
  }

  function reset() {
    close();
    savedState = rerun = saveReview = previousFocus = null;
  }

  // The toolbar runner reads the same detailed audit in the extension's isolated world.
  function currentReport(url, name) {
    if (!savedState || location.href !== url || openedURL !== url || savedState.pageState !== name)
      throw new Error('The requested page state has no current report.');
    return format(savedState);
  }
  function currentResults(url, name) {
    currentReport(url, name);
    return data(savedState);
  }
  globalThis.wcagPanel = {
    open,
    close,
    restore,
    format,
    currentReport,
    currentResults,
    reset,
    watchFrameFocus
  };
})();
