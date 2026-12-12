// Focus indicators (2.4.7). Moves focus to each keyboard-focusable control in
// turn, as Tab would, and compares the rendered styles before and after.
// Focus and blur handlers run, so the scan runs this check after the others and
// restores the original focus and scroll position afterwards.
(() => {
  if (globalThis.wcagFocus) return;
  const limit = 400;
  const tabbable =
    'a[href],area[href],button,input:not([type=hidden]),select,textarea,summary,iframe,[tabindex],[contenteditable]:not([contenteditable=false])';
  // Properties that can show focus. Outline and border sides only count while painted.
  const plain = [
    'box-shadow',
    'background-color',
    'background-image',
    'color',
    'text-decoration-line',
    'text-decoration-color',
    'text-decoration-thickness',
    'text-shadow',
    'transform',
    'filter',
    'opacity',
    'font-weight',
    'visibility'
  ];
  const sides = ['top', 'right', 'bottom', 'left'];
  const names = {
    outline: 'outline',
    border: 'border',
    'box-shadow': 'box shadow',
    'background-color': 'background',
    'background-image': 'background',
    color: 'text colour',
    'text-decoration-line': 'underline',
    'text-decoration-color': 'underline',
    'text-decoration-thickness': 'underline',
    'text-shadow': 'text shadow',
    transform: 'size or position',
    filter: 'filter',
    opacity: 'opacity',
    'font-weight': 'font weight',
    visibility: 'visibility',
    box: 'size or position',
    content: 'generated content'
  };

  function paint(el, pseudo) {
    const s = getComputedStyle(el, pseudo);
    if (pseudo && (s.content === 'none' || s.content === 'normal')) return { content: 'none' };
    const out = {};
    for (const p of plain) out[p] = s.getPropertyValue(p);
    out.outline =
      s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0
        ? [s.outlineStyle, s.outlineWidth, s.outlineColor, s.outlineOffset].join(' ')
        : 'none';
    out.border = sides
      .map(side => {
        const style = s.getPropertyValue('border-' + side + '-style');
        const width = s.getPropertyValue('border-' + side + '-width');
        return style === 'none' || !parseFloat(width)
          ? 'none'
          : [style, width, s.getPropertyValue('border-' + side + '-color')].join(' ');
      })
      .join('|');
    if (pseudo) out.content = s.content;
    else {
      const r = el.getBoundingClientRect();
      out.box = [r.width, r.height, r.left + scrollX, r.top + scrollY].map(Math.round).join(' ');
    }
    return out;
  }

  function composedParent(el) {
    return el.assignedSlot || el.parentElement || el.getRootNode().host;
  }

  // Where an indicator may be drawn: the control, its pseudo-elements, its labels,
  // the next siblings (a hidden native input styled through + or ~) and the
  // nearest ancestors (:focus-within).
  function places(el) {
    const list = [['the control', el]];
    for (const label of el.labels || []) list.push(['its label', label]);
    let sibling = el.nextElementSibling;
    for (let i = 0; sibling && i < 2; i++, sibling = sibling.nextElementSibling)
      list.push(['the element after it', sibling]);
    let parent = composedParent(el);
    for (
      let i = 0;
      parent && parent !== document.body && i < 3;
      i++, parent = composedParent(parent)
    )
      list.push(['an ancestor', parent]);
    return list;
  }

  function snapshot(el) {
    return places(el).map(([where, node]) => ({
      where,
      node,
      styles: [null, '::before', '::after'].map(pseudo => paint(node, pseudo))
    }));
  }

  function differences(before, after) {
    const found = [];
    before.forEach(place => {
      const current = after.find(p => p.node === place.node);
      if (!current) return;
      place.styles.forEach((styles, j) => {
        const now = current.styles[j];
        for (const key of Object.keys({ ...styles, ...now })) {
          if (styles[key] === now[key]) continue;
          const part = j ? (j === 1 ? '::before of ' : '::after of ') : '';
          found.push(names[key] + ' on ' + part + place.where);
        }
      });
    });
    return [...new Set(found)];
  }

  // Let focus handlers and transitions settle, then jump transitions to their end.
  async function settle(el, afterFocus = true) {
    // Keep both frames for delayed focus handlers. In the unfocused state
    // one paint turn is enough before finishing outstanding CSS transitions.
    if (afterFocus) await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    for (const node of places(el).map(([, node]) => node))
      for (const animation of node.getAnimations({ subtree: false }))
        if (animation instanceof CSSTransition) animation.finish();
  }

  function candidates(root) {
    const out = [];
    const pending = [root || document.documentElement];
    while (pending.length) {
      const el = pending.pop();
      if (el.matches('[data-wcag-audit-ui],[inert]')) continue;
      // Walk the rendered tree so slotted controls are visited once, and skip
      // unslotted light DOM and any inert or audit-UI shadow host's subtree.
      const slot = el instanceof HTMLSlotElement;
      // A negative tabindex on a focus-navigation scope owner also removes its
      // descendants from sequential keyboard navigation.
      if ((el.shadowRoot || slot) && el.hasAttribute('tabindex') && el.tabIndex < 0) continue;
      const assigned = slot ? el.assignedNodes() : null;
      const children = assigned?.length ? assigned : (el.shadowRoot || el).children;
      for (let i = children.length - 1; i >= 0; i--)
        if (children[i].nodeType === Node.ELEMENT_NODE) pending.push(children[i]);
      if (!el.matches(tabbable) || el.matches(':disabled,iframe')) continue;
      if (el.tabIndex < 0 && !(el.isContentEditable && !el.hasAttribute('tabindex'))) continue;
      if (el.matches('summary') && el.parentElement?.querySelector('summary') !== el) continue;
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      out.push(el);
    }
    return out;
  }

  function focusedControl() {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active;
  }

  function focusLabel(el) {
    // Use authored captions. Text inside an editor and a field's current value
    // can both contain private answers.
    const { authoredText } = globalThis.wcagUi.dom;
    const references = (el.getAttribute('aria-labelledby') || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const namedBy = references
      .map(id => authoredText(el.getRootNode().getElementById(id)))
      .join(' ')
      .trim();
    const label =
      namedBy ||
      el.getAttribute('aria-label') ||
      authoredText(el.labels?.[0]) ||
      el.getAttribute('title') ||
      (el.matches('input[type=button],input[type=submit],input[type=reset]') &&
        el.getAttribute('value')) ||
      authoredText(el, true);
    return (
      label || (el.matches('input[type=password]') ? 'Password field' : el.id || el.localName)
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 90);
  }

  function deepElementFromPoint(x, y) {
    let hit = document.elementFromPoint(x, y);
    while (hit?.shadowRoot?.elementFromPoint) {
      const inner = hit.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === hit) break;
      hit = inner;
    }
    return hit;
  }

  function fixedOrStickyOverlay(el, hit) {
    if (!hit || hit === el || el.contains(hit) || hit.contains(el)) return null;
    if (hit.closest?.('[data-wcag-audit-ui]')) return null;
    for (let node = hit; node && node !== document.documentElement; node = composedParent(node)) {
      if (node === el || node.contains(el)) return null;
      const style = getComputedStyle(node);
      if (
        (style.position === 'fixed' || style.position === 'sticky') &&
        style.visibility !== 'hidden' &&
        parseFloat(style.opacity) > 0
      ) {
        return node;
      }
    }
    return null;
  }

  // WCAG 2.4.11 Focus Not Obscured (Minimum): check whether a fixed or sticky
  // overlay covers the focused control after scrolling it into view.
  // Hit testing also finds transparent layers. Only a solid, unclipped rectangle
  // covering the whole control provides evidence for a confirmed failure.
  function opaqueCover(overlay, rect) {
    const box = overlay.getBoundingClientRect();
    if (
      box.left > rect.left ||
      box.top > rect.top ||
      box.right < rect.right ||
      box.bottom < rect.bottom
    )
      return false;
    const style = getComputedStyle(overlay);
    if (
      !/^rgb\(/.test(style.backgroundColor) ||
      style.backgroundClip !== 'border-box' ||
      [
        style.borderTopLeftRadius,
        style.borderTopRightRadius,
        style.borderBottomRightRadius,
        style.borderBottomLeftRadius
      ].some(v => v !== '0px')
    )
      return false;
    for (let n = overlay; n; n = composedParent(n)) {
      const css = getComputedStyle(n);
      if (
        css.opacity !== '1' ||
        css.clipPath !== 'none' ||
        css.maskImage !== 'none' ||
        css.filter !== 'none' ||
        css.transform !== 'none' ||
        css.mixBlendMode !== 'normal'
      )
        return false;
    }
    return true;
  }
  function checkObscured(el) {
    let r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const offscreen = r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth;
    if (offscreen) {
      el.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'nearest' });
      r = el.getBoundingClientRect();
    }
    const dx = Math.min(4, r.width / 4);
    const dy = Math.min(4, r.height / 4);
    const points = [
      [(r.left + r.right) / 2, (r.top + r.bottom) / 2],
      [r.left + dx, r.top + dy],
      [r.right - dx, r.top + dy],
      [r.left + dx, r.bottom - dy],
      [r.right - dx, r.bottom - dy]
    ].filter(([x, y]) => x >= 0 && x < innerWidth && y >= 0 && y < innerHeight);
    if (!points.length) return null;
    let covered = 0;
    let coverEl = null;
    for (const [x, y] of points) {
      const hit = deepElementFromPoint(x, y);
      const overlay = fixedOrStickyOverlay(el, hit);
      if (overlay) {
        covered++;
        if (!coverEl) coverEl = overlay;
      }
    }
    if (!covered) return null;
    const coverLabel =
      coverEl.getAttribute('aria-label') ||
      coverEl.id ||
      coverEl.getAttribute('role') ||
      coverEl.localName;
    return {
      full: covered === 5 && opaqueCover(coverEl, r),
      coverLabel
    };
  }

  // Sequential keyboard focus order: positive tabindex ascending, then DOM order.
  function tabOrder(root) {
    const list = candidates(root);
    const indexed = list.map((el, domIndex) => ({
      el,
      domIndex,
      order: el.tabIndex > 0 ? el.tabIndex : 0
    }));
    indexed.sort((a, b) => {
      if (a.order > 0 && b.order > 0) return a.order - b.order || a.domIndex - b.domIndex;
      if (a.order > 0) return -1;
      if (b.order > 0) return 1;
      return a.domIndex - b.domIndex;
    });
    return indexed.map(item => item.el);
  }

  // A failed focus attempt alone proves nothing. Observe a real blur, then
  // allow handlers (including a dialog opening) time to move focus elsewhere.
  async function retainsFocus(el, emit) {
    let blurred = false;
    const onBlur = event => {
      if (event.isTrusted && event.composedPath()[0] === el) blurred = true;
    };
    el.addEventListener('blur', onBlur, true);
    try {
      el.focus({ preventScroll: true, focusVisible: true });
      if (!blurred && focusedControl() !== el) return false;
      await settle(el);
    } finally {
      el.removeEventListener('blur', onBlur, true);
    }
    const active = focusedControl();
    if (active === el) return true;
    if (!blurred || !el.isConnected || active !== document.body) return false;
    // Only an unconditional, direct blur handler plus observed focus loss
    // establishes the failure. Other script-driven changes need a Tab test.
    const direct = /^\s*(?:this\s*\.\s*)?blur\s*\(\s*\)\s*;?\s*$/.test(
      el.getAttribute('onfocus') || ''
    );
    emit(
      'focus',
      el,
      direct ? 'fail' : 'review',
      'focus-indicator-lost',
      direct ? 'Control removes keyboard focus' : 'Check unexpected focus loss',
      direct
        ? 'The focus handler calls blur(). Focus returned to the page body before the control could be used.'
        : 'The control lost focus during the scan. Focus returned to the page body. Confirm with the keyboard.',
      focusLabel(el),
      direct
        ? 'Remove the blur() call from the focus handler. Keep focus visible until the user moves it.'
        : 'If Tab leaves the control without focus, remove the forced blur or move focus to the intended destination.',
      'Use Tab and Shift+Tab to reach the control. Confirm focus stays visible and the control works with the keyboard.'
    );
    return false;
  }

  async function inspect(ids, emit, incomplete, root) {
    if (!ids.includes('focus')) return;
    const controls = candidates(root);
    const checked = controls.slice(0, limit);
    const previous = focusedControl();
    const scroll = [scrollX, scrollY];
    try {
      for (const el of checked) {
        if (!el.isConnected) continue;
        const wasFocused = focusedControl() === el;
        if (wasFocused) el.blur();
        await settle(el, wasFocused);
        const before = snapshot(el);
        if (!(await retainsFocus(el, emit))) continue;
        const visible = el.matches(':focus-visible');
        const changed = differences(before, snapshot(el));
        const outline = getComputedStyle(el).outlineStyle;
        const obscured = checkObscured(el);
        el.blur();
        const label = focusLabel(el);
        if (changed.length)
          emit(
            'focus',
            el,
            'pass',
            'focus-indicator',
            'Focus indicator',
            'Focus changes ' + changed.join(', ') + '.',
            label
          );
        else if (!visible)
          emit(
            'focus',
            el,
            'review',
            'focus-indicator-unverified',
            'Check the focus indicator with the keyboard',
            'Chrome did not apply :focus-visible when this control was focused by script, so styles that only apply to keyboard focus were not measured.',
            label
          );
        else
          emit(
            'focus',
            el,
            outline === 'none' ? 'fail' : 'review',
            'focus-indicator-missing',
            'No visible focus indicator found',
            'Focusing this control changed nothing on the control, its ::before or ::after, its labels, the next two elements or three ancestors.' +
              (outline === 'none'
                ? ' Its outline is none while focused, so the browser focus ring is removed.'
                : ' An indicator drawn elsewhere on the page would not be detected.'),
            label,
            'Show a visible change on :focus-visible, such as a 2px outline with at least 3:1 contrast against the adjacent colours.'
          );
        if (obscured) {
          emit(
            'focus',
            el,
            obscured.full ? 'fail' : 'review',
            obscured.full ? 'focus-not-obscured' : 'focus-partially-obscured',
            obscured.full
              ? 'Focused control is hidden behind a fixed or sticky overlay'
              : 'Check whether the overlay hides the focused control',
            (obscured.full
              ? 'When focused, this control is completely covered by a fixed or sticky element ('
              : 'Hit testing found an overlapping element. Confirm visibility with Tab and Shift+Tab (') +
              obscured.coverLabel +
              ').',
            label,
            obscured.full
              ? 'Add CSS scroll-margin-top or scroll-margin-bottom, or adjust the fixed/sticky element, so keyboard focus is not completely hidden.'
              : 'If the fixed or sticky overlay hides the focus indicator or makes the control hard to identify, increase scroll-margin or adjust the overlay.'
          );
        }
      }
    } finally {
      if (previous && previous !== document.body && previous.isConnected)
        previous.focus({ preventScroll: true });
      else focusedControl()?.blur?.();
      scrollTo(...scroll);
    }
    if (controls.length > limit)
      incomplete(
        ['focus'],
        'Only the first ' +
          limit +
          ' of ' +
          controls.length +
          ' focusable controls were checked. Check the rest with the keyboard.',
        controls[limit]
      );
  }
  globalThis.wcagFocus = { inspect, tabOrder };
})();
void 0;
