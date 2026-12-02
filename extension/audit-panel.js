// Runs in the inspected tab's isolated world. Re-injection must preserve a finding in progress.
(() => {
  if (globalThis.wcagPanel) return;

  const { node, button, watchFrameFocus, filterOptions, matchesStatus } = globalThis.wcagUi.dom;
  const { manualStatus, collect, manualLine, scanLines, format, data } = globalThis.wcagUi.report;
  let host, root, panel, compact, notice, previousFocus, selectedButton;
  let savedState, rerun, selectionLabel, listeners;
  let openedURL, scrollArea, activeBadge;

  let stopFrameFocus, pageBoxes, view;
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
    showLocation: (...args) => view.showLocation(...args)
  };
  const rows = globalThis.wcagUi.addFindingRows(panelState);

  // The panel, row, filter and marker styles come from the contrast results shell.
  const css = `
    .compact{position:fixed;z-index:4;right:8px;bottom:8px;max-width:calc(100vw - 16px);max-height:48vh;overflow:auto;pointer-events:auto;background:var(--surface);color:var(--text);border:1px solid var(--frame);border-radius:6px;padding:8px;font:14px/1.45 system-ui,"Segoe UI",sans-serif;overflow-wrap:anywhere}
    .compact.at-top{bottom:auto;top:8px}
    .compact#localResult{right:auto;bottom:auto}
    .compact:not(#localResult) .local-head,.compact:not(#localResult) .local-evidence{display:none}
    .compact.from-box>.back,.compact:not(.from-box) .local-head button{display:none}
    .compact button,aside button,aside select{max-width:100%}
    #scopeCount{overflow-wrap:anywhere;margin:0 0 4px}.panel-head>div{min-width:0}
    .finding details,.unmarked details{min-width:0}.unmarked{border-bottom:1px solid var(--divider)}
    .finding label{display:grid;gap:3px;font-size:13px}.finding select{width:100%}
    .finding .open-location{margin:4px 0 8px}.state[data-status="Not tested"]{background:var(--exempt-bg);color:var(--exempt)}.badge.untested,.badge.exempt{background:#e9edf0;color:#41535b}
    .outline.untested,.outline.exempt{--ink:#52636b}.finding-box:focus-within{z-index:1}
    .finding-box .badge{white-space:nowrap}
    .marker{pointer-events:none;cursor:default}.marker .badge{pointer-events:none;white-space:nowrap}
    :host([data-frame-focus]) .marker{display:none}
    .notice{font-size:13px;margin:8px 0 0;padding:8px;background:var(--sunken);border-radius:5px}
    textarea{display:block;width:100%;min-height:7em;font:inherit;color:var(--text);background:var(--surface);border:1px solid var(--border);border-radius:6px}
  `;

  function announce(message) {
    if (notice) notice.textContent = message;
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

  async function copy(state) {
    if (openedURL !== location.href) {
      announce('The page address changed. Scan the current page before copying its report.');
      return;
    }
    const report = format(state);
    try {
      await navigator.clipboard.writeText(report);
      announce('Report copied.');
    } catch {
      if (!host || savedState !== state) return;
      // Clipboard access varies by embedding policy. Give a keyboard/screen-reader accessible fallback.
      let field = root.querySelector('#copy-text');
      if (!field) {
        const label = node('label', 'Developer report');
        field = node('textarea');
        field.id = 'copy-text';
        field.readOnly = true;
        label.append(field);
        scrollArea.prepend(label);
      }
      field.value = report;
      field.focus();
      field.select();
      announce(
        'The browser blocked automatic copy. The report is selected. Use your copy shortcut.'
      );
    }
  }

  function close(restoreFocus = true) {
    if (!host) return;
    view.hideMarker();
    pageBoxes?.stop();
    pageBoxes = null;
    listeners.abort();
    stopFrameFocus?.();
    const focusWasInside = document.activeElement === host;
    host.remove();
    host =
      root =
      panel =
      compact =
      view =
      notice =
      selectionLabel =
      selectedButton =
      scrollArea =
        null;
    if (restoreFocus && focusWasInside && previousFocus?.isConnected)
      previousFocus.focus({ preventScroll: true });
  }

  function open(state, onRerun) {
    const prior = host && document.activeElement === host ? previousFocus : document.activeElement;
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
    scrollArea = root.querySelector('#panelBody');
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
    const restored = checks.filter(check => check.restored);
    const notices = [];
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
    const groups = collect(state, true);
    const manual = state.manual || [];
    for (const result of manual.filter(r => manualStatus(r) === 'fail')) {
      groups.push({
        finding: { status: 'fail', title: result.label },
        locations: [],
        manualResult: result
      });
    }
    const priority = ['fail', 'review', 'untested', 'pass', 'exempt'];
    groups.sort((a, b) => priority.indexOf(a.finding.status) - priority.indexOf(b.finding.status));
    groups.forEach((group, i) => {
      group.number = i + 1;
      group.checked = true;
    });
    pageBoxes = globalThis.wcagUi.addPageBoxes(pageBoxState, groups);
    const findings = root.querySelector('#findings');
    for (const group of groups) {
      group.row = rows.drawFinding(group);
      findings.append(group.row);
    }
    const filters = root.querySelector('#statusFilters');
    const empty = root.querySelector('#empty');
    for (const [value, name] of Object.entries(filterOptions)) {
      const count = groups.filter(group => matchesStatus(value, group.finding.status)).length;
      if (value === 'exempt' && !count) continue;
      const chip = button(name + ' ' + count, () => {
        for (const control of filters.children)
          control.setAttribute('aria-pressed', String(control === chip));
        for (const group of groups) group.row.hidden = !matchesStatus(value, group.finding.status);
        empty.hidden = count > 0;
        pageBoxes.update(value);
      });
      chip.dataset.status = value;
      chip.setAttribute('aria-pressed', String(value === 'all'));
      filters.append(chip);
    }
    empty.hidden = groups.length > 0;
    const settings = root.querySelector('#settings');
    for (const line of scanLines(state)) settings.append(node('div', line));
    settings.append(node('strong', 'Manual checks'));
    if (!manual.length) settings.append(node('div', 'Not tested'));
    for (const result of manual) settings.append(node('div', manualLine(result)));
    notice = root.querySelector('#copyFeedback');
    const copyReport = root.querySelector('#copy');
    copyReport.textContent = 'Copy report';
    copyReport.onclick = () => copy(state);
    if (onRerun) {
      const again = button('Run same checks again', async () => {
        if (again.getAttribute('aria-disabled') === 'true') return;
        again.setAttribute('aria-disabled', 'true');
        announce('Running the selected checks.');
        try {
          const next = await onRerun(state.selection || state.checks.map(c => c.id));
          if (next?.checks) open(next, onRerun);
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
    document.documentElement.append(host);
    listeners = new AbortController();
    const options = { capture: true, passive: true, signal: listeners.signal };
    const clearStaleResults = () => {
      if (openedURL !== location.href) reset();
    };
    window.addEventListener('popstate', clearStaleResults, options);
    window.addEventListener('hashchange', clearStaleResults, options);
    window.navigation?.addEventListener('currententrychange', clearStaleResults, options);
    window.addEventListener('scroll', view.queuePosition, options);
    window.addEventListener('resize', view.queuePosition, options);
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
    if (!host) open(savedState, rerun);
    return showResults();
  }

  function reset() {
    close();
    savedState = rerun = previousFocus = null;
  }

  // The toolbar runner reads the same developer report in the extension's isolated world.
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
