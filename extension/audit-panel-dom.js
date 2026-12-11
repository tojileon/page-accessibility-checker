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
  function hasEditableValue(el) {
    return (
      (el.isContentEditable || el.matches(valueControls)) &&
      !el.matches('input[type=range],input[type=button],input[type=submit],input[type=reset]')
    );
  }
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

  function authoredLabelParts(el) {
    const { quote, limit } = globalThis.wcagLanguage;
    const compact = text => (text || '').replace(/\s+/g, ' ').trim();
    // Use authored labels only. A container's descendants may be an entire tree or a user's input.
    const root = el.getRootNode();
    const parts = [];
    for (const id of compact(el.getAttribute('aria-labelledby')).split(' ').filter(Boolean)) {
      const ref = uniqueMatch('#' + CSS.escape(id), root);
      const words = compact(
        ref === el ? el.getAttribute('aria-label') : ref?.contains(el) ? '' : authoredText(ref)
      );
      if (!words) continue;
      if (parts.length) parts.push(' ');
      parts.push(...quote(words, ref, true));
    }
    if (!parts.length) parts.push(...quote(compact(el.getAttribute('aria-label')), el));
    if (!parts.length) {
      const label = el.labels?.[0] || el.querySelector(':scope > legend, :scope > caption');
      parts.push(...quote(compact(authoredText(label)), label, true));
    }
    return limit(parts, 100);
  }

  // An accessible name can incorporate the current value of another field.
  // Widget-state notes may quote a name only when its sources are safe.
  function widgetName(el, nameOf) {
    const refs = (el.getAttribute('aria-labelledby') || '')
      .split(/\s+/)
      .filter(Boolean)
      .map(id => el.getRootNode().getElementById(id));
    if (
      ![el, ...refs, ...(el.labels || [])].some(
        n =>
          n && (n.isContentEditable || n.closest(valueControls) || n.querySelector(valueControls))
      )
    )
      return nameOf(el);
    return (
      globalThis.wcagLanguage.plain(authoredLabelParts(el)) ||
      authoredText(el, true).trim() ||
      el.getAttribute('title')
    );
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

  function selectorInRoot(element, root = element?.getRootNode?.()) {
    if (!element || !root || typeof root.querySelectorAll !== 'function') return '';
    const parts = [];
    for (let e = element; e; e = e.parentElement) {
      const id = e.id && '#' + CSS.escape(e.id);
      if (id && root.querySelectorAll(id).length === 1) {
        parts.unshift(id);
        break;
      }
      const parent = e.parentElement || (e.parentNode === root ? root : null);
      const siblings = parent ? Array.from(parent.children) : [e];
      parts.unshift(CSS.escape(e.localName) + ':nth-child(' + (siblings.indexOf(e) + 1) + ')');
    }
    const path = parts.join(' > ');
    try {
      const matches = root.querySelectorAll(path);
      return matches.length === 1 && matches[0] === element ? path : '';
    } catch {
      return '';
    }
  }

  // Unique locator paths across top document, open shadow roots and same-origin frames.
  function locatorPaths(element) {
    if (!element?.isConnected) return {};
    const chain = frameChain(element);
    if (!chain) return {};
    const segments = [];
    let current = element;
    while (current) {
      const root = current.getRootNode();
      const sel = selectorInRoot(current, root);
      if (!sel) return {};
      segments.unshift(sel);
      if (root === current.ownerDocument) break;
      if (root?.host) current = root.host;
      else return {};
    }
    if (!chain.length) {
      return segments.length === 1 ? { selector: segments[0] } : { shadowPath: segments };
    }
    const framePath = [];
    for (const frame of [...chain].reverse()) {
      const root = frame.getRootNode();
      if (root !== frame.ownerDocument) return {};
      const sel = selectorInRoot(frame, root);
      if (!sel) return {};
      framePath.push(sel);
    }
    return segments.length === 1
      ? { framePath, frameSelector: segments[0] }
      : { framePath, shadowPath: segments };
  }

  const urlAttrs = new Set(['href', 'action', 'src', 'formaction', 'xlink:href', 'poster', 'cite']);
  const secretAttrPattern =
    /^(?:hx-headers|hx-vals)$|^data-.*(?:token|secret|csrf|xsrf|auth|session|password|passwd|apikey|api-key|credential|cookie|jwt|bearer)/i;
  const editableDataValuePattern = /^data-(?:initial-|default-)?value$/i;

  function sanitizeUrlAttr(val) {
    if (/^data:/i.test(val)) return val.length > 32 ? val.slice(0, 24) + '…' : val;
    let out = val.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/i, '$1');
    const q = out.indexOf('?');
    if (q !== -1) out = out.slice(0, q) + '?…';
    const h = out.indexOf('#');
    if (h !== -1 && /[=&]|token|secret|key|auth|session|code/i.test(out.slice(h + 1))) {
      out = out.slice(0, h) + '#…';
    }
    return out;
  }

  // Privacy-safe opening tag snippet for source lookup. Omits editable field
  // values, sensitive token/auth attributes, URL query strings and long values.
  function openingTag(element, maxLength = 240) {
    if (!element || element.nodeType !== 1) return '';
    const tag = element.localName;
    const isButtonInput =
      tag === 'input' &&
      ['button', 'submit', 'reset'].includes((element.getAttribute('type') || '').toLowerCase());
    const omitValue =
      !isButtonInput && (element.matches(valueControls) || Boolean(element.isContentEditable));
    const sensitiveAttrs = new Set(['value', 'aria-valuetext', 'aria-valuenow']);
    let out = '<' + tag;
    for (const attr of element.attributes) {
      const name = attr.name;
      const lower = name.toLowerCase();
      if (secretAttrPattern.test(lower) || lower === 'srcdoc' || lower.startsWith('on')) continue;
      if (omitValue && (sensitiveAttrs.has(lower) || editableDataValuePattern.test(lower)))
        continue;
      let val = String(attr.value).replace(/\s+/g, ' ').trim();
      if (urlAttrs.has(lower)) val = sanitizeUrlAttr(val);
      if (/^data:/i.test(val) && val.length > 32) val = val.slice(0, 24) + '…';
      else if (val.length > 80) val = val.slice(0, 77) + '…';
      const piece = ' ' + name + '="' + val.replace(/"/g, '&quot;') + '"';
      if (out.length + piece.length + 1 > maxLength) {
        out += ' …';
        break;
      }
      out += piece;
    }
    return out + '>';
  }

  function viewportRect(element) {
    if (!element?.isConnected || !element.getClientRects?.().length) return null;
    const chain = frameChain(element);
    if (!chain) return null;
    const rect = inTopViewport(element, chain);
    if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y)) return null;
    return {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height)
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
    hasEditableValue,
    authoredLabelParts,
    widgetName,
    frameChain,
    inTopViewport,
    selectorInRoot,
    locatorPaths,
    openingTag,
    viewportRect,
    watchFrameFocus,
    target,
    markerTarget,
    filterOptions,
    matchesStatus
  };
})();
