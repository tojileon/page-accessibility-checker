// Geometry is a local preference shared by all scans, independent of the page and report.
(() => {
  const { node } = globalThis.wcagUi.dom;
  const key = 'resultsPanelLayout';
  const gap = 12;
  const minWidth = 340;
  const minHeight = 360;
  const clamp = (n, min, max) => Math.round(Math.max(min, Math.min(n, max)));

  const css = `
    .panel-head>div:first-child{flex:1;min-width:0}
    .resize-edge{position:absolute;touch-action:none;z-index:1}
    .resize-edge[data-edge*=n]{top:0}
    .resize-edge[data-edge*=s]{bottom:0}
    .resize-edge[data-edge*=w]{left:0}
    .resize-edge[data-edge*=e]{right:0}
    .resize-edge.vertical{width:6px;top:14px;bottom:14px}
    .resize-edge.horizontal{height:6px;left:14px;right:14px}
    .resize-edge.corner{width:16px;height:16px}
    .resize-edge.corner::after{content:"";position:absolute;inset:2px;border:solid var(--border);border-width:2px 0 0 2px;border-top-left-radius:10px;opacity:0}
    .resize-edge:hover::after, .resize-edge:active::after{opacity:1}
    .resize-edge[data-edge=ne]::after{transform:rotate(90deg)}
    .resize-edge[data-edge=se]::after{transform:rotate(180deg)}
    .resize-edge[data-edge=sw]::after{transform:rotate(270deg)}
    @media(min-width:481px) and (min-height:384px){
      .panel-head{cursor:grab;user-select:none;touch-action:none}
      .panel-head:active{cursor:grabbing}
      aside[data-sized]{overflow:auto;overscroll-behavior:contain}
      aside[data-sized] #panelBody{flex:1;min-height:100px}
    }
    @media(min-width:481px) and (min-height:384px) and (max-height:460px){aside{max-height:calc(100% - 24px)}}
    @media(max-width:480px),(max-height:383px){.resize-edge{display:none}}
  `;

  function addPanelLayout(panel, signal) {
    const root = panel.getRootNode();
    const header = panel.querySelector('.panel-head');
    const desktop = matchMedia('(min-width:481px) and (min-height:384px)');
    const storage = globalThis.chrome?.storage?.local;
    let preference = {};
    let changed = false;
    let drag;
    root.append(node('style', css));
    const title = header.querySelector('#panelTitle');
    const hint = node(
      'span',
      'Arrow keys move. Shift and arrows resize. Home docks left, End docks right. Press 0 to reset.'
    );
    hint.id = 'panelLayoutHint';
    hint.className = 'sr';
    const status = node('span');
    status.className = 'sr';
    status.setAttribute('role', 'status');
    panel.append(hint, status);
    function updateHint() {
      title.tabIndex = desktop.matches ? 0 : -1;
      if (desktop.matches) {
        title.setAttribute('aria-describedby', hint.id);
        header.title =
          'Drag to move. Drag an edge to resize. Double-click to reset. ' + hint.textContent;
      } else {
        title.removeAttribute('aria-describedby');
        header.removeAttribute('title');
      }
    }
    updateHint();
    desktop.addEventListener('change', updateHint, { signal });

    function bounds() {
      const { left, top, width, height } = panel.getBoundingClientRect();
      return {
        x: Math.round(left),
        y: Math.round(top),
        width: Math.round(width),
        height: Math.round(height)
      };
    }
    function fit({ dock = 'right', x, y, width, height }) {
      width = clamp(width, minWidth, root.host.clientWidth - gap * 2);
      height = clamp(height, minHeight, root.host.clientHeight - gap * 2);
      return {
        dock,
        width,
        height,
        x:
          dock === 'left'
            ? gap
            : dock === 'right'
              ? root.host.clientWidth - gap - width
              : clamp(x, gap, root.host.clientWidth - gap - width),
        y:
          dock === 'free'
            ? clamp(y, gap, root.host.clientHeight - gap - height)
            : root.host.clientHeight - gap - height
      };
    }
    function apply(value = preference) {
      // Keep the original content-driven sizing until the user resizes or floats
      // the panel. At high zoom the shell's compact reflow rules take precedence.
      const custom = desktop.matches && value.width;
      const box = custom && fit(value);
      panel.toggleAttribute('data-sized', !!custom);
      Object.assign(panel.style, {
        width: custom ? box.width + 'px' : '',
        height: custom ? box.height + 'px' : '',
        maxHeight: custom ? 'none' : '',
        top: custom ? box.y + 'px' : '',
        left: custom ? box.x + 'px' : desktop.matches && value.dock === 'left' ? gap + 'px' : '',
        right: custom || (desktop.matches && value.dock === 'left') ? 'auto' : '',
        bottom: custom ? 'auto' : ''
      });
    }
    async function save(value) {
      changed = true;
      preference = value;
      apply();
      const { x, y, width, height } = bounds();
      const where =
        value.dock === 'free'
          ? 'Left ' + x + ', top ' + y
          : value.dock
            ? 'Docked ' + value.dock
            : 'Panel reset';
      status.textContent = where + '. ' + width + ' by ' + height + ' pixels.';
      if (!storage) return;
      try {
        if (value.dock) await storage.set({ [key]: value });
        else await storage.remove(key);
      } catch {
        if (!signal.aborted)
          root.querySelector('#copyFeedback').textContent = 'Could not save panel layout.';
      }
    }
    async function restore() {
      if (!storage) return;
      try {
        const value = (await storage.get(key))[key];
        if (signal.aborted || changed || drag || !['free', 'left', 'right'].includes(value?.dock))
          return;
        if (
          value.dock === 'free' &&
          ![value.x, value.y, value.width, value.height].every(Number.isFinite)
        )
          return;
        if (value.width != null && ![value.width, value.height].every(Number.isFinite)) return;
        preference = value;
        apply();
      } catch {
        // The panel still works if the extension was reloaded in another tab.
      }
    }
    function adjust(direction, resize) {
      const box = bounds();
      const dx = direction === 'Left' ? -32 : direction === 'Right' ? 32 : 0;
      const dy = direction === 'Up' ? -32 : direction === 'Down' ? 32 : 0;
      if (resize) {
        box.width += dx;
        box.height += dy;
        save(fit({ ...box, dock: preference.dock || 'right' }));
      } else save(fit({ ...box, dock: 'free', x: box.x + dx, y: box.y + dy }));
    }
    // The heading receives initial focus and is reachable again with Shift+Tab.
    title.onkeydown = event => {
      if (!desktop.matches || drag || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Home' || event.key === 'End') {
        const { width, height } = preference;
        save({ dock: event.key === 'Home' ? 'left' : 'right', width, height });
      } else if (event.key === '0') save({});
      else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key))
        adjust(event.key.slice(5), event.shiftKey);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    header.ondblclick = event => {
      if (desktop.matches && !event.target.closest('button')) save({});
    };

    // Pointer capture keeps the drag active over page content and iframes.
    function start(event, edge = '') {
      if (
        !desktop.matches ||
        drag ||
        !event.isPrimary ||
        event.button !== 0 ||
        event.target.closest('button')
      )
        return;
      event.preventDefault();
      if (!edge) title.focus({ preventScroll: true });
      const handle = event.currentTarget;
      handle.setPointerCapture(event.pointerId);
      drag = {
        handle,
        id: event.pointerId,
        edge,
        box: bounds(),
        x: event.clientX,
        y: event.clientY
      };
    }
    function track(event) {
      if (event.pointerId !== drag?.id) return;
      const { edge, box } = drag;
      const dx = event.clientX - drag.x,
        dy = event.clientY - drag.y;
      if (!drag.next && Math.abs(dx) + Math.abs(dy) < 3) return;
      if (!edge) {
        // Snap only when pulled sideways, so vertical drags along a side stay free.
        const x = box.x + dx;
        const dock =
          dx < -4 && x <= gap
            ? 'left'
            : dx > 4 && x + box.width >= root.host.clientWidth - gap
              ? 'right'
              : 'free';
        drag.next = fit({ ...box, dock, x, y: box.y + dy });
      } else {
        const right = box.x + box.width,
          bottom = box.y + box.height;
        const x = edge.includes('w') ? clamp(box.x + dx, gap, right - minWidth) : box.x;
        const y = edge.includes('n') ? clamp(box.y + dy, gap, bottom - minHeight) : box.y;
        const width = edge.includes('e')
          ? clamp(box.width + dx, minWidth, root.host.clientWidth - gap - x)
          : right - x;
        const height = edge.includes('s')
          ? clamp(box.height + dy, minHeight, root.host.clientHeight - gap - y)
          : bottom - y;
        const dock =
          y + height !== root.host.clientHeight - gap
            ? 'free'
            : x === gap
              ? 'left'
              : x + width === root.host.clientWidth - gap
                ? 'right'
                : 'free';
        drag.next = { x, y, width, height, dock };
      }
      apply(drag.next);
    }
    function finish(commit) {
      if (!drag) return;
      const { handle, id, next } = drag;
      drag = null;
      if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
      if (commit && next) save(next);
      else apply();
    }
    header.onpointerdown = event => start(event);
    for (const edge of ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw']) {
      const handle = node('span');
      handle.className =
        'resize-edge ' +
        (edge.length === 2 ? 'corner' : 'ns'.includes(edge) ? 'horizontal' : 'vertical');
      handle.dataset.edge = edge;
      handle.style.cursor = edge + '-resize';
      handle.onpointerdown = event => start(event, edge);
      panel.append(handle);
    }
    panel.onpointermove = track;
    panel.onpointerup = event => {
      if (event.pointerId === drag?.id) finish(true);
    };
    panel.onlostpointercapture = panel.onpointercancel = event => {
      if (event.pointerId === drag?.id) finish(false);
    };
    window.addEventListener(
      'keydown',
      event => {
        if (drag && event.key === 'Escape') {
          event.stopPropagation();
          event.preventDefault();
          finish(false);
        }
      },
      { capture: true, signal }
    );
    window.addEventListener(
      'resize',
      () => {
        finish(false);
        apply();
      },
      { signal }
    );
    restore();
  }
  globalThis.wcagUi.addPanelLayout = addPanelLayout;
})();
