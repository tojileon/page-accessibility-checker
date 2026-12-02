// Text geometry: empty clips, descendant text runs and the vertical ink band of
// simple horizontal text, so adjacent lines are not treated as overlapping.
globalThis.pageContrast ??= {};
globalThis.pageContrast.textGeometry = function (scan) {
  const clippedText = new WeakMap();
  function hasEmptyClip(node) {
    if (!node) return false;
    if (!clippedText.has(node)) {
      const s = getComputedStyle(node);
      const rect = /^rect\(([-.\d]+)px, ([-.\d]+)px, ([-.\d]+)px, ([-.\d]+)px\)$/.exec(s.clip);
      const emptyRect =
        rect &&
        ['absolute', 'fixed'].includes(s.position) &&
        (+rect[3] <= +rect[1] || +rect[2] <= +rect[4]);
      clippedText.set(
        node,
        Boolean(emptyRect || s.clipPath === 'inset(50%)' || hasEmptyClip(node.parentElement))
      );
    }
    return clippedText.get(node);
  }
  function* descendantText(n) {
    const walker = n.ownerDocument.createTreeWalker(n, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) yield t;
    // Text placed directly in a shadow root renders in the host's box and style.
    yield* shadowText(n);
  }
  function shadowText(n) {
    return Array.from(n.shadowRoot?.childNodes || []).filter(t => t.nodeType === 3);
  }
  // Adjacent lines can have intersecting font boxes even when their letters
  // do not touch. Narrow only the vertical band of simple horizontal text.
  const textContexts = new WeakMap();
  function inkBands(node, text, style, rects) {
    // Canvas and CSS agree on ordinary Western glyphs once collapsible
    // line breaks are normalized. Check every distinct glyph's font metrics.
    if (style.whiteSpaceCollapse === 'collapse') text = text.replace(/[\t\r\n]+/g, ' ');
    if (
      text.length > 2048 ||
      !/^[\x20-\x7e\u00a0-\u00ff\u2010-\u201f\u2026]+$/u.test(text) ||
      !['normal', 'italic'].includes(style.fontStyle) ||
      style.fontVariantCaps !== 'normal' ||
      style.fontVariationSettings !== 'normal' ||
      style.fontStretch !== '100%' ||
      style.fontFeatureSettings !== 'normal' ||
      style.writingMode !== 'horizontal-tb' ||
      style.textTransform !== 'none' ||
      style.textEmphasisStyle !== 'none' ||
      style.textShadow !== 'none' ||
      parseFloat(style.webkitTextStrokeWidth)
    )
      return;
    let underline = false;
    for (let e = node; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      for (const part of ['::first-letter', '::first-line']) {
        const initial = getComputedStyle(e, part);
        if (
          [
            'fontFamily',
            'fontSize',
            'fontWeight',
            'fontStyle',
            'color',
            'webkitTextFillColor',
            'textShadow',
            'textTransform'
          ].some(k => initial[k] !== s[k])
        )
          return;
      }
      if (
        s.transform !== 'none' ||
        s.scale !== 'none' ||
        s.rotate !== 'none' ||
        s.translate !== 'none' ||
        s.perspective !== 'none' ||
        Number(s.zoom) !== 1
      )
        return;
      if (s.textDecorationLine !== 'none') {
        if (
          s.textDecorationLine !== 'underline' ||
          (s.textUnderlineOffset !== 'auto' && !/^[\d.]+px$/.test(s.textUnderlineOffset)) ||
          !['auto', 'from-font'].includes(s.textDecorationThickness) ||
          s.textDecorationStyle !== 'solid'
        )
          return;
        underline = true;
      }
    }
    const doc = node.ownerDocument;
    if (doc.fonts.status !== 'loaded') return;
    if (!textContexts.has(doc)) textContexts.set(doc, doc.createElement('canvas').getContext('2d'));
    const ctx = textContexts.get(doc);
    if (!ctx) return;
    ctx.font =
      style.fontStyle + ' ' + style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    const metrics = [text, ...new Set(text.trim())].map(s => ctx.measureText(s));
    const m = metrics[0],
      height = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
    if (
      metrics.some(
        a =>
          a.fontBoundingBoxAscent !== m.fontBoundingBoxAscent ||
          a.fontBoundingBoxDescent !== m.fontBoundingBoxDescent
      ) ||
      rects.some(r => Math.abs(r.height - height) > 1)
    )
      return;
    // Leave two CSS pixels for baseline rounding and rasterization.
    const top = Math.max(
      0,
      Math.floor(
        m.fontBoundingBoxAscent - Math.max(...metrics.map(a => a.actualBoundingBoxAscent)) - 2
      )
    );
    const bottom = underline
      ? 0
      : Math.max(
          0,
          Math.floor(
            m.fontBoundingBoxDescent - Math.max(...metrics.map(a => a.actualBoundingBoxDescent)) - 2
          )
        );
    if ((!top && !bottom) || rects.some(r => r.height <= top + bottom)) return;
    return rects.map(r => new DOMRect(r.x, r.y + top, r.width, r.height - top - bottom));
  }

  return { hasEmptyClip, descendantText, shadowText, inkBands };
};
