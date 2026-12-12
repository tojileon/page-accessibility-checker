// The popup, scanner and results need to agree on the same live surface.
// Keep DOM references in the isolated world. Only authored labels and
// structural selectors travel with a saved state.
(() => {
  const ui = globalThis.wcagUi;
  if (ui.surfaces) return;
  const dialog = 'dialog[open],[aria-modal="true"],[role="dialog"],[role="alertdialog"]';
  const transient = '[role="menu"],[role="listbox"],[role="tooltip"],:popover-open';
  const visible = el =>
    !!el?.isConnected &&
    el.getClientRects().length > 0 &&
    el.checkVisibility({ checkOpacity: true, visibilityProperty: true }) &&
    !el.closest('[data-wcag-audit-ui],[inert]');
  function contains(root, el) {
    for (let n = el; n; n = n.assignedSlot || n.parentElement || n.getRootNode()?.host)
      if (n === root) return true;
    return false;
  }
  function active() {
    let node = document.activeElement;
    while (node?.shadowRoot?.activeElement) node = node.shadowRoot.activeElement;
    return node;
  }
  function candidates(selector) {
    const includeControlled = selector.includes(transient);
    const nodes = [];
    function visit(root) {
      for (const node of root.querySelectorAll('*')) {
        if (node.hasAttribute('data-wcag-audit-ui')) continue;
        if (node.matches(selector) && visible(node)) nodes.push(node);
        if (
          includeControlled &&
          node.matches(
            '[aria-expanded="true"][aria-haspopup]:not([aria-haspopup="false"])[aria-controls]'
          ) &&
          visible(node)
        ) {
          const controlled = root.getElementById(node.getAttribute('aria-controls'));
          if (visible(controlled) && !controlled.contains(node)) nodes.push(controlled);
        }
        if (node.shadowRoot) visit(node.shadowRoot);
      }
    }
    visit(document);
    return nodes;
  }
  function pick(nodes) {
    const focus = active();
    return nodes.filter(n => contains(n, focus)).at(-1) || nodes.at(-1);
  }
  function modal() {
    // Fast path for the usual case, including modals inside open shadow roots.
    for (let n = active(); n; n = n.getRootNode().host) {
      const parent = n.closest('dialog:modal');
      if (parent) return parent;
    }
    return pick(candidates('dialog:modal'));
  }
  function find(mode = 'auto') {
    if (mode === 'page') return;
    const nodes = candidates(mode === 'overlay' ? dialog + ',' + transient : dialog);
    const top = pick(nodes.filter(n => n.matches('dialog:modal')));
    const eligible = nodes.filter(
      n => (!top || contains(top, n)) && !n.closest('[aria-hidden="true"]')
    );
    const transientNodes = eligible.filter(n => !n.matches(dialog));
    const popup =
      mode === 'overlay' &&
      (pick(
        transientNodes.filter(
          n => !n.matches('[role="listbox"]') || n.matches(':popover-open') || contains(n, active())
        )
      ) ||
        (!top && pick(transientNodes)));
    return popup || top || pick(eligible);
  }
  function describe(el) {
    if (!el) return;
    const compact = value => (value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const { authoredText } = ui.dom;
    const tree = el.getRootNode();
    const by = compact(
      (el.getAttribute('aria-labelledby') || '')
        .split(/\s+/)
        .filter(Boolean)
        .map(id => {
          const ref = tree.getElementById(id);
          return ref && !ref.contains(el) ? authoredText(ref) : '';
        })
        .join(' ')
    );
    const name = by || compact(el.getAttribute('aria-label')) || compact(el.getAttribute('title'));
    const kind = el.matches(dialog)
      ? 'Dialog'
      : el.matches('[role="tooltip"]')
        ? 'Tooltip'
        : el.matches('[role="menu"]')
          ? 'Menu'
          : el.matches('[role="listbox"]')
            ? 'Listbox'
            : 'Popover';
    const heading = el.querySelector('h1,h2,h3,h4,h5,h6,[role="heading"]');
    const title =
      name ||
      compact(authoredText(heading, true)) ||
      (kind === 'Tooltip' && compact(authoredText(el, true))) ||
      'Unnamed ' + kind.toLowerCase();
    const { selector, shadowPath } = ui.dom.locatorPaths(el);
    return { kind, title, selector: selector || shadowPath?.join(' >>> ') || '', named: !!name };
  }
  const same = (a, b) =>
    a?.kind === b?.kind && a?.selector === b?.selector && a?.title === b?.title;
  // A native modal makes every sibling inert. A manual popover *inside* it
  // also escapes overflow clipping, transforms and stacking contexts.
  function mount(host, parent = modal()) {
    (parent || document.documentElement).append(host);
    if ((parent || document.querySelector(':popover-open')) && host.showPopover) {
      host.popover = 'manual';
      host.showPopover();
    }
  }

  function inspect(root, surface, initial, entry, where) {
    if (!entry || surface?.kind !== 'Dialog') return;
    const native = root.matches('dialog:modal');
    const modalState = root.getAttribute('aria-modal');
    const role = root.getAttribute('role');
    const modal = native || modalState === 'true';
    function record(status, rule, title, criterion, evidence, fix, verify) {
      entry.findings.push({
        ...where(root, surface.title),
        status,
        rule,
        title,
        criterion,
        evidence,
        fix,
        verify
      });
    }
    const referenced = (root.getAttribute('aria-labelledby') || '')
      .split(/\s+/)
      .some(id => id && root.getRootNode().getElementById(id));
    if (!surface.named) {
      record(
        referenced ? 'review' : 'fail',
        'dialog-name',
        'Dialog needs an accessible name',
        '4.1.2 A',
        referenced
          ? 'Check the computed name of the referenced title.'
          : 'No accessible title association was found. A visible heading alone does not name a dialog.',
        'Give the visible heading a unique id and point aria-labelledby on the dialog to that id.',
        'Inspect the computed accessible name and confirm it identifies the dialog.'
      );
    } else
      record('pass', 'dialog-name', 'Dialog has a title association', '4.1.2 A', surface.title);
    const conflict =
      native && (modalState === 'false' || (role && !['dialog', 'alertdialog'].includes(role)));
    // aria-modal alone cannot establish that background interaction is blocked.
    const uncertain =
      !native &&
      !(modalState === 'false' && root.matches('dialog,[role="dialog"],[role="alertdialog"]'));
    record(
      conflict || uncertain ? 'review' : 'pass',
      'dialog-modal',
      'Dialog role and modality',
      '4.1.2 A',
      native
        ? 'Opened with showModal().' +
            (conflict ? ' Explicit semantics may conflict with native modality.' : '')
        : 'Custom or non-modal dialog. aria-modal is ' +
            (modalState === null
              ? 'absent'
              : modalState === 'true'
                ? 'true'
                : modalState === 'false'
                  ? 'false'
                  : 'invalid') +
            '.',
      'Use a native dialog or give the container role="dialog". Prefer showModal() for a modal task. Only set aria-modal="true" when background interaction is actually blocked.',
      'Check the role and modal state in the accessibility tree. Confirm they agree with actual background interaction.'
    );
    record(
      'review',
      'dialog-entry',
      'Check initial focus',
      '2.4.3 A',
      initial
        ? 'Focus was inside at scan start. The opening sequence still needs verification.'
        : 'Focus was outside at scan start. Check where it lands when the dialog opens.',
      'When opening, move focus to a meaningful heading or control inside the dialog.',
      'Open the dialog with the keyboard and check the first focused element before moving focus.'
    );
    if (modal || modalState === null)
      record(
        'review',
        'dialog-containment',
        'Check modal focus containment',
        '2.4.3 A',
        'Programmatic focus changes do not prove the Tab sequence.',
        'For a modal, make the background inert and keep sequential focus inside until dismissal.',
        'Tab and Shift+Tab through the controls and across both ends. Mark non-modal dialogs not applicable.'
      );
    record(
      'review',
      'dialog-escape',
      'Check keyboard dismissal and Escape',
      '2.1.2 A',
      'The checker leaves the dialog open to protect unsaved work.',
      'Provide a keyboard-operable close or cancel action. Support Escape when appropriate.',
      'Use Escape and the keyboard close action. Verify a keyboard exit is available without submitting changes.'
    );
    record(
      'review',
      'dialog-return',
      'Check focus after closing',
      '2.4.3 A',
      'Closing and returning to the original task require a real interaction.',
      'Restore focus to the opener or a logical next control if the opener no longer exists.',
      'Close the dialog and confirm that focus returns to a logical point in the task.'
    );
  }

  let stopTimer;
  function cancel() {
    stopTimer?.();
  }
  function schedule(seconds, name, ids) {
    if (![0, 3, 5, 10].includes(seconds)) throw new Error('Choose a scan delay.');
    cancel();
    globalThis.wcagPanel.close();
    const url = location.href;
    const host = document.createElement('div');
    host.setAttribute('data-wcag-audit-ui', 'countdown');
    host.style.cssText =
      'all:initial!important;position:fixed!important;inset:auto auto 12px 12px!important;margin:0!important;z-index:2147483647!important;pointer-events:none!important';
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent =
      'div{display:flex;align-items:center;gap:10px;max-width:calc(100vw - 52px);background:#172634;color:white;padding:10px 12px;border-radius:8px;font:15px/1.4 system-ui;overflow-wrap:anywhere}button{font:inherit;background:white;color:#172634;border:0;border-radius:4px;padding:5px 10px;pointer-events:auto}button:focus-visible{outline:3px solid #ffdb70;outline-offset:2px}';
    const row = document.createElement('div');
    const message = ui.dom.node('span');
    message.setAttribute('role', 'status');
    const button = ui.dom.button('Cancel', cancel);
    row.append(message, button);
    shadow.append(style, row);
    mount(host);
    let timer;
    const stop = () => {
      clearTimeout(timer);
      removeEventListener('pagehide', stop);
      host.remove();
      if (stopTimer === stop) stopTimer = null;
    };
    stopTimer = stop;
    addEventListener('pagehide', stop, { once: true });
    function error(text) {
      if (stopTimer !== stop) return;
      mount(host);
      message.textContent = text;
      button.textContent = 'Dismiss';
    }
    const end = performance.now() + seconds * 1000;
    async function tick() {
      const left = Math.ceil((end - performance.now()) / 1000);
      if (left > 0) {
        const parent = modal() || document.documentElement;
        if (host.parentNode !== parent) mount(host, parent);
        message.textContent = 'Open a dialog, menu or tooltip. Scanning in ' + left + '…';
        timer = setTimeout(tick, 1000);
        return;
      }
      host.remove();
      if (document.hidden || location.href.split('#')[0] !== url.split('#')[0]) {
        error('Scan cancelled because the page changed or became hidden.');
        return;
      }
      try {
        const answer = await globalThis.chrome.runtime.sendMessage({
          type: 'wcag:delayed',
          url: location.href,
          name,
          ids
        });
        if (!answer?.ok) error(answer?.error || 'Could not scan the open control.');
        else stop();
      } catch {
        error('Reopen the checker to try again.');
      }
    }
    timer = setTimeout(tick, 0);
  }
  ui.surfaces = {
    find,
    modal,
    describe,
    contains,
    active,
    visible,
    same,
    mount,
    inspect,
    schedule,
    cancel
  };
})();
void 0;
