// Inline SVG contrast, including flat SVGs that paint their own opaque backdrop.
globalThis.pageContrast ??= {};
globalThis.pageContrast.graphicSvg = function (scan) {
  const {
    level,
    review,
    measure,
    rgb,
    measuredPair,
    hex,
    ratio,
    unscaledBox,
    possibleTextLayer,
    stableRect,
    sampleRendered
  } = scan;
  // A flat SVG can define its own backdrop. Resolve direct, separated marks
  // only when their entire painted extent fits on one opaque rectangular fill.
  function flatGraphic(svg) {
    const parts = Array.from(svg.children).filter(e => !e.matches('title,desc'));
    if (
      parts.length < 2 ||
      parts.length > 48 ||
      !parts[0].matches('rect') ||
      parts.some(e => !e.matches('rect,circle,ellipse,path,polygon,polyline') || e.children.length)
    )
      return;
    if (!unscaledBox(svg) || possibleTextLayer(svg, svg.getClientRects(), '', true)) return;
    for (let e = svg; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (
        s.opacity !== '1' ||
        s.filter !== 'none' ||
        s.mixBlendMode !== 'normal' ||
        s.maskImage !== 'none' ||
        s.clipPath !== 'none' ||
        s.backdropFilter !== 'none'
      )
        return;
    }
    const plate = parts[0],
      surface = getComputedStyle(plate),
      bg = rgb(surface.fill);
    if (
      !bg ||
      surface.stroke !== 'none' ||
      !['auto', '0px'].includes(surface.rx) ||
      !['auto', '0px'].includes(surface.ry)
    )
      return;
    const bounds = plate.getBBox(),
      boxes = [],
      checks = [];
    for (const e of parts) {
      const s = getComputedStyle(e);
      if (
        s.opacity !== '1' ||
        s.fillOpacity !== '1' ||
        s.strokeOpacity !== '1' ||
        s.transform !== 'none' ||
        s.scale !== 'none' ||
        s.rotate !== 'none' ||
        s.translate !== 'none' ||
        s.filter !== 'none' ||
        s.clipPath !== 'none' ||
        s.maskImage !== 'none' ||
        s.mixBlendMode !== 'normal' ||
        s.visibility !== 'visible' ||
        s.display === 'none' ||
        s.vectorEffect !== 'none' ||
        [s.markerStart, s.markerMid, s.markerEnd].some(v => v !== 'none')
      )
        return;
      if (e === plate) continue;
      const ink = rgb(s.fill === 'none' ? s.stroke : s.fill);
      if (
        !ink ||
        (s.fill !== 'none' && s.stroke !== 'none' && s.stroke !== s.fill) ||
        (s.stroke !== 'none' && !parseFloat(s.strokeWidth))
      )
        return;
      const b = e.getBBox(),
        screen = e.getBoundingClientRect(),
        view = svg.getBoundingClientRect();
      if (
        !b.width ||
        !b.height ||
        !screen.width ||
        !screen.height ||
        screen.left < view.left ||
        screen.right > view.right ||
        screen.top < view.top ||
        screen.bottom > view.bottom
      )
        return;
      const stroke = s.stroke === 'none' ? 0 : parseFloat(s.strokeWidth);
      // A miter can extend beyond half the stroke width.
      const pad = stroke * Math.max(1, Number(s.strokeMiterlimit));
      const box = {
        left: b.x - pad,
        right: b.x + b.width + pad,
        top: b.y - pad,
        bottom: b.y + b.height + pad
      };
      if (
        box.left <= bounds.x ||
        box.right >= bounds.x + bounds.width ||
        box.top <= bounds.y ||
        box.bottom >= bounds.y + bounds.height
      )
        return;
      let adjacent = bg;
      for (const earlier of boxes.slice().reverse()) {
        if (
          earlier.right <= box.left ||
          earlier.left >= box.right ||
          earlier.bottom <= box.top ||
          earlier.top >= box.bottom
        )
          continue;
        if (
          !earlier.solid ||
          earlier.left >= box.left ||
          earlier.right <= box.right ||
          earlier.top >= box.top ||
          earlier.bottom <= box.bottom
        )
          return;
        adjacent = earlier.ink;
        break;
      }
      const solid =
        e.matches('rect') &&
        s.fill !== 'none' &&
        s.stroke === 'none' &&
        ['auto', '0px'].includes(s.rx) &&
        ['auto', '0px'].includes(s.ry);
      boxes.push({ ...box, solid, ink });
      if (hex(ink) === hex(adjacent)) return;
      const pair = measuredPair(ink, adjacent, 3, 'Graphic on SVG background');
      if (
        pair.status === 'Fail' ||
        (e.matches('path,polygon,polyline') && ratio(ink, adjacent) < (level === 'AAA' ? 7 : 4.5))
      ) {
        pair.status = 'Review needed';
        pair.line =
          pair.line.split(' · Expected:')[0] +
          ' · Expected: 3:1 for an identifying graphic. Confirm which marks are required and whether any represent text.';
      }
      if (!checks.some(c => c.line === pair.line)) checks.push({ ...pair, sourceNode: svg });
    }
    return checks;
  }
  function svgChecks(svg) {
    const checks = [];
    const add = check => checks.push({ ...check, sourceNode: svg });
    const paints = [];
    const shapes = svg.querySelectorAll('path,circle,rect,polygon,polyline,line,ellipse');
    let complex = Boolean(svg.querySelector('use,image,foreignObject,text'));
    for (const shape of shapes) {
      if (
        shape.closest('defs,symbol,mask,clipPath,pattern,marker') ||
        !shape.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      )
        continue;
      const style = getComputedStyle(shape);
      const box = shape.getBBox();
      if (!box.width && !box.height) continue;
      for (let el = shape; el && el !== svg.parentElement; el = el.parentElement) {
        const cs = getComputedStyle(el);
        if (
          cs.maskImage !== 'none' ||
          cs.clipPath !== 'none' ||
          (cs.filter !== 'none' && !(el === svg && cs.filter === 'invert(1)')) ||
          cs.markerStart !== 'none' ||
          cs.markerMid !== 'none' ||
          cs.markerEnd !== 'none'
        )
          complex = true;
      }
      for (const part of ['stroke', 'fill']) {
        if (style[part] === 'none' || parseFloat(style[part + 'Opacity']) === 0) continue;
        if (part === 'fill' && (shape.matches('line') || !box.width || !box.height)) continue;
        if (part === 'stroke' && parseFloat(style.strokeWidth) === 0) continue;
        let paint = style[part];
        const opacity = parseFloat(style[part + 'Opacity']);
        if (opacity !== 1) {
          const c = rgb(paint);
          if (!c) {
            complex = true;
            continue;
          }
          paint = 'rgba(' + c.join(', ') + ', ' + opacity + ')';
        }
        if (paint.startsWith('url(')) complex = true;
        paints.push({ shape, paint, part });
      }
    }
    if (
      !complex &&
      paints.length === 1 &&
      shapes.length === 1 &&
      getComputedStyle(svg).filter === 'invert(1)' &&
      stableRect?.(svg)
    ) {
      const ink = rgb(paints[0].paint)?.map(channel => 255 - channel);
      const bg = ink && sampleRendered?.glyphBackdrop?.(paints[0].shape, ink);
      if (bg) {
        add({
          ...measuredPair(
            ink,
            bg,
            3,
            'Icon ' + paints[0].part + ' (inverted ink on rendered backdrop)'
          ),
          rendered: true
        });
        return checks;
      }
    }
    if (getComputedStyle(svg).filter !== 'none') complex = true;
    if (complex || !paints.length || new Set(paints.map(v => v.paint)).size > 1) {
      if (!complex && paints.length) {
        const flat = flatGraphic(svg);
        if (flat?.length) return flat;
      }
      add(
        review(
          'Icon',
          '3:1 if meaningful',
          'The graphic uses mixed or unresolved paint. Inspect the meaningful shape and its immediate background.'
        )
      );
      return checks;
    }
    // Nonoverlapping shapes and overlapping opaque shapes of one color
    // share an ink/background pair. Translucent intersections can differ.
    if (paints.length > 1 && !rgb(paints[0].paint)) {
      add(review('Icon', '3:1', 'Inspect overlapping translucent SVG paint.'));
      return checks;
    }
    const results = paints.map(({ shape, paint, part }) => {
      const rects = shape.getClientRects();
      const isolated = part === 'fill' && !possibleTextLayer(svg, rects, '', true);
      return measure(shape, paint, 3, 'Icon ' + part, undefined, isolated ? rects : undefined);
    });
    results.filter((v, i) => results.findIndex(other => other.line === v.line) === i).forEach(add);
    return checks;
  }

  return { svgChecks };
};
