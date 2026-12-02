globalThis.pageContrast ??= {};
globalThis.pageContrast.imagePixels = function (
  reuseChecks,
  { review, measuredPair, ratio, hex, light }
) {
  let reusedImages = 0;
  const sourceCache = new Map();
  function loadSource(url, doc) {
    const key = doc.baseURI + '|' + url;
    if (!sourceCache.has(key))
      sourceCache.set(
        key,
        new Promise(resolve => {
          const image = doc.createElement('img');
          const timer = setTimeout(() => resolve(null), 1500);
          image.onload = () => {
            clearTimeout(timer);
            resolve(image);
          };
          image.onerror = () => {
            clearTimeout(timer);
            resolve(null);
          };
          image.src = url;
        })
      );
    return sourceCache.get(key);
  }
  // Each occurrence is sampled afresh. Cache the palette calculation only
  // when crop size, backdrop and the actual displayed source-region bytes match.
  // Limit retained samples to 4 MiB for pages with many distinct images.
  const imageAssessments = new Map();
  let nextImageId = 0;
  function inspectImage(image, bg, part, crop, declaredInk = null, palette = null, display = null) {
    const manual = reason => review(part, '3:1 if meaningful', reason);
    if (!image?.naturalWidth)
      return manual(
        'The image has no decoded pixels yet. Bring it into view, wait for loading and rescan.'
      );
    if (!bg)
      return manual(
        'The adjacent background could not be isolated. Sample beside the meaningful mark.'
      );
    const [x, y, w, h] = crop || [0, 0, image.naturalWidth, image.naturalHeight];
    if (w * h > 262144) return manual('Large image: select the meaningful icon region manually.');
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    let pixels;
    try {
      ctx.drawImage(image, x, y, w, h, 0, 0, w, h);
      pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    } catch (error) {
      return manual(
        error.name === 'SecurityError'
          ? 'Browser origin restrictions prevent reading this image’s pixels. Identify the meaningful mark and sample it on screen.'
          : 'Browser pixel access unavailable. Use the manual picker.'
      );
    }
    // An extensionless URL can contain a vector. Sparse antialiased samples
    // of an unknown vector do not establish its authored stroke color.
    const src = image.currentSrc || image.src;
    const mayBeVector = !/^data:image\/(png|jpeg|webp|gif|avif|bmp)[;,]/i.test(src);
    const vectorResource =
      /\.svg(?:\.(?:xhtml|jsf|faces))?(?:[?#]|$)|^data:image\/svg\+xml|[?&](?:name|resource)=[^&]*\.svg(?:&|$)/i.test(
        src
      );
    function analyze() {
      // Corroborate the SVG declaration with the decoded alpha mask. This
      // also works for thin strokes with no completely opaque center pixel.
      if (declaredInk) {
        let painted = false,
          clear = false,
          matched = true;
        for (let i = 0; i < pixels.length && matched; i += 4) {
          const alpha = pixels[i + 3];
          if (!alpha) {
            clear = true;
            continue;
          }
          painted = true;
          matched = declaredInk.every(
            (c, k) =>
              Math.abs(Math.round((c * alpha) / 255) - Math.round((pixels[i + k] * alpha) / 255)) <=
              1
          );
        }
        if (painted && clear && matched)
          return measuredPair(declaredInk, bg, 3, part + ' (declared SVG ink)');
      }
      const result = assessPixels(pixels, w, h, bg, part, mayBeVector, palette);
      if (palette?.length) {
        const colors = [bg, ...palette];
        const dark = bg.map((_, i) => Math.min(...colors.map(c => c[i])));
        const bright = bg.map((_, i) => Math.max(...colors.map(c => c[i])));
        const maximum = ratio(dark, bright);
        if (maximum < 3)
          return {
            status: 'Fail',
            line:
              part +
              ' · Current: at most ' +
              (Math.ceil(maximum * 1000) / 1000).toFixed(3) +
              ':1 across the SVG source colors and backdrop · Expected: 3:1 if meaningful · Increase the contrast of the identifying shape.',
            sourceBackdrop: hex(bg)
          };
      }
      if (crop && vectorResource && result.status === 'Review needed' && w * h * 16 <= 65536) {
        const plane = document.createElement('canvas');
        plane.width = w * 4;
        plane.height = h * 4;
        const c = plane.getContext('2d');
        c.drawImage(image, x, y, w, h, 0, 0, plane.width, plane.height);
        const high = c.getImageData(0, 0, plane.width, plane.height).data;
        let ink = null,
          cores = 0;
        for (let i = 0; i < high.length; i += 4) {
          if (high[i + 3] !== 255) continue;
          ink ||= Array.from(high.subarray(i, i + 3));
          cores++;
        }
        // A thin vector may have no solid pixel at 1x. Both crops must
        // contain clear pixels and agree with the same opaque ink at 4x.
        function sameInk(bytes) {
          let clear = false,
            strong = false;
          for (let i = 0; i < bytes.length; i += 4) {
            const alpha = bytes[i + 3];
            if (!alpha) {
              clear = true;
              continue;
            }
            if (!ink.every((v, k) => Math.abs(((bytes[i + k] - v) * alpha) / 255) <= 1))
              return false;
            if (alpha >= 192) strong = true;
          }
          return clear && strong;
        }
        if (cores >= 3 && sameInk(high) && sameInk(pixels))
          return {
            ...measuredPair(ink, bg, 3, part + ' (verified SVG crop)'),
            sourceBackdrop: hex(bg)
          };
      }
      if (result.status === 'Review needed' && display && vectorResource && !crop) {
        const [dw, dh] = display;
        if (dw >= 4 && dh >= 4 && dw <= 96 && dh <= 96 && (dw !== w || dh !== h)) {
          const sized = document.createElement('canvas');
          sized.width = dw + 4;
          sized.height = dh + 4;
          const c = sized.getContext('2d');
          c.drawImage(image, 2, 2, dw, dh);
          const bytes = c.getImageData(0, 0, sized.width, sized.height).data;
          const sample = globalThis.pageContrast?.analyzeIconPixels?.(
            bytes,
            sized.width,
            sized.height,
            bg,
            { source: true }
          );
          // A resampled low value could reflect a softened edge. Require a
          // proved solid glyph and corroborating source paint for this pass.
          if (
            sample?.verified &&
            ratio(sample.foreground, sample.background) >= 3 &&
            palette?.some(color => hex(color) === hex(sample.foreground))
          ) {
            return {
              ...measuredPair(
                sample.foreground,
                sample.background,
                3,
                part + ' (displayed SVG glyph)'
              ),
              sourceBackdrop: hex(bg)
            };
          }
        }
      }
      if (result.status === 'Fail' && vectorResource) {
        // Verify a below-threshold crop at higher resolution. Thin vector
        // strokes can produce only faint edge pixels at the intrinsic size.
        if (w * h * 16 <= 262144) {
          const large = document.createElement('canvas');
          large.width = w * 4;
          large.height = h * 4;
          const c = large.getContext('2d');
          c.drawImage(image, x, y, w, h, 0, 0, large.width, large.height);
          const high = assessPixels(
            c.getImageData(0, 0, large.width, large.height).data,
            large.width,
            large.height,
            bg,
            part,
            true
          );
          if (high.status === 'Fail') return { ...result, sourceBackdrop: hex(bg) };
        }
        return {
          ...review(
            part,
            '3:1',
            'Current decoded pixels fall below 3:1. Confirm the thin or unresolved SVG paint at the displayed size.'
          ),
          sourceBackdrop: hex(bg)
        };
      }
      return { ...result, sourceBackdrop: hex(bg) };
    }
    if (!reuseChecks || pixels.byteLength > 65536) return analyze();
    // URLs may be extensionless and two resources can have identical paint.
    // Re-read each decoded frame and compare exact bytes, including alpha.
    // Hash only to select a candidate; equality is verified below.
    let hash = 2166136261;
    for (const channel of pixels) hash = Math.imul(hash ^ channel, 16777619);
    const key = JSON.stringify([
      w,
      h,
      bg,
      part,
      hash,
      declaredInk,
      palette,
      mayBeVector,
      vectorResource,
      display,
      crop && vectorResource ? [src, x, y] : null
    ]);
    const cached = imageAssessments.get(key);
    if (cached && cached.pixels.every((v, i) => v === pixels[i])) {
      reusedImages++;
      return { ...cached.result, imageId: cached.id };
    }
    const result = analyze();
    if (!cached && imageAssessments.size === 64)
      imageAssessments.delete(imageAssessments.keys().next().value);
    const id = ++nextImageId;
    imageAssessments.set(key, { pixels, result: { ...result }, id });
    return { ...result, imageId: id };
  }
  function assessPixels(pixels, w, h, bg, part, mayBeVector, palette) {
    const manual = reason => review(part, '3:1 if meaningful', reason);
    const colors = new Map();
    let clear = false;
    for (let i = 0; i < pixels.length; i += 4) {
      const alpha = pixels[i + 3];
      if (alpha === 0) {
        clear = true;
        continue;
      }
      const color = Array.from(pixels.subarray(i, i + 3));
      const key = hex(color);
      const old = colors.get(key);
      if (!old || alpha > old.alpha) colors.set(key, { color, alpha });
    }
    if (!colors.size)
      return manual('The image has no visible pixels. Check whether the icon is missing.');
    const pairs = Array.from(colors.values(), ({ color, alpha }) =>
      color.map((v, i) => Math.round((v * alpha + bg[i] * (255 - alpha)) / 255))
    );
    // Reading premultiplied edge pixels can shift RGB slightly. Only infer
    // monochrome source ink when every nontransparent pixel is consistent
    // with a fully opaque reference at its own alpha precision.
    if (clear && pairs.length > 1) {
      const opaque = Array.from(colors.values()).filter(c => c.alpha === 255);
      if (opaque.length === 1) {
        const ink = opaque[0].color;
        const consistent = Array.from(colors.values()).every(({ color, alpha }) =>
          color.every(
            (v, i) =>
              Math.abs(Math.round((v * alpha) / 255) - Math.round((ink[i] * alpha) / 255)) === 0
          )
        );
        if (consistent) return measuredPair(ink, bg, 3, part);
      }
    }
    if (clear && pairs.length === 1) {
      const only = colors.values().next().value;
      if (
        !mayBeVector ||
        only.alpha === 255 ||
        ratio(only.color, bg) < 3 ||
        ratio(pairs[0], bg) >= 3
      )
        return measuredPair(pairs[0], bg, 3, part);
    }
    // A fully opaque bitmap with a uniform perimeter has its own backdrop.
    let localBackdrop = clear ? bg : null;
    if (!clear) {
      const edge = Array.from(pixels.subarray(0, 3));
      let uniform = true;
      for (let i = 0; i < pixels.length && uniform; i += 4) {
        const x = (i / 4) % w,
          y = Math.floor(i / 4 / w);
        const border = x === 0 || y === 0 || x === w - 1 || y === h - 1;
        uniform = pixels[i + 3] === 255 && (!border || edge.every((v, k) => pixels[i + k] === v));
      }
      if (uniform && colors.size === 2) {
        const ink = Array.from(colors.values()).find(v => hex(v.color) !== hex(edge));
        return measuredPair(ink.color, edge, 3, part + ' (internal background)');
      }
      if (uniform) localBackdrop = edge;
    }
    const analyze = globalThis.pageContrast?.analyzeIconPixels;
    const sourceOptions = { source: true, declaredInk: palette || [] };
    let local = localBackdrop && analyze?.(pixels, w, h, localBackdrop, sourceOptions);
    // A tightly cropped asset may have no clear perimeter at its intrinsic
    // size. Reconstruct the adjacent surface without scrolling or resampling
    // the icon. Keep the same silhouette and anti-alias checks as the viewport.
    if (!local?.verified && analyze && w * h <= 4096 && colors.size > 1) {
      const surface = localBackdrop || bg,
        width = w + 4,
        height = h + 4;
      const padded = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < h; y++)
        padded.set(pixels.subarray(y * w * 4, (y + 1) * w * 4), ((y + 2) * width + 2) * 4);
      const proof = analyze(padded, width, height, surface, sourceOptions);
      if (proof?.verified) local = proof;
    }
    if (local?.verified)
      return measuredPair(local.foreground, local.background, 3, part + ' (local icon background)');
    const enclosed = globalThis.pageContrast?.enclosedGlyph?.(pixels, w, h, localBackdrop || bg);
    if (enclosed) {
      const { symbol, boundary } = enclosed;
      const mark = measuredPair(
        symbol.foreground,
        symbol.background,
        3,
        part + ' (symbol inside icon)'
      );
      const edge = measuredPair(boundary.foreground, boundary.background, 3, 'Icon boundary');
      const status = mark.status === edge.status ? mark.status : 'Review needed';
      return {
        status,
        line:
          mark.line +
          ' ' +
          edge.line +
          (status === 'Review needed'
            ? ' Identify whether the symbol or the boundary conveys the required information.'
            : '')
      };
    }
    // Test the widest possible pair, including internal backgrounds. A range
    // measured only against the page cannot rule out a passing internal pair.
    const bgLight = light(bg) + 0.05;
    let darkest = bg,
      lightest = bg,
      minLight = bgLight,
      maxLight = bgLight,
      low = Infinity,
      high = 0;
    let previous = -1;
    for (let i = 0; i < pixels.length; i += 4) {
      const a = pixels[i + 3];
      if (!a) continue;
      const color = bg.map((channel, k) =>
        Math.round((pixels[i + k] * a + channel * (255 - a)) / 255)
      );
      const packed = (color[0] << 16) | (color[1] << 8) | color[2];
      if (previous === packed) continue;
      previous = packed;
      const luminance = light(color) + 0.05;
      if (luminance < minLight) {
        minLight = luminance;
        darkest = color;
      }
      if (luminance > maxLight) {
        maxLight = luminance;
        lightest = color;
      }
      const againstBg = Math.max(luminance, bgLight) / Math.min(luminance, bgLight);
      low = Math.min(low, againstBg);
      high = Math.max(high, againstBg);
    }
    const upper = maxLight / minLight;
    if (upper < 3) {
      const bound = (Math.ceil(upper * 1000) / 1000).toFixed(3);
      if (mayBeVector) {
        let minInk = minLight,
          maxInk = maxLight;
        for (const { color, alpha } of colors.values()) {
          if (alpha === 255) continue;
          const luminance = light(color) + 0.05;
          minInk = Math.min(minInk, luminance);
          maxInk = Math.max(maxInk, luminance);
        }
        if (maxInk / minInk >= 3)
          return manual(
            'Current decoded pixels: at most ' +
              bound +
              ':1. A translucent edge could conceal a stronger vector stroke. Inspect its authored paint.'
          );
      }
      return {
        status: 'Fail',
        line:
          part +
          ' · Current: at most ' +
          bound +
          ':1 across decoded pixels and backdrop (darkest ' +
          hex(darkest) +
          ', lightest ' +
          hex(lightest) +
          ') · Expected: 3:1 if meaningful · Increase the contrast between the identifying shape and its adjacent color.'
      };
    }
    return {
      ...manual(
        'Current decoded range against ' +
          hex(bg) +
          ': ' +
          low.toFixed(3) +
          '–' +
          high.toFixed(3) +
          ':1. ' +
          'This includes softened edges and multiple paints. Identify which adjoining colors form the required shape.'
      ),
      range: [low, high]
    };
  }

  return {
    loadSource,
    inspectImage,
    get reusedImages() {
      return reusedImages;
    }
  };
};
