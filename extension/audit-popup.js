(() => {
  let documentId,
    url,
    name,
    isBusy = false,
    initialized = false;
  const status = message => {
    el('auditStatus').textContent = message;
  };
  const tabs = [el('automaticTab'), el('manualTab')];
  const choices = el('auditChoices');
  const selected = () => [...choices.querySelectorAll('input:checked')].map(box => box.value);
  function updateControls() {
    const ids = selected();
    el('runSelected').textContent = 'Run selected (' + ids.length + ')';
    el('runSelected').disabled = isBusy || !initialized || !ids.length;
    for (const id of [
      'scanAll',
      'startOverlay',
      'scanDelay',
      'scan',
      'baseline',
      'compare',
      'removeBaseline'
    ])
      el(id).disabled = isBusy || !initialized;
    el('chooseChecks').disabled = isBusy;
    choices.disabled = isBusy;
    el('pageState').disabled = isBusy || !initialized;
    el('clearResults').disabled = el('clearYes').disabled = isBusy || !initialized;
  }
  const listed = wcagChecks.filter(check => !check.optional);
  for (const check of listed) {
    const label = document.createElement('label'),
      box = document.createElement('input'),
      sc = document.createElement('small');
    box.type = 'checkbox';
    box.value = check.id;
    sc.textContent = check.criterion;
    label.append(box, check.label, sc);
    choices.append(label);
  }
  choices.addEventListener('change', updateControls);
  function choose(open) {
    el('quickScan').hidden = open;
    el('checkSelection').hidden = !open;
    (open ? choices.querySelector('input') : el('chooseChecks')).focus();
  }
  el('chooseChecks').onclick = () => choose(true);
  el('backToAll').onclick = () => choose(false);

  // The inspected page holds this document's state. audit-store.js keeps a copy
  // in chrome.storage.session so a reload or return to the URL can restore it.
  async function access(method, ...args) {
    if (!documentId)
      throw new Error('Chrome cannot access this page. Open a web page and try again.');
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, documentIds: [documentId] },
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
      throw new Error(frame?.result?.error || 'Reopen the extension on the page.');
    return frame.result.value;
  }
  // Saving failures are reported but never block the manual or state workflow.
  async function keep() {
    try {
      await auditStore.save({ tabId: tab.id, documentIds: [documentId] }, url);
    } catch (error) {
      status(error.message);
    }
  }
  function display(info) {
    el('restoreSpacing').hidden = !info.spacingActive;
    el('scanAll').textContent = info.openDialog ? 'Check open dialog' : 'Check this page';
    name = info.pageState;
    el('pageState').value = name;
    el('knownStates').replaceChildren(...info.states.map(s => new Option(s, s)));
    el('openResults').hidden = !info.hasResults;
    el('clearResults').hidden = !info.hasSaved;
    el('clearConfirm').hidden = true;
  }
  async function manual() {
    const stateName = name;
    await wcagManual.mount(el('manualChecklist'), {
      load: async () => (await access('info')).draft,
      save: async draft => {
        await access('saveManual', stateName, draft, wcagManual.entries(draft));
        if (name === stateName) el('openResults').hidden = false;
        await keep();
      },
      tool: async action => {
        const evidence = await access('manualTool', action);
        if (action === 'spacing') el('restoreSpacing').hidden = false;
        return evidence;
      },
      hide: async () => {
        await access('hide');
        window.close();
      }
    });
  }
  el('restoreSpacing').onclick = async () => {
    try {
      status(await access('manualTool', 'restore'));
      el('restoreSpacing').hidden = true;
      (el('manualView').hidden ? el('automaticTab') : el('manualTab')).focus();
    } catch (error) {
      status(error.message);
    }
  };
  function changeTab(index, focus = false) {
    tabs.forEach((t, i) => {
      t.tabIndex = i === index ? 0 : -1;
      t.setAttribute('aria-selected', String(i === index));
    });
    el('automaticView').hidden = index !== 0;
    el('manualView').hidden = index !== 1;
    if (focus) tabs[index].focus();
    if (index === 1 && initialized) void manual();
  }
  for (const [i, t] of tabs.entries()) {
    t.onclick = () => changeTab(i);
    t.onkeydown = event => {
      const keys = { ArrowLeft: 1 - i, ArrowRight: 1 - i, Home: 0, End: 1 };
      if (Object.hasOwn(keys, event.key)) {
        event.preventDefault();
        changeTab(keys[event.key], true);
      }
    };
  }

  let stateChange = Promise.resolve();
  el('pageState').onchange = () => {
    const next = el('pageState').value.trim() || 'Default state';
    stateChange = stateChange
      .then(async () => {
        display(await access('changeState', next));
        await keep();
        if (!el('manualView').hidden) await manual();
      })
      .catch(error => {
        el('pageState').value = name;
        status(error.message);
      });
  };
  async function withScanControls(run, output, message) {
    if (isBusy || !initialized) return;
    const trigger = document.activeElement;
    isBusy = true;
    updateControls();
    output.textContent = message;
    try {
      await run();
      return true;
    } catch (error) {
      output.textContent = error.message;
    } finally {
      isBusy = false;
      updateControls();
      if (trigger instanceof HTMLButtonElement && document.activeElement === document.body)
        trigger.focus();
    }
  }
  function scan(
    ids,
    level = 'AA',
    message = 'Scanning ' + ids.length + ' selected checks…',
    output = el('auditStatus'),
    stateName
  ) {
    return withScanControls(
      async () => {
        await stateChange;
        const result = await chrome.runtime.sendMessage({
          type: 'wcag:run',
          ids,
          tabId: tab.id,
          documentId,
          url,
          name: stateName?.() || name,
          level
        });
        if (!result?.ok) throw new Error(result?.error || 'The scan did not finish. Try again.');
        window.close();
      },
      output,
      message
    );
  }
  // Scan contrast and Compare Night sky open the shared results panel. A
  // comparison is recorded as its own page state, such as "Default state (Night
  // sky)", so it never replaces the results measured in normal colors.
  el('scan').onclick = () =>
    scan(['text', 'graphic'], globalThis.contrastSettings.level, 'Scanning contrast…');
  const nightSky = () => (/\(Night sky\)$/.test(name) ? name : name + ' (Night sky)');
  el('compare').onclick = () =>
    scan(
      ['text', 'graphic', 'theme'],
      globalThis.contrastSettings.level,
      'Comparing contrast…',
      el('themeStatus'),
      nightSky
    );
  el('baseline').onclick = () =>
    withScanControls(
      () =>
        navigator.locks.request('wcag-scan-' + tab.id, { ifAvailable: true }, async lock => {
          if (!lock) throw new Error('Another scan is running on this page.');
          await globalThis.saveBaseline(documentId);
        }),
      el('themeStatus'),
      'Saving normal baseline…'
    );
  el('removeBaseline').onclick = async () => {
    const removed = await withScanControls(
      async () => {
        await chrome.storage.local.remove('normal-' + url);
        el('themeStatus').textContent = 'Saved baseline removed for this page.';
      },
      el('themeStatus'),
      'Removing saved baseline…'
    );
    if (removed) el('baseline').focus();
  };
  el('startOverlay').onclick = () =>
    withScanControls(
      async () => {
        await stateChange;
        await access(
          'schedule',
          Number(el('scanDelay').value),
          name,
          listed.map(c => c.id)
        );
        window.close();
      },
      el('auditStatus'),
      'Starting scan…'
    );
  el('scanAll').onclick = () => scan(listed.map(c => c.id));
  el('runSelected').onclick = () => scan(selected());
  el('openResults').onclick = async () => {
    try {
      await stateChange;
      await wcagManual.settled(el('manualChecklist'));
      await access('show', name);
      window.close();
    } catch (error) {
      status(error.message);
    }
  };
  // Clearing cannot be undone, so it asks first and starts on Cancel.
  el('clearResults').onclick = () => {
    el('clearConfirm').hidden = false;
    el('clearNo').focus();
  };
  el('clearNo').onclick = () => {
    el('clearConfirm').hidden = true;
    el('clearResults').focus();
  };
  el('clearYes').onclick = async () => {
    if (isBusy) return;
    try {
      await stateChange;
      display(await access('clear'));
      await auditStore.remove(url);
      if (!el('manualView').hidden) await manual();
      status('Results for this page were cleared.');
      el('pageState').focus();
    } catch (error) {
      status(error.message);
    }
  };
  async function initAudit() {
    updateControls();
    await ready;
    url = tab.url;
    el('auditPage').textContent = url || 'Current tab';
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => location.href
    });
    if (frame?.result !== url) throw new Error('The page changed. Reopen the extension.');
    documentId = frame.documentId;
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, documentIds: [documentId] },
      files: [
        'language.js',
        'audit-checks.js',
        'results-shell.js',
        ...(await scriptGroup('auditPanel')),
        'audit-guided.js',
        'audit-content.js'
      ]
    });
    // A service-worker scan can outlive the popup that started it.
    const lockName = 'wcag-scan-' + tab.id;
    if ((await navigator.locks.query()).held.some(lock => lock.name === lockName)) {
      status('A scan is running on this page…');
      await navigator.locks.request(lockName, { mode: 'shared' }, () => {});
      status('');
    }
    const notes = [];
    const saved = await auditStore.load(url).catch(() => null);
    if (saved && (await access('restore', saved)))
      notes.push('Results saved before this page reloaded are available. Select Open results.');
    let info = await access('info');
    // Compare Night sky leaves the page state on "<state> (Night sky)". Once the
    // Windows contrast theme is off, return to the normal state so the next check
    // is not filed with the forced-colors results.
    const nightState = / \(Night sky\)$/;
    if (nightState.test(info.pageState) && !info.forcedColors) {
      const comparison = info.pageState;
      info = await access('changeState', comparison.replace(nightState, ''));
      await keep();
      notes.push(
        `Windows contrast themes are off, so the page state is back to “${info.pageState}”. Night sky results stay under “${comparison}”.`
      );
    }
    if (notes.length) status(notes.join(' '));
    if (info.title) {
      el('auditPage').lang = info.titleLanguage;
      el('auditPage').textContent = info.title;
    }
    display(info);
    initialized = true;
    updateControls();
    if (info.draft?.view === 'check' || !el('manualView').hidden) changeTab(1);
  }
  initAudit().catch(error => {
    status(globalThis.pageAccessMessage(error, tab?.url));
    el('manualChecklist').textContent = 'Manual checks require an accessible web page.';
  });
})();
