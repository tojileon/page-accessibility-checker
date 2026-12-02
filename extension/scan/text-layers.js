// Paint layers beneath text: index every painted box once per document, find the
// layers that can sit under a text run, and resolve a single solid sibling backdrop.
globalThis.pageContrast ??= {};
globalThis.pageContrast.textLayers = function (scan) {
  const { rgba, hasEmptyClip, inkBands } = scan;
  // Hit testing alone omits pointer-events:none and cannot see every narrow
  // stripe through wrapped text. Compare whole text fragments with paint boxes.
  const textLayers = new WeakMap();
  function paintIndex(doc) {
    if (textLayers.has(doc)) return textLayers.get(doc);
    const bands = new Map(),
      large = [],
      glyphs = new WeakMap(),
      pending = [];
    const ctx = doc.createElement('canvas').getContext('2d');
    const unscaled = new WeakMap();
    function simpleGeometry(e) {
      if (!e) return true;
      if (!unscaled.has(e)) {
        const s = getComputedStyle(e);
        unscaled.set(
          e,
          s.transform === 'none' &&
            s.translate === 'none' &&
            s.rotate === 'none' &&
            s.scale === 'none' &&
            Number(s.zoom) === 1 &&
            s.perspective === 'none' &&
            simpleGeometry(e.parentElement)
        );
      }
      return unscaled.get(e);
    }
    function anchorCandidate(e, p) {
      return (
        pending.length < 256 &&
        e.getRootNode() === doc &&
        p.position === 'relative' &&
        p.display === 'inline' &&
        p.anchorName === 'none' &&
        /^"[^"\\]"$/u.test(p.content) &&
        p.writingMode === 'horizontal-tb' &&
        p.direction === 'ltr' &&
        p.fontStyle === 'normal' &&
        p.fontStretch === '100%' &&
        p.fontVariationSettings === 'normal' &&
        p.textTransform === 'none' &&
        p.letterSpacing === 'normal' &&
        p.backgroundColor === 'rgba(0, 0, 0, 0)' &&
        simpleGeometry(e) &&
        p.textShadow === 'none' &&
        !parseFloat(p.webkitTextStrokeWidth) &&
        p.boxShadow === 'none' &&
        p.outlineStyle === 'none' &&
        p.textDecorationLine === 'none' &&
        p.textEmphasisStyle === 'none' &&
        p.filter === 'none' &&
        p.transform === 'none' &&
        p.scale === 'none' &&
        p.rotate === 'none' &&
        p.translate === 'none' &&
        p.backgroundImage === 'none' &&
        p.borderImageSource === 'none' &&
        !['Top', 'Bottom', 'Left', 'Right'].some(k => parseFloat(p['border' + k + 'Width'])) &&
        CSS.supports('left', 'anchor(--pcc left)')
      );
    }
    // Anchor a nonpainting probe to the actual generated inline box. The
    // fallback coordinate and zero size distinguish unavailable anchors.
    function measureGlyphs() {
      if (!pending.length) return;
      const sheet = new doc.defaultView.CSSStyleSheet(),
        probes = [],
        rules = [];
      const prefix = '--pcc-' + crypto.getRandomValues(new Uint32Array(2)).join('-') + '-';
      const fragment = doc.createDocumentFragment();
      try {
        for (const [i, { e, pseudo }] of pending.entries()) {
          const name = prefix + i,
            path = [];
          for (let n = e; n; n = n.parentElement) {
            let index = 1;
            for (
              let sibling = n.previousElementSibling;
              sibling;
              sibling = sibling.previousElementSibling
            )
              index++;
            path.unshift(':nth-child(' + index + ')');
          }
          rules.push(path.join('>') + pseudo + '{anchor-name:' + name + '!important}');
          const probe = doc.createElement('span');
          probe.style.cssText =
            'all:initial!important;position:fixed!important;visibility:hidden!important;pointer-events:none!important;' +
            'left:anchor(' +
            name +
            ' left,-999999px)!important;top:anchor(' +
            name +
            ' top,-999999px)!important;' +
            'width:anchor-size(' +
            name +
            ' width,0px)!important;height:anchor-size(' +
            name +
            ' height,0px)!important';
          probes.push(probe);
          fragment.append(probe);
        }
        sheet.replaceSync(rules.join('\n'));
        doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
        doc.documentElement.append(fragment);
        for (const [i, { e, pseudo }] of pending.entries()) {
          const p = getComputedStyle(e, pseudo),
            r = probes[i].getBoundingClientRect();
          if (
            !r.width ||
            !r.height ||
            r.left <= -999990 ||
            r.top <= -999990 ||
            p.anchorName !== prefix + i
          )
            continue;
          // Font ink can overhang its advance. Keep the conservative path if
          // the measured glyph and the browser's inline box do not agree.
          ctx.font = p.fontStyle + ' ' + p.fontWeight + ' ' + p.fontSize + ' ' + p.fontFamily;
          const m = ctx.measureText(p.content.slice(1, -1));
          if (
            Math.abs(m.width - r.width) > 1 ||
            Math.abs(m.fontBoundingBoxAscent + m.fontBoundingBoxDescent - r.height) > 2
          )
            continue;
          const left = Math.max(0, m.actualBoundingBoxLeft),
            right = Math.max(0, m.actualBoundingBoxRight - r.width);
          const dy =
            1 +
            Math.max(
              0,
              m.actualBoundingBoxAscent - m.fontBoundingBoxAscent,
              m.actualBoundingBoxDescent - m.fontBoundingBoxDescent
            );
          const bounds = new DOMRect(
            r.x - left,
            r.y - dy,
            r.width + left + right,
            r.height + 2 * dy
          );
          if (!glyphs.has(e)) glyphs.set(e, {});
          glyphs.get(e)[pseudo] = bounds;
        }
      } catch {
        /* Unsupported or unreachable anchors keep their containing-block bounds. */
      } finally {
        probes.forEach(probe => probe.remove());
        doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter(s => s !== sheet);
      }
    }
    function add(e, r, pseudo = '', textOnly = false) {
      if (!r.width || !r.height) return;
      const layer = { e, r, pseudo, textOnly },
        start = Math.floor(r.top / 128),
        end = Math.floor(r.bottom / 128);
      if (end - start > 32) {
        large.push(layer);
        return;
      }
      for (let i = start; i <= end; i++) {
        if (!bands.has(i)) bands.set(i, []);
        bands.get(i).push(layer);
      }
    }
    function visit(root) {
      for (const e of root.querySelectorAll('*')) {
        if (e.shadowRoot) visit(e.shadowRoot);
        const s = getComputedStyle(e);
        if (
          hasEmptyClip(e) ||
          s.display === 'none' ||
          s.visibility !== 'visible' ||
          s.opacity === '0' ||
          (s.display !== 'contents' &&
            !e.checkVisibility({
              checkOpacity: true,
              checkVisibilityCSS: true
            }))
        )
          continue;
        const rect = e.getBoundingClientRect();
        const visibleBox =
          s.backgroundImage !== 'none' ||
          s.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
          s.boxShadow !== 'none' ||
          s.backdropFilter !== 'none' ||
          e.matches('img,svg,canvas,video,iframe,input,select,textarea') ||
          ['Top', 'Bottom', 'Left', 'Right'].some(
            side => parseFloat(s['border' + side + 'Width']) > 0
          );
        if (
          visibleBox ||
          Array.from(e.childNodes).some(n => n.nodeType === 3 && n.textContent.trim())
        )
          for (const box of e.getClientRects())
            add(
              e,
              box,
              '',
              !visibleBox &&
                e.childNodes.length === 1 &&
                e.firstChild.nodeType === 3 &&
                s.display === 'inline' &&
                s.outlineStyle === 'none' &&
                s.filter === 'none' &&
                s.maskImage === 'none' &&
                s.textEmphasisStyle === 'none' &&
                s.borderImageSource === 'none'
            );
        // Positioned generated boxes need not take part in hit testing. CSSOM
        // exposes their style but no portable painted rectangle. Bound them by
        // their containing block when their position is uncertain.
        for (const pseudo of ['::before', '::after']) {
          const p = getComputedStyle(e, pseudo);
          if (
            ['normal', 'none'].includes(p.content) ||
            p.display === 'none' ||
            p.visibility !== 'visible' ||
            p.opacity === '0'
          )
            continue;
          const sides = ['Top', 'Right', 'Bottom', 'Left'];
          const hasPaint =
            !/^"\s*"$/.test(p.content) ||
            p.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
            p.backgroundImage !== 'none' ||
            p.boxShadow !== 'none' ||
            p.outlineStyle !== 'none' ||
            p.filter !== 'none' ||
            p.backdropFilter !== 'none' ||
            p.borderImageSource !== 'none' ||
            sides.some(
              side =>
                parseFloat(p['border' + side + 'Width']) > 0 &&
                rgba(p['border' + side + 'Color'])?.[3] !== 0
            );
          if (!hasPaint) continue;
          const shifted =
            p.position !== 'static' ||
            p.transform !== 'none' ||
            p.translate !== 'none' ||
            ['Top', 'Bottom', 'Left', 'Right'].some(side => parseFloat(p['margin' + side]) < 0);
          if (!shifted) {
            // A static pseudo-element can share a grid cell with the label.
            // A neighboring element can also paint solely through its pseudo.
            add(e, rect, s.display.includes('grid') ? pseudo : '');
            continue;
          }
          let container = e;
          while (container.parentElement && getComputedStyle(container).position === 'static')
            container = container.parentElement;
          const win = doc.defaultView;
          if (anchorCandidate(e, p)) {
            pending.push({ e, pseudo, container });
            continue;
          }
          add(
            e,
            p.position === 'fixed'
              ? new DOMRect(0, 0, win.innerWidth, win.innerHeight)
              : container.getBoundingClientRect(),
            pseudo
          );
          add(e, rect, pseudo);
        }
      }
    }
    visit(doc);
    measureGlyphs();
    for (const { e, pseudo, container } of pending) {
      const bounds = glyphs.get(e)?.[pseudo];
      if (bounds) add(e, bounds, pseudo);
      else {
        add(e, container.getBoundingClientRect(), pseudo);
        add(e, e.getBoundingClientRect(), pseudo);
      }
    }
    const index = { large, bands, glyphs };
    textLayers.set(doc, index);
    return index;
  }
  function possibleTextLayer(node, rects, pseudo = '', ignoreDescendants = false) {
    const ancestors = new Set();
    for (let e = node; e; e = e.assignedSlot || e.parentElement || e.getRootNode().host)
      ancestors.add(e);
    const { large, bands } = paintIndex(node.ownerDocument);
    let found = null;
    for (const r of rects) {
      function collect(list) {
        for (const layer of list || []) {
          const { e, r: b, pseudo: p } = layer;
          if (ignoreDescendants && e !== node && node.contains(e)) continue;
          if (p ? e === node && p === pseudo : ancestors.has(e)) continue;
          if (r.left >= b.right || r.right <= b.left || r.top >= b.bottom || r.bottom <= b.top)
            continue;
          if (layer.textOnly) {
            if (layer.ink === undefined) {
              const range = e.ownerDocument.createRange();
              range.selectNodeContents(e.firstChild);
              const fragment = Array.from(range.getClientRects()).find(
                f =>
                  Math.abs(f.top - b.top) < 0.1 &&
                  Math.abs(f.height - b.height) < 0.1 &&
                  Math.abs(f.left - b.left) < 0.1 &&
                  Math.abs(f.width - b.width) < 0.1
              );
              layer.ink =
                (fragment &&
                  inkBands(e, e.firstChild.data, getComputedStyle(e), [fragment])?.[0]) ||
                null;
            }
            if (layer.ink && (r.top >= layer.ink.bottom || r.bottom <= layer.ink.top)) continue;
          }
          if (p || (found && found !== e)) return true;
          found = e;
        }
        return false;
      }
      if (collect(large)) return true;
      for (let i = Math.floor(r.top / 128); i <= Math.floor(r.bottom / 128); i++)
        if (collect(bands.get(i))) return true;
    }
    const frame = node.ownerDocument.defaultView.frameElement;
    if (frame && possibleTextLayer(frame, frame.getClientRects())) return true;
    return found;
  }
  // A single empty solid sibling can establish the actual background when
  // the entire run is inside it and Chrome confirms the paint order.
  function solidSibling(node, layer, rects) {
    if (
      layer === true ||
      layer.parentElement !== node.parentElement ||
      layer.childNodes.length ||
      !layer.matches('div,span') ||
      node.getRootNode() !== node.ownerDocument
    )
      return;
    const own = getComputedStyle(node),
      s = getComputedStyle(layer),
      color = rgba(s.backgroundColor);
    if (
      !color ||
      color[3] !== 1 ||
      own.backgroundImage !== 'none' ||
      rgba(own.backgroundColor)?.[3] !== 0 ||
      s.backgroundImage !== 'none' ||
      s.backgroundClip !== 'border-box' ||
      s.borderRadius !== '0px' ||
      s.boxShadow !== 'none' ||
      s.borderImageSource !== 'none' ||
      s.outlineStyle !== 'none' ||
      ['Top', 'Bottom', 'Left', 'Right'].some(side => parseFloat(s['border' + side + 'Width']))
    )
      return;
    for (const pseudo of ['::before', '::after'])
      if (!['normal', 'none'].includes(getComputedStyle(layer, pseudo).content)) return;
    for (const first of [node, layer])
      for (let e = first; e; e = e.parentElement) {
        const paint = getComputedStyle(e);
        if (
          paint.opacity !== '1' ||
          paint.filter !== 'none' ||
          paint.backdropFilter !== 'none' ||
          paint.mixBlendMode !== 'normal' ||
          paint.clipPath !== 'none' ||
          paint.maskImage !== 'none' ||
          paint.transform !== 'none' ||
          paint.rotate !== 'none' ||
          paint.boxShadow !== 'none'
        )
          return;
      }
    const b = layer.getBoundingClientRect(),
      doc = node.ownerDocument,
      win = doc.defaultView;
    for (const r of rects) {
      if (
        r.left < b.left ||
        r.top < b.top ||
        r.right > b.right ||
        r.bottom > b.bottom ||
        r.left < 0 ||
        r.top < 0 ||
        r.right > win.innerWidth ||
        r.bottom > win.innerHeight
      )
        return;
      for (const x of [r.left + r.width * 0.01, r.right - r.width * 0.01])
        for (const y of [r.top + r.height * 0.01, r.bottom - r.height * 0.01]) {
          const stack = doc.elementsFromPoint(x, y);
          if (stack[0] !== node || stack[1] !== layer) return;
        }
    }
    return color;
  }

  return { paintIndex, possibleTextLayer, solidSibling };
};
