// DOM helpers shared by the accessibility results panel and its page boxes:
// element builders, unambiguous locators, frame geometry and status filters.
(() => {
  function node(tag, text) {
    const element = document.createElement(tag);
    if (Array.isArray(text)) globalThis.wcagLanguage.render(element, text);
    else if (text !== undefined) element.textContent = text;
    return element;
  }

  function button(text, action, className) {
    const control = node('button', text);
    control.type = 'button';
    if (className) control.className = className;
    control.addEventListener('click', action);
    return control;
  }

  // Labels, headings and locator fingerprints may wrap editable controls. Only
  // retain the authored text outside those controls.
  const valueControls =
    'input,select,textarea,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=searchbox],[role=combobox],[role=spinbutton],[role=listbox]';
  function authoredText(node, visible = false) {
    if (!node || node.isContentEditable || node.closest(valueControls)) return '';
    if (!node.querySelector(valueControls))
      return (visible ? node.innerText : node.textContent) || '';
    const walker = node.ownerDocument.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const parts = [];
    while (walker.nextNode())
      if (!walker.currentNode.parentElement.closest(valueControls))
        parts.push(walker.currentNode.data);
    return parts.join('');
  }

  // Editable contents can contain a user's answer. Restore these controls using
  // their authored identity instead of saving any of the text entered in them.
  function fieldIdentity(element) {
    return ['type', 'role', 'name', 'id', 'aria-label', 'aria-labelledby', 'title'].map(attr =>
      element.getAttribute(attr)
    );
  }

  // Only resolve unambiguous locators. An original node reference, when available,
  // guards against an SPA replacing a control with a different one at the same path.
  // A finding restored after a reload has no node reference; its saved tag and
  // opening text must match instead (see fingerprint in audit-content.js).
  function uniqueMatch(selector, scope = document, expect = null) {
    if (!selector || typeof selector !== 'string') return null;
    let match;
    try {
      const nodes = scope.querySelectorAll(selector);
      match = nodes.length === 1 ? nodes[0] : null;
    } catch {
      return null;
    }
    if (!match || !expect) return match;
    if (expect.field)
      return match.localName === expect.tag &&
        fieldIdentity(match).every((attr, i) => attr === expect.field[i])
        ? match
        : null;
    const text = authoredText(match).replace(/\s+/g, ' ').trim().slice(0, 80);
    return match.localName === expect.tag && text === expect.text ? match : null;
  }

  function frameChain(element) {
    const chain = [];
    let doc = element.ownerDocument;
    while (doc !== document) {
      let iframe;
      try {
        iframe = doc.defaultView?.frameElement;
      } catch {
        return null;
      }
      if (!iframe?.isConnected || iframe.contentDocument !== doc) return null;
      chain.push(iframe);
      doc = iframe.ownerDocument;
    }
    return chain;
  }

  function inTopViewport(element, chain, bounds = element.getBoundingClientRect()) {
    const rect = DOMRect.fromRect(bounds);
    for (const iframe of chain) {
      const outer = iframe.getBoundingClientRect();
      const sx = iframe.offsetWidth ? outer.width / iframe.offsetWidth : 1;
      const sy = iframe.offsetHeight ? outer.height / iframe.offsetHeight : 1;
      const style = getComputedStyle(iframe);
      rect.x = outer.left + (iframe.clientLeft + parseFloat(style.paddingLeft) + rect.x) * sx;
      rect.y = outer.top + (iframe.clientTop + parseFloat(style.paddingTop) + rect.y) * sy;
      rect.width *= sx;
      rect.height *= sy;
    }
    return rect;
  }

  // A child browsing context does not bubble focus events into its embedding
  // page. Follow the active frame chain only; unrelated frames need no listeners.
  function watchFrameFocus(overlay, surfaces) {
    let documents = [],
      events,
      refreshId = 0,
      watchedFrames = [];
    let lastFocused;
    const geometry = new ResizeObserver(schedule);
    const changes = new MutationObserver(records => {
      if (
        !lastFocused?.isConnected ||
        watchedFrames.some(frame => !frame.isConnected) ||
        records.some(record => record.target !== overlay && !overlay.contains(record.target))
      )
        schedule();
    });
    function schedule() {
      if (!refreshId) refreshId = requestAnimationFrame(refresh);
    }
    function focused(doc) {
      let el = doc?.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      return el;
    }
    // Axis-aligned scales and translations can be mapped from border-box
    // dimensions. For a rotated, reflected or 3D embedding, use the outer
    // frame bounds rather than an incorrect estimate of its child's position.
    function needsFrameBounds(frame) {
      for (let e = frame; e; e = e.parentElement || e.getRootNode().host) {
        const style = getComputedStyle(e);
        if (style.perspective !== 'none' || style.rotate !== 'none' || style.scale.includes('-'))
          return true;
        if (style.transform === 'none') continue;
        const m = new DOMMatrixReadOnly(style.transform);
        if (!m.is2D || m.b || m.c || m.a <= 0 || m.d <= 0) return true;
      }
      return false;
    }
    function refresh() {
      refreshId = 0;
      const next = [document],
        frames = [];
      let el = focused(document);
      while (el?.matches('iframe,frame')) {
        frames.push(el);
        const child = el.contentDocument;
        if (!child?.defaultView) break; // Cross-origin: protect the whole frame.
        next.push(child);
        const inside = focused(child);
        if (!inside || inside === child.body || inside === child.documentElement) break;
        el = inside;
      }
      if (
        next.length !== documents.length ||
        next.some((doc, i) => documents[i] !== doc) ||
        frames.length !== watchedFrames.length ||
        frames.some((frame, i) => watchedFrames[i] !== frame)
      ) {
        events?.abort();
        changes.disconnect();
        events = new AbortController();
        documents = next;
        watchedFrames = frames;
        const options = { capture: true, passive: true, signal: events.signal };
        for (const doc of documents) {
          const win = doc.defaultView;
          // On blur Chrome updates activeElement after event dispatch.
          for (const type of ['blur', 'focus', 'focusin', 'scroll', 'resize'])
            win.addEventListener(type, schedule, options);
          win.addEventListener(
            'load',
            e => {
              if (e.target?.matches?.('iframe,frame')) schedule();
            },
            options
          );
          if (frames.length)
            changes.observe(doc, {
              childList: true,
              subtree: true,
              attributes: true,
              attributeFilter: ['style', 'class', 'hidden']
            });
        }
      }
      if (el !== lastFocused) {
        geometry.disconnect();
        if (frames.length) {
          for (const member of new Set([...frames, el, ...surfaces()]))
            if (member) geometry.observe(member);
        }
        lastFocused = el;
      }
      overlay.toggleAttribute('data-frame-focus', Boolean(frames.length));
      let obscures = false;
      if (frames.length) {
        const chain = frameChain(el);
        const rect =
          chain && !chain.some(needsFrameBounds)
            ? inTopViewport(el, chain)
            : frames[0].getBoundingClientRect();
        obscures = surfaces().some(surface => {
          if (!surface || surface.hidden) return false;
          const box = surface.getBoundingClientRect();
          return (
            box.width &&
            box.height &&
            rect.right > box.left &&
            rect.left < box.right &&
            rect.bottom > box.top &&
            rect.top < box.bottom
          );
        });
      }
      // Retain geometry while suppressed. Returning to an uncovered control
      // restores the existing finding without stealing focus from the page.
      overlay.inert = obscures;
      if (obscures) overlay.style.setProperty('visibility', 'hidden', 'important');
      else overlay.style.removeProperty('visibility');
    }
    refresh();
    return () => {
      events.abort();
      changes.disconnect();
      geometry.disconnect();
      cancelAnimationFrame(refreshId);
      overlay.inert = false;
      overlay.removeAttribute('data-frame-focus');
      overlay.style.removeProperty('visibility');
    };
  }

  function target(finding) {
    const original = finding.element;
    if (original) return original.isConnected && frameChain(original) ? original : null;
    return uniqueMatch(finding.selector, document, finding.expect);
  }

  function markerTarget(finding) {
    const owner = target(finding);
    return owner?.contains(finding.markerElement || null) ? finding.markerElement : owner;
  }

  const filterOptions = {
    all: 'All',
    issues: 'Fail + Review needed',
    fail: 'Fail',
    review: 'Review needed',
    pass: 'Pass',
    exempt: 'Exempt',
    untested: 'Not tested'
  };
  function matchesStatus(filter, status) {
    return (
      filter === 'all' ||
      filter === status ||
      (filter === 'issues' && (status === 'fail' || status === 'review'))
    );
  }
  globalThis.wcagUi ??= {};
  globalThis.wcagUi.dom = {
    node,
    button,
    uniqueMatch,
    fieldIdentity,
    authoredText,
    frameChain,
    inTopViewport,
    watchFrameFocus,
    target,
    markerTarget,
    filterOptions,
    matchesStatus
  };
})();
