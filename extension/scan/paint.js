globalThis.pageContrast ??= {};
globalThis.pageContrast.paint = function (reuseChecks) {
  let reusedColorPairs = 0;
  const pairAssessments = new Map();
  const convertedColors = new Map();
  let colorContext;
  function rgb(value) {
    const color = rgba(value);
    if (color?.[3] === 1) return color.slice(0, 3);
  }
  const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
  const { luminance: light, ratio } = globalThis.pageContrast.color;
  // Use the browser's resolved sRGB source colors. Keep alpha until all layers
  // have been composited, including opacity applied to an entire element group.
  function rgba(value) {
    const result = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(value);
    if (result)
      return [...result.slice(1, 4).map(Number), result[4] === undefined ? 1 : Number(result[4])];
    if (value === 'transparent') return [0, 0, 0, 0];
    if (convertedColors.has(value)) return convertedColors.get(value);
    // Chrome serializes computed Color 4 values (including resolved color-mix)
    // in their color space. Draw the opaque color into sRGB, keeping the original
    // alpha separately to avoid quantization of premultiplied channels.
    const modern =
      /^((?:color|oklch|oklab|lch|lab)\([^()/]+?)(?:\s*\/\s*(none|[+\d.e-]+%?))?\)$/.exec(value);
    if (!modern) return;
    colorContext ??= new OffscreenCanvas(1, 1).getContext('2d', {
      colorSpace: 'srgb',
      willReadFrequently: true
    });
    if (!colorContext) return;
    colorContext.fillStyle = 'transparent';
    colorContext.fillStyle = modern[1] + ')';
    if (colorContext.fillStyle === 'rgba(0, 0, 0, 0)') return;
    colorContext.fillRect(0, 0, 1, 1);
    const [r, g, b] = colorContext.getImageData(0, 0, 1, 1).data;
    const alpha = modern[2] || '1';
    const color = [
      r,
      g,
      b,
      alpha === 'none' ? 0 : parseFloat(alpha) / (alpha.endsWith('%') ? 100 : 1)
    ];
    if (convertedColors.size < 4096) convertedColors.set(value, color);
    return color;
  }
  function over(front, back) {
    if (front[3] === 1) return front;
    const behind = back[3] * (1 - front[3]),
      alpha = front[3] + behind;
    if (!alpha) return [0, 0, 0, 0];
    return [...front.slice(0, 3).map((v, i) => (v * front[3] + back[i] * behind) / alpha), alpha];
  }
  function gradientBounds(image) {
    const match = /^linear-gradient\((.*)\)$/.exec(image);
    if (!match) return;
    const args = match[1].split(/,(?![^()]*\))/).map(x => x.trim());
    if (
      /^(to (?:left|right|top|bottom)(?: (?:left|right|top|bottom))?|[-\d.]+(?:deg|rad|turn|grad))$/.test(
        args[0]
      )
    )
      args.shift();
    const stops = args.map(arg => {
      const stop = /^(rgba?\([^()]+\))(?: [-\d.]+(?:%|px)){0,2}$/.exec(arg);
      return stop && rgba(stop[1]);
    });
    if (stops.length < 2 || stops.some(s => !s)) return;
    if (stops.every(s => s.every((v, i) => v === stops[0][i]))) return [stops[0], stops[0]];
    // Grayscale stops vary monotonically between each pair in sRGB and Oklab.
    // This guarantees bounds even without guessing a particular glyph position.
    if (!stops.every(s => s[3] === 1 && s[0] === s[1] && s[1] === s[2])) return;
    stops.sort((a, b) => a[0] - b[0]);
    return [stops[0], stops.at(-1)];
  }
  const canvasColors = new WeakMap();
  function canvasColor(doc) {
    if (canvasColors.has(doc)) return canvasColors.get(doc);
    // At an iframe boundary a transparent canvas may reveal the embedding
    // element or pixels behind it. Do not substitute an opaque system color.
    if (doc !== document) return;
    const probe = doc.createElement('span');
    probe.style.cssText =
      'all:initial!important;display:none!important;color:Canvas!important;color-scheme:inherit!important';
    doc.documentElement.append(probe);
    const color = rgba(getComputedStyle(probe).color);
    probe.remove();
    canvasColors.set(doc, color);
    return color;
  }
  function outsideInsetShadow(e, s, rects) {
    const shadow = /^rgba?\([^)]+\) ([-.\d]+)px ([-.\d]+)px 0px 0px inset$/.exec(s.boxShadow);
    if (
      !shadow ||
      !rects?.length ||
      e.getClientRects().length !== 1 ||
      ['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].some(k =>
        parseFloat(s['border' + k + 'Radius'])
      )
    )
      return false;
    if (!unscaledBox(e)) return false;
    const box = e.getBoundingClientRect(),
      dx = Number(shadow[1]),
      dy = Number(shadow[2]);
    const edge = k => parseFloat(s['border' + k + 'Width']) + 1;
    return Array.from(rects).every(
      r =>
        r.left >= box.left + edge('Left') + Math.max(0, dx) &&
        r.right <= box.right - edge('Right') + Math.min(0, dx) &&
        r.top >= box.top + edge('Top') + Math.max(0, dy) &&
        r.bottom <= box.bottom - edge('Bottom') + Math.min(0, dy)
    );
  }
  function unscaledBox(e) {
    for (let a = e; a; a = a.assignedSlot || a.parentElement || a.getRootNode().host) {
      const style = getComputedStyle(a);
      if (
        style.transform !== 'none' ||
        style.scale !== 'none' ||
        style.rotate !== 'none' ||
        style.perspective !== 'none' ||
        Number(style.zoom) !== 1
      )
        return false;
    }
    return true;
  }
  function outsideBackgroundImage(e, s, rects) {
    if (
      !rects?.length ||
      !s.backgroundImage.startsWith('url(') ||
      s.backgroundRepeat !== 'no-repeat' ||
      s.backgroundOrigin !== 'padding-box' ||
      s.backgroundAttachment !== 'scroll' ||
      e.getClientRects().length !== 1 ||
      !unscaledBox(e)
    )
      return false;
    const pixels = /^([\d.]+)px ([\d.]+)px$/;
    const size = pixels.exec(s.backgroundSize),
      position = pixels.exec(s.backgroundPosition);
    if (!size || !position) return false;
    const box = e.getBoundingClientRect(),
      left = box.left + parseFloat(s.borderLeftWidth) + Number(position[1]),
      top = box.top + parseFloat(s.borderTopWidth) + Number(position[2]);
    return Array.from(rects).every(
      r =>
        r.right < left - 1 ||
        r.left > left + Number(size[1]) + 1 ||
        r.bottom < top - 1 ||
        r.top > top + Number(size[2]) + 1
    );
  }
  let tiles = new Map();
  async function prepareBackdrops(targets) {
    tiles = await globalThis.pageContrast.solidImages(targets);
  }
  function solidBackdrop(e, s, rects) {
    const tile = tiles.get(s.backgroundImage);
    if (
      !tile ||
      !rects?.length ||
      e.ownerDocument !== document ||
      e === document.body ||
      e === document.documentElement ||
      s.backgroundOrigin !== 'padding-box' ||
      s.backgroundAttachment !== 'scroll' ||
      s.backgroundSize !== 'auto' ||
      s.backgroundBlendMode !== 'normal' ||
      s.backgroundClip !== 'border-box' ||
      e.getClientRects().length !== 1 ||
      !unscaledBox(e) ||
      ['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].some(corner =>
        parseFloat(s['border' + corner + 'Radius'])
      )
    )
      return;
    const box = e.getBoundingClientRect();
    let left = box.left + parseFloat(s.borderLeftWidth),
      right = box.right - parseFloat(s.borderRightWidth),
      top = box.top + parseFloat(s.borderTopWidth),
      bottom = box.bottom - parseFloat(s.borderBottomWidth);
    if (s.backgroundRepeat === 'repeat-y') {
      if (!/^-?[\d.]+px$/.test(s.backgroundPositionX)) return;
      const x = left + parseFloat(s.backgroundPositionX);
      left = Math.max(left, x);
      right = Math.min(right, x + tile.width);
    } else if (s.backgroundRepeat === 'repeat-x') {
      if (!/^-?[\d.]+px$/.test(s.backgroundPositionY)) return;
      const y = top + parseFloat(s.backgroundPositionY);
      top = Math.max(top, y);
      bottom = Math.min(bottom, y + tile.height);
    } else if (s.backgroundRepeat !== 'repeat') return;
    if (
      Array.from(rects).every(
        r =>
          r.left >= left + 1 && r.right <= right - 1 && r.top >= top + 1 && r.bottom <= bottom - 1
      )
    )
      return tile.color;
  }
  function paintSamples(n, ink, ignoreOwnImage, allowGroupOpacity, initialSurface, rects) {
    const clear = [0, 0, 0, 0];
    const bg = initialSurface || clear;
    const samples = [0, 1].map(() => ({ fg: over(ink, bg), bg }));
    let variable = false;
    for (
      let e = n;
      e;
      e =
        e.assignedSlot ||
        e.parentElement ||
        e.getRootNode().host ||
        e.ownerDocument.defaultView.frameElement
    ) {
      const s = getComputedStyle(e),
        opacity = Number(s.opacity);
      if (
        s.filter !== 'none' ||
        s.mixBlendMode !== 'normal' ||
        s.maskImage !== 'none' ||
        (!allowGroupOpacity && opacity !== 1)
      )
        return;
      if (samples.some(p => p.bg[3] !== 1 || p.fg[3] !== 1)) {
        if (
          s.backgroundClip === 'text' ||
          (/\binset\b/.test(s.boxShadow) &&
            !(e.ownerDocument === n.ownerDocument && outsideInsetShadow(e, s, rects)))
        )
          return;
        const color = rgba(s.backgroundColor);
        if (!color) return;
        let surfaces = [color, color];
        if (
          s.backgroundImage !== 'none' &&
          !(e === n && ignoreOwnImage) &&
          !(e.ownerDocument === n.ownerDocument && outsideBackgroundImage(e, s, rects))
        ) {
          const solid = solidBackdrop(e, s, rects);
          const bounds = solid ? [solid, solid] : gradientBounds(s.backgroundImage);
          if (!bounds || s.backgroundBlendMode !== 'normal') return;
          if (bounds[0] !== bounds[1]) {
            if (variable || !allowGroupOpacity) return;
            variable = true;
          }
          surfaces = bounds.map(stop => over(stop, color));
          // A positioned/resized gradient can leave some of the box uncovered.
          if (
            bounds[0] !== bounds[1] &&
            (s.backgroundSize !== 'auto' || s.backgroundRepeat !== 'repeat')
          )
            return;
          if (
            !solid &&
            bounds[0] === bounds[1] &&
            s.backgroundRepeat !== 'repeat' &&
            (s.backgroundSize !== 'auto' || s.backgroundPosition !== '0% 0%')
          )
            return;
        }
        if (s.backdropFilter !== 'none' && surfaces.some(color => color[3] < 1)) return;
        for (const [i, sample] of samples.entries()) {
          sample.fg = over(sample.fg, surfaces[i]);
          sample.bg = over(sample.bg, surfaces[i]);
        }
      }
      if (opacity !== 1) {
        for (const sample of samples) {
          sample.fg = [...sample.fg.slice(0, 3), sample.fg[3] * opacity];
          sample.bg = [...sample.bg.slice(0, 3), sample.bg[3] * opacity];
        }
      }
      // An implicitly transparent iframe can reveal parent content. Only traverse
      // across a frame boundary when its document already supplies opaque paint.
      if (
        e === e.ownerDocument.documentElement &&
        e.ownerDocument !== document &&
        samples.some(p => p.bg[3] !== 1 || p.fg[3] !== 1)
      )
        return;
    }
    const fallback = samples.some(p => p.bg[3] !== 1 || p.fg[3] !== 1)
      ? canvasColor(n.ownerDocument)
      : null;
    function finalColor(color) {
      if (color[3] !== 1 && !fallback) return;
      return (color[3] === 1 ? color : over(color, fallback)).slice(0, 3).map(Math.round);
    }
    const pairs = samples.map(p => ({
      fg: finalColor(p.fg),
      bg: finalColor(p.bg)
    }));
    if (pairs.some(p => !p.bg || !p.fg)) return;
    return pairs;
  }
  function background(n, ignoreOwnImage = false) {
    return paintSamples(n, [0, 0, 0, 0], ignoreOwnImage, false)?.[0].bg;
  }
  const review = (part, expected, tip) => ({
    status: 'Review needed',
    line: part + ' · Expected: ' + expected + ' · ' + tip
  });
  function measure(node, paint, min, part, initialSurface, rects) {
    const ink = rgba(paint);
    const pair = ink && paintSamples(node, ink, false, true, initialSurface, rects);
    if (!pair)
      return review(
        part,
        min + ':1',
        'Unresolved foreground, backdrop or paint effect. Sample the adjacent colors.'
      );
    const [a, b] = pair;
    if (hex(a.fg) !== hex(b.fg))
      return review(
        part,
        min + ':1',
        'Translucent paint varies across the gradient. Inspect the glyph locally.'
      );
    if (hex(a.bg) === hex(b.bg)) return measuredPair(a.fg, a.bg, min, part);
    const endpoints = [ratio(a.fg, a.bg), ratio(a.fg, b.bg)];
    const crosses = (light(a.fg) - light(a.bg)) * (light(a.fg) - light(b.bg)) <= 0;
    const lower = crosses ? 1 : Math.min(...endpoints),
      upper = Math.max(...endpoints);
    const status = lower >= min ? 'Pass' : upper < min ? 'Fail' : 'Review needed';
    const advice =
      status === 'Pass'
        ? 'All gradient shades meet the threshold.'
        : status === 'Fail'
          ? 'Change the foreground or use a higher-contrast background.'
          : 'Sample the background directly beside the glyph.';
    return {
      status,
      line:
        part +
        ' · Contrast bounds: ' +
        lower.toFixed(3) +
        '–' +
        upper.toFixed(3) +
        ':1 (' +
        hex(a.fg) +
        ' on ' +
        hex(a.bg) +
        ' through ' +
        hex(b.bg) +
        ') · Expected: ' +
        min +
        ':1 · ' +
        advice
    };
  }
  function measuredPair(fg, bg, min, part) {
    // Cache only the numeric paint evidence. Applicability, state association
    // and the label for this particular control are still evaluated locally.
    const fgHex = hex(fg),
      bgHex = hex(bg),
      key = fgHex + '|' + bgHex + '|' + min;
    let evidence = reuseChecks && pairAssessments.get(key);
    if (evidence) reusedColorPairs++;
    else {
      const value = ratio(fg, bg),
        ok = value >= min;
      const replacement = light(bg) > 0.179 ? [0, 0, 0] : [255, 255, 255];
      evidence = {
        status: ok ? 'Pass' : 'Fail',
        text:
          ' · Current: ' +
          value.toFixed(3) +
          ':1 (' +
          fgHex +
          ' on ' +
          bgHex +
          ') · Expected: ' +
          min +
          ':1 · ' +
          (ok
            ? 'Keep this contrast.'
            : (ratio(replacement, bg) < min
                ? 'Change the background as well. Best foreground here: '
                : 'Aim for a painted foreground of ') +
              hex(replacement) +
              ' on this background (' +
              ratio(replacement, bg).toFixed(2) +
              ':1).')
      };
      if (reuseChecks && pairAssessments.size < 4096) pairAssessments.set(key, evidence);
    }
    return {
      status: evidence.status,
      line: part + evidence.text,
      foreground: fg.slice(),
      background: bg.slice()
    };
  }

  return {
    rgb,
    hex,
    light,
    ratio,
    rgba,
    gradientBounds,
    prepareBackdrops,
    canvasColor,
    unscaledBox,
    background,
    review,
    measure,
    measuredPair,
    get reusedColorPairs() {
      return reusedColorPairs;
    }
  };
};
