// Document-local tools for the manual checklist. Only the tester assigns a verdict.
(() => {
  if (globalThis.wcagGuided) return;
  let spacing;
  const compact = text => (text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const controls = 'button,a[href],input,select,textarea,[role=button],[role=link]';
  const visible = el => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const label = el =>
    compact(
      el.getAttribute('aria-label') ||
        el.querySelector('caption,figcaption,title')?.textContent ||
        el.getAttribute('alt') ||
        el.getAttribute('title') ||
        el.id ||
        el.localName
    );

  // List possible sources of evidence. A table's presence does not establish equivalence.
  function alternatives(selector) {
    const descriptions = [];
    const candidates = document.querySelectorAll(
      'figure,svg,canvas,img,table,[role=table],[role=img],[aria-roledescription],[aria-details]'
    );
    for (const el of candidates) {
      if (!visible(el) || el.closest('[data-wcag-audit-ui]')) continue;
      if (el.matches('img,svg,canvas,[role=img]')) {
        const rect = el.getBoundingClientRect();
        if (
          el.closest('nav,header,[role=navigation],[role=banner]') ||
          (rect.width < 40 && rect.height < 40) ||
          el.closest('figure') ||
          (el.localName === 'svg' && el.ownerSVGElement)
        )
          continue;
      }
      const refs = ['aria-describedby', 'aria-details']
        .map(attr => el.getAttribute(attr) || '')
        .join(' ')
        .trim()
        .split(/\s+/);
      const desc = compact(refs.map(id => document.getElementById(id)?.textContent).join(' '));
      if (
        !el.matches('figure,svg,canvas,img,table,[role=table],[role=img]') &&
        !desc &&
        !/chart|map|graph/i.test(el.getAttribute('aria-roledescription') || '')
      )
        continue;
      const labelledBy = (el.getAttribute('aria-labelledby') || '')
        .split(/\s+/)
        .map(id => document.getElementById(id)?.textContent)
        .join(' ')
        .trim();
      const region = el.parentElement?.closest('[role=region][aria-label]');
      const name =
        compact(
          labelledBy ||
            el.getAttribute('aria-label') ||
            el.querySelector('caption,figcaption,title')?.textContent ||
            region?.getAttribute('aria-label')
        ) || label(el);
      descriptions.push(
        el.localName + ': ' + name + ' (' + selector(el) + ')' + (desc ? ' — ' + desc : '')
      );
      if (descriptions.length === 12) break;
    }
    return descriptions.length
      ? 'Possible graphics, tables or descriptions in this document (up to 12):\n' +
          descriptions.join('\n')
      : 'No candidate identified automatically. Inspect the graphic and any linked alternative.';
  }

  // Sample visible text fragments against clipping ancestors and controls painted over them.
  function problems(blocked) {
    const found = new Map();
    const walker = document.createTreeWalker(
      document.body || document.documentElement,
      NodeFilter.SHOW_TEXT
    );
    const range = document.createRange();
    const styles = new Map();
    function style(el) {
      if (!styles.has(el)) styles.set(el, getComputedStyle(el));
      return styles.get(el);
    }
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (
        !el ||
        !n.textContent.trim() ||
        el.closest('script,style,noscript,textarea,select,[data-wcag-audit-ui]') ||
        !visible(el)
      )
        continue;
      range.selectNodeContents(n);
      const rects = Array.from(range.getClientRects()).filter(r => r.width && r.height);
      // Text moved above or left of the page, as visually hidden text often is,
      // cannot be read at any scroll position, so it is not sampled.
      if (rects.every(r => r.bottom + scrollY <= 0 || r.right + scrollX <= 0)) continue;
      if (blocked && !blocked.has(el)) {
        const css = style(el);
        const em = parseFloat(css.fontSize);
        const below = (value, min) => (parseFloat(value) || 0) + 0.05 < min * em;
        if (
          em &&
          (below(css.lineHeight, 1.5) ||
            below(css.letterSpacing, 0.12) ||
            below(css.wordSpacing, 0.16))
        )
          blocked.add(el);
      }
      for (const r of rects) {
        let clipped = false;
        let outsideScrollport = false;
        for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
          const css = style(a);
          const clipX = ['hidden', 'clip'].includes(css.overflowX);
          const clipY = ['hidden', 'clip'].includes(css.overflowY);
          const scrollX = ['scroll', 'auto'].includes(css.overflowX);
          const scrollY = ['scroll', 'auto'].includes(css.overflowY);
          if (!clipX && !clipY && !scrollX && !scrollY) continue;
          const b = a.getBoundingClientRect();
          if (
            (scrollX && (r.right <= b.left || r.left >= b.right)) ||
            (scrollY && (r.bottom <= b.top || r.top >= b.bottom))
          )
            outsideScrollport = true;
          if (
            (clipX && (r.right > b.right + 1 || r.left < b.left - 1)) ||
            (clipY && (r.bottom > b.bottom + 1 || r.top < b.top - 1))
          ) {
            clipped = true;
          }
        }
        if (outsideScrollport) continue;
        const owner = el.closest(controls);
        const y = (r.top + r.bottom) / 2;
        let cover;
        if (!clipped && y >= 0 && y < innerHeight) {
          for (const x of [r.left + 1, (r.left + r.right) / 2, r.right - 1]) {
            if (x < 0 || x >= innerWidth) continue;
            const top = document.elementFromPoint(x, y)?.closest(controls);
            if (top && top !== owner && !el.contains(top) && !top.contains(el)) {
              cover = top;
              break;
            }
          }
        }
        if (clipped || cover) {
          found.set(n, clipped ? 'possible clipped text' : 'possible overlap with ' + label(cover));
          break;
        }
      }
    }
    return found;
  }
  function restore() {
    if (spacing)
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== spacing.sheet);
    spacing = null;
  }
  async function settleSpacing() {
    const transitions = document
      .getAnimations()
      .filter(
        animation =>
          animation instanceof CSSTransition &&
          /^(line-height|letter-spacing|word-spacing|margin-)/.test(animation.transitionProperty)
      );
    if (!transitions.length) return true;
    let timer;
    try {
      return await Promise.race([
        Promise.allSettled(transitions.map(t => t.finished)).then(() => true),
        new Promise(resolve => {
          timer = setTimeout(() => resolve(false), 2000);
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  // Measure horizontal overflow at the current viewport (WCAG 1.4.10 Reflow).
  function reflowOverflow(selector) {
    const viewport = Math.round(document.documentElement.clientWidth || innerWidth);
    const docWidth = Math.round(document.documentElement.scrollWidth);
    const overflowPx = Math.max(0, docWidth - viewport);
    const offenders = [];
    const maxElements = 5000;
    let truncated = false;
    const root = document.body || document.documentElement;
    if (root) {
      const overflowCache = new Map();
      const clipsAncestor = el => {
        for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
          let clips = overflowCache.get(a);
          if (clips === undefined) {
            const ox = getComputedStyle(a).overflowX;
            clips = ox === 'hidden' || ox === 'clip' || ox === 'auto' || ox === 'scroll';
            overflowCache.set(a, clips);
          }
          if (clips) return true;
        }
        return false;
      };
      const all = root.querySelectorAll('*');
      if (all.length > maxElements) truncated = true;
      const limit = Math.min(all.length, maxElements);
      for (let i = 0; i < limit; i++) {
        const el = all[i];
        if (el.closest('script,style,noscript,[data-wcag-audit-ui]') || !visible(el)) continue;
        // Skip elements clipped or scrolled inside an ancestor scrollport.
        if (clipsAncestor(el)) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const rightOver = Math.round(r.right - viewport);
        const leftOver = Math.round(-r.left);
        const excess = Math.max(rightOver, leftOver);
        if (excess > 1) offenders.push({ el, excess });
      }
    }
    // Prefer leaf-most offenders (omit ancestors that merely wrap another offender).
    const offenderSet = new Set(offenders.map(o => o.el));
    const hasOffendingDescendant = new Set();
    for (const { el } of offenders) {
      for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        if (offenderSet.has(a)) hasOffendingDescendant.add(a);
      }
    }
    const specific = offenders
      .filter(({ el }) => !hasOffendingDescendant.has(el))
      .sort((a, b) => b.excess - a.excess)
      .slice(0, 12);
    const lines = [`Viewport width: ${viewport}px · Document scroll width: ${docWidth}px.`];
    if (overflowPx <= 1 && !specific.length) {
      lines.push(
        `No horizontal overflow detected at ${viewport}px. Inspect content visually for clipped text or hidden controls.`
      );
    } else {
      lines.push(
        `Horizontal overflow of ${overflowPx}px detected` +
          (specific.length
            ? ` (${specific.length} overflowing element${specific.length === 1 ? '' : 's'}, up to 12 shown):`
            : '.')
      );
      for (const { el, excess } of specific) {
        const sel = selector(el);
        lines.push(
          `${el.localName}: ${label(el)}${sel ? ` (${sel})` : ''} — extends ${excess}px past viewport`
        );
      }
    }
    if (truncated) lines.push(`Sampled the first ${maxElements} elements in this document.`);
    lines.push(
      'Test at 320 CSS px width (or 1280px at 400% zoom). Two-dimensional content such as data tables or maps may be exempt.'
    );
    return lines.join('\n');
  }

  async function tool(action, selector) {
    if (action === 'alternatives') return alternatives(selector);
    if (action === 'reflow') return reflowOverflow(selector);
    if (action === 'restore') {
      restore();
      return (await settleSpacing())
        ? 'Original spacing restored.'
        : 'Test stylesheet removed. Page spacing is still animating.';
    }
    if (action !== 'spacing') throw new Error('Unknown manual tool.');
    return (await sampleSpacing(selector)).message;
  }
  async function sampleSpacing(selector) {
    if (!spacing) {
      const before = problems();
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(
        '* { line-height:1.5 !important; letter-spacing:.12em !important; word-spacing:.16em !important } p { margin-block-end:2em !important }'
      );
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      spacing = { before, sheet };
    }
    const sample = spacing;
    const settled = await settleSpacing();
    if (spacing !== sample)
      return { message: 'Spacing changed before this sample finished.', needsReview: true };
    const blocked = new Set();
    for (const p of document.querySelectorAll('p')) {
      const css = getComputedStyle(p);
      if (visible(p) && parseFloat(css.marginBlockEnd) + 0.05 < 2 * parseFloat(css.fontSize))
        blocked.add(p);
    }
    const changed = [...problems(blocked)].filter(
      ([node, reason]) => spacing.before.get(node) !== reason
    );
    const samples = changed
      .slice(0, 12)
      .map(
        ([node, reason]) =>
          reason + ': “' + compact(node.textContent) + '” (' + selector(node.parentElement) + ')'
      );
    const message = [
      'Text spacing applied in this document. Review clipping and control overlap at the current viewport.',
      changed.length
        ? 'Needs review (' + changed.length + ' text fragments, up to 12 shown):'
        : 'No new clipping or overlap detected in sampled text. Inspect controls and other content visually.',
      ...samples,
      ...(!settled
        ? ['Coverage incomplete: spacing is still animating. Reapply to sample again.']
        : []),
      ...(blocked.size
        ? [
            'Coverage incomplete: author styles prevented one or more spacing settings at ' +
              [...blocked].slice(0, 3).map(selector).join(', ') +
              '.'
          ]
        : []),
      'Embedded documents, shadow content and images of text require separate inspection.'
    ].join('\n');
    return { message, needsReview: !settled || blocked.size > 0 || changed.length > 0 };
  }
  addEventListener('pagehide', restore);
  globalThis.wcagGuided = { tool, sampleSpacing, restore, active: () => Boolean(spacing) };
})();
