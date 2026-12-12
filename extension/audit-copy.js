// Copy controls live in the results shadow root. Keep the inspected page's own
// popovers open and leave the findings list untouched when clipboard access fails.
(() => {
  const { node, button } = globalThis.wcagUi.dom;

  function addReportMenu(trigger, formats, signal) {
    trigger.textContent = 'Copy report';
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');
    const menu = node('div');
    menu.id = 'report-formats';
    menu.popover = 'manual';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Copy report');
    trigger.setAttribute('aria-controls', menu.id);
    trigger.after(menu);

    const isOpen = () => menu.matches(':popover-open');
    function dismiss(restore = true) {
      if (!isOpen()) return;
      menu.hidePopover();
      trigger.setAttribute('aria-expanded', 'false');
      if (restore) trigger.focus({ preventScroll: true });
    }
    const items = formats.map(([label, description, action]) => {
      const item = button(label, () => {
        dismiss();
        action();
      });
      item.setAttribute('role', 'menuitem');
      item.setAttribute('aria-label', label);
      item.tabIndex = -1;
      const hint = node('span', description);
      hint.id = 'format-' + menu.childElementCount;
      item.setAttribute('aria-describedby', hint.id);
      item.append(hint);
      menu.append(item);
      return item;
    });

    function show(index) {
      if (!isOpen()) {
        menu.showPopover();
        trigger.setAttribute('aria-expanded', 'true');
        // A top-layer popover escapes the scrollable footer at high zoom.
        const anchor = trigger.getBoundingClientRect();
        const gap = 6;
        const above = anchor.top - gap;
        const below = anchor.bottom + gap;
        menu.style.left = Math.max(gap, anchor.right - menu.offsetWidth) + 'px';
        menu.style.top =
          Math.max(
            gap,
            Math.min(
              above >= menu.offsetHeight + gap ? above - menu.offsetHeight : below,
              innerHeight - menu.offsetHeight - gap
            )
          ) + 'px';
      }
      items.at(index).focus({ preventScroll: true });
      items.at(index).scrollIntoView({ block: 'nearest', container: 'nearest' });
    }
    trigger.onclick = () => (isOpen() ? dismiss() : show(0));
    trigger.onkeydown = event => {
      if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      show(event.key === 'ArrowUp' ? -1 : 0);
    };
    menu.onkeydown = event => {
      const index = items.indexOf(event.target);
      if (event.key === 'Tab') {
        dismiss();
        return;
      }
      const next = {
        ArrowDown: (index + 1) % items.length,
        ArrowUp: index - 1,
        Home: 0,
        End: -1
      }[event.key];
      if (event.key !== 'Escape' && typeof next !== 'number') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') dismiss();
      else show(next);
    };
    const outside = event => {
      if (!isOpen()) return;
      const path = event.composedPath();
      if (!path.includes(menu) && !path.includes(trigger)) dismiss(false);
    };
    for (const type of ['pointerdown', 'focusin'])
      document.addEventListener(type, outside, { signal, capture: true });
    window.addEventListener('resize', () => dismiss(), { signal });
    trigger.parentElement.addEventListener('scroll', () => dismiss(), { signal });
  }

  function manualCopy(root, label, text) {
    const dialog = node('dialog');
    dialog.id = 'manual-copy';
    const heading = node('h2', label);
    heading.id = 'copy-heading';
    const help = node(
      'p',
      'Automatic copy was blocked. Press Ctrl+C or ⌘C to copy the selected text.'
    );
    help.id = 'copy-help';
    dialog.setAttribute('aria-labelledby', heading.id);
    const field = node('textarea');
    field.readOnly = true;
    field.autofocus = true;
    field.spellcheck = false;
    field.setAttribute('aria-label', label + ' text');
    field.setAttribute('aria-describedby', help.id);
    field.value = text;
    const controls = node('div');
    controls.append(
      button('Select all', () => {
        field.focus();
        field.select();
      }),
      button('Close', () => dialog.close())
    );
    dialog.append(heading, help, field, controls);
    // Let the native modal handle Escape and return focus to its invoker.
    dialog.onkeydown = event => event.stopPropagation();
    dialog.onclose = () => dialog.remove();
    root.append(dialog);
    dialog.showModal();
    field.select();
    field.scrollTop = 0;
  }

  globalThis.wcagUi.copy = { addReportMenu, manualCopy };
})();
