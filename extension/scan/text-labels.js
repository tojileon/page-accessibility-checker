// Contrast of a text run or a CSS-generated glyph against its resolved backdrop,
// confirmed against the viewport capture when the layout is unchanged.
globalThis.pageContrast ??= {};
globalThis.pageContrast.textLabels = function (scan) {
  const {
    stableRect,
    sampleRendered,
    measure,
    review,
    rgba,
    rgb,
    ratio,
    measuredPair,
    textThreshold,
    paintIndex,
    possibleTextLayer,
    solidSibling,
    descendantText
  } = scan;
  function labelCheck(node, style, part, rects, pseudo = '', min = textThreshold(style)) {
    const uncertain = tip => ({
      ...review(part, min + ':1', tip),
      textEvidence: true
    });
    if (!rects.length || !Array.from(rects).some(r => r.width && r.height))
      return uncertain('The text has no measurable box. Inspect its painted position.');
    const glyph = pseudo && paintIndex(node.ownerDocument).glyphs.get(node)?.[pseudo];
    if (glyph) rects = [glyph];
    // Match the original ink and the text-suppressed capture over every
    // rectangle. A sample at a single point cannot establish contrast.
    function renderedText() {
      if (
        pseudo ||
        !sampleRendered?.textBackdrop ||
        style.textShadow !== 'none' ||
        parseFloat(style.webkitTextStrokeWidth) ||
        !stableRect?.(node)
      )
        return;
      const fg = rgb(style.webkitTextFillColor || style.color);
      if (!fg) return;
      const surfaces = sampleRendered.textBackdrop(node, rects, fg);
      if (surfaces) {
        const ranked = surfaces
          .map(bg => ({ bg, value: ratio(fg, bg) }))
          .sort((a, b) => a.value - b.value);
        if (ranked[0].value >= min || ranked.at(-1).value < min) {
          const pass = ranked[0].value >= min,
            edge = pass ? ranked[0] : ranked.at(-1);
          const proof = measuredPair(fg, edge.bg, min, part + ' (verified rendered backdrop)');
          if (ranked.length > 1)
            proof.line +=
              ' Background varies across the text bounds. ' +
              (pass ? 'Minimum' : 'Maximum') +
              ' contrast shown.';
          return { ...proof, textEvidence: true, rendered: true };
        }
      }
    }
    const layer = possibleTextLayer(node, rects, pseudo);
    let sibling;
    if (layer) {
      sibling = !pseudo && solidSibling(node, layer, rects);
      if (!sibling) {
        const fg = rgb(style.webkitTextFillColor || style.color),
          bg = rgb(style.backgroundColor);
        const confirmed = renderedText();
        if (confirmed) return confirmed;
        if (
          !pseudo &&
          fg &&
          bg &&
          stableRect?.(node) &&
          sampleRendered?.confirmsLabel(node, fg, bg)
        ) {
          return {
            ...measuredPair(fg, bg, min, part + ' (source colors confirmed on screen)'),
            textEvidence: true,
            rendered: true
          };
        }
        return {
          ...uncertain(
            'Another painted layer may cross this text. Inspect the background directly behind the letters.'
          ),
          layerOverlap: true
        };
      }
    }
    if (style.textShadow !== 'none' || parseFloat(style.webkitTextStrokeWidth) > 0)
      return uncertain('Inspect the painted text stroke or shadow.');
    const ink = style.webkitTextFillColor || style.color;
    let surface;
    if (pseudo) {
      // A shifted glyph can leave a painted inline background. Verify that
      // every backdrop contributing paint still encloses the measured ink.
      if (glyph) {
        for (const text of descendantText(node)) {
          if (!text.textContent.trim()) continue;
          const range = node.ownerDocument.createRange();
          range.selectNodeContents(text);
          if (
            Array.from(range.getClientRects()).some(
              r =>
                r.left < glyph.right &&
                r.right > glyph.left &&
                r.top < glyph.bottom &&
                r.bottom > glyph.top
            )
          )
            return uncertain('The shifted symbol overlaps text in its own element.');
        }
        for (let e = node; e; e = e.parentElement) {
          const s = getComputedStyle(e);
          if (rgba(s.backgroundColor)?.[3] !== 0 || s.backgroundImage !== 'none') {
            const inset = side =>
              parseFloat(s['border' + side + 'Width']) +
              (s.backgroundClip === 'content-box' ? parseFloat(s['padding' + side]) : 0);
            if (
              !['border-box', 'padding-box', 'content-box'].includes(s.backgroundClip) ||
              s.borderRadius !== '0px' ||
              s.clipPath !== 'none' ||
              !Array.from(e.getClientRects()).some(
                r =>
                  r.left + inset('Left') <= glyph.left &&
                  r.right - inset('Right') >= glyph.right &&
                  r.top + inset('Top') <= glyph.top &&
                  r.bottom - inset('Bottom') >= glyph.bottom
              )
            )
              return uncertain('The generated glyph extends beyond its background.');
            if (rgba(s.backgroundColor)?.[3] === 1) break;
          }
        }
      }
      if (
        (style.position !== 'static' && !glyph) ||
        style.transform !== 'none' ||
        style.translate !== 'none' ||
        style.rotate !== 'none' ||
        style.scale !== 'none' ||
        style.float !== 'none' ||
        ['Top', 'Bottom', 'Left', 'Right'].some(side => parseFloat(style['margin' + side]) < 0) ||
        style.backgroundImage !== 'none' ||
        style.backgroundClip === 'text' ||
        style.opacity !== '1' ||
        style.filter !== 'none' ||
        style.maskImage !== 'none' ||
        style.mixBlendMode !== 'normal' ||
        style.backdropFilter !== 'none' ||
        style.boxShadow !== 'none'
      )
        return uncertain('Inspect the generated content at its painted position.');
      surface = rgba(style.backgroundColor);
      if (!surface) return uncertain('Inspect the background of the generated content.');
    }
    const result = measure(node, ink, min, part, surface || sibling || undefined, rects);
    // A CSS image can cover an otherwise solid background. Only resolve
    // visible, unchanged runs with pixel evidence, never off-screen text.
    if (!pseudo && result.status === 'Review needed' && sampleRendered?.textBackdrop) {
      let image = false;
      for (let el = node; el; el = el.parentElement) {
        const css = getComputedStyle(el);
        if (
          css.opacity !== '1' ||
          css.filter !== 'none' ||
          css.backgroundClip === 'text' ||
          css.maskImage !== 'none' ||
          css.mixBlendMode !== 'normal' ||
          css.backdropFilter !== 'none'
        ) {
          image = false;
          break;
        }
        if (css.backgroundImage.includes('url(')) image = true;
      }
      if (image) {
        const confirmed = renderedText();
        if (confirmed) return confirmed;
      }
    }
    return { ...result, textEvidence: true };
  }
  function generatedCheck(node, style, pseudo) {
    const content = style.content;
    // Chrome serializes CSS strings using double quotes, including resolved
    // attr() values. Accessibility alternative text after a slash is unpainted.
    const m = /^"((?:\\.|[^"\\])*)"(?:\s*\/\s*.*)?$/su.exec(content);
    if (!m && /^(?:url|image-set)\(/i.test(content)) return;
    if (m && !m[1].trim()) return;
    const value = m?.[1]
      .replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_, digits, ch) =>
        digits ? String.fromCodePoint(Math.min(0x10ffff, parseInt(digits, 16))) : ch
      )
      .trim();
    // Punctuation, digits and single letters can be meaningful text.
    const icon =
      value &&
      /^(?:[\u2190-\u21ff\u25a0-\u25ff\u2713-\u2718\ue000-\uf8ff]|\p{Extended_Pictographic}\uFE0F?)$/u.test(
        value
      );
    const min = icon ? 3 : textThreshold(style),
      part = icon ? 'Generated symbol (if meaningful)' : 'Generated text';
    // These keywords paint ordinary quotation marks using the pseudo-element's
    // text style. Counters and other generated strings still need verification.
    if (!m && !['open-quote', 'close-quote'].includes(content))
      return {
        ...review(
          part,
          min + ':1',
          'The generated text is dynamic. Check its visible color and background.'
        ),
        textEvidence: true
      };
    const result = labelCheck(node, style, part, node.getClientRects(), pseudo, min);
    if (
      icon &&
      result.status === 'Review needed' &&
      !node.childElementCount &&
      !node.textContent.trim() &&
      ['normal', 'none'].includes(
        getComputedStyle(node, pseudo === '::before' ? '::after' : '::before').content
      ) &&
      style.textShadow === 'none' &&
      !parseFloat(style.webkitTextStrokeWidth) &&
      style.opacity === '1' &&
      style.backgroundImage === 'none' &&
      style.filter === 'none' &&
      stableRect?.(node)
    ) {
      const ink = rgb(style.webkitTextFillColor || style.color);
      const bg = ink && sampleRendered?.glyphBackdrop?.(node, ink);
      if (bg)
        return {
          ...measuredPair(ink, bg, min, part + ' (rendered backdrop)'),
          textEvidence: true,
          rendered: true
        };
    }
    return result;
  }

  return { labelCheck, generatedCheck };
};
