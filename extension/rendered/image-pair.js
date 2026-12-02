// Screenshot image pairs for compact images: compare the viewport with the image
// shown, hidden and restored. Installs sampleIcon.imagePair on the rendered sampler.
globalThis.pageContrast ??= {};
globalThis.pageContrast.addImagePair = ({
  sampleIcon,
  backdrop,
  restored,
  ctx,
  scaleX,
  scaleY,
  covered
}) => {
  const { pack, unpack, isBlend } = globalThis.pageContrast.pixels;
  const { luminance } = globalThis.pageContrast.color;
  // Find one repeatable edge in the visible portion of an image. A local
  // pair never establishes a verdict for the rest of the graphic.
  function localImageEdge(grid, under, w, h) {
    const pairs = new Map();
    for (const horizontal of [true, false]) {
      const length = horizontal ? w : h,
        breadth = horizontal ? h : w;
      const index = (x, y) => (horizontal ? y * w + x : x * w + y);
      for (let y = 0; y + 1 < breadth; y++)
        for (let x = 0; x + 3 < length; x++) {
          const start = index(x, y),
            a = grid[start];
          if (a < 0 || grid[index(x + 1, y)] !== a) continue;
          for (let gap = 0; gap <= 3 && x + 3 + gap < length; gap++) {
            const b = grid[index(x + 2 + gap, y)];
            if (b < 0 || a === b || grid[index(x + 3 + gap, y)] !== b) continue;
            const ca = unpack(a),
              cb = unpack(b),
              surface = under[start];
            let supported = true;
            for (let dy = 0; dy < 2 && supported; dy++)
              for (let dx = 0; dx < 4 + gap; dx++) {
                const j = index(x + dx, y + dy),
                  v = grid[j];
                if (
                  under[j] !== surface ||
                  v < 0 ||
                  (dx < 2 ? v !== a : dx >= 2 + gap ? v !== b : !isBlend(unpack(v), ca, cb))
                ) {
                  supported = false;
                  break;
                }
              }
            if (!supported) continue;
            const key = Math.min(a, b) + ',' + Math.max(a, b);
            if (!pairs.has(key))
              pairs.set(key, { foreground: ca, background: cb, localEdge: true });
            if (pairs.size > 1)
              return {
                ambiguous: true,
                reason:
                  'Several distinct solid-color boundaries are visible. Select the meaningful boundary.'
              };
          }
        }
    }
    return pairs.values().next().value;
  }
  // A textured image can have a repeatable edge without two identical
  // 2-by-2 color blocks. Verify both scanlines, including any blended fringe.
  function exposedImageEdge(grid, under, w, h) {
    let best;
    const patch = (a, b, c, d) => {
      const colors = [a, b, c, d].map(unpack);
      const spread = Math.max(
        ...[0, 1, 2].map(k => {
          const channel = colors.map(rgb => rgb[k]);
          return Math.max(...channel) - Math.min(...channel);
        })
      );
      if (spread > 16) return;
      const light = colors.map(luminance);
      return { colors, light, min: Math.min(...light), max: Math.max(...light) };
    };
    for (const horizontal of [true, false]) {
      const across = horizontal ? 1 : w,
        along = horizontal ? w : 1;
      const length = horizontal ? w : h,
        breadth = horizontal ? h : w;
      // A sloping boundary can move by one pixel on the next scanline.
      for (const shift of [-1, 0, 1])
        for (const gap of [0, 1, 2]) {
          const next = along + shift * across;
          const offsets = [
            0,
            next,
            across,
            across + next,
            (2 + gap) * across,
            (2 + gap) * across + next,
            (3 + gap) * across,
            (3 + gap) * across + next
          ];
          for (let line = 0; line + 1 < breadth; line++)
            for (
              let pos = Math.max(0, -shift);
              pos + 3 + gap + Math.max(0, shift) < length;
              pos++
            ) {
              const start = line * along + pos * across;
              if (grid[start] < 0) continue;
              const cells = offsets.map(offset => start + offset);
              if (cells.some(i => grid[i] < 0 || under[i] < 0)) continue;
              const colors = cells.map(i => grid[i]);
              const left = patch(...colors.slice(0, 4)),
                right = patch(...colors.slice(4));
              if (!left || !right) continue;
              const [dark, bright] = left.min < right.min ? [left, right] : [right, left];
              // Reject gradual ramps and overlapping luminance ranges.
              if (
                bright.min - dark.max <=
                2 * Math.max(dark.max - dark.min, bright.max - bright.min)
              )
                continue;
              const supported = [0, 1].every(row => {
                const oldA = luminance(unpack(under[cells[2 + row]])),
                  oldB = luminance(unpack(under[cells[4 + row]]));
                if (Math.abs(oldA - oldB) > 0.25 * Math.abs(left.light[2 + row] - right.light[row]))
                  return false;
                for (let k = 1; k <= gap; k++) {
                  const mid = grid[cells[2 + row] + k * across];
                  if (mid < 0 || !isBlend(unpack(mid), left.colors[2 + row], right.colors[row]))
                    return false;
                }
                return true;
              });
              if (!supported) continue;
              const contact = [0, 1].map(row => {
                const first = left.light[2 + row] + 0.05,
                  second = right.light[row] + 0.05;
                return Math.max(first, second) / Math.min(first, second);
              });
              const row = contact[0] <= contact[1] ? 0 : 1,
                score = contact[row];
              if (score < 1.05 || (best && score <= best.score)) continue;
              best = {
                foreground: left.colors[2 + row],
                background: right.colors[row],
                score,
                companion: contact[1 - row],
                localEdge: true,
                exposed: true
              };
            }
        }
    }
    return best;
  }
  sampleIcon.imagePair = (node, compareHidden = false, isolated = false) => {
    const r = node.getBoundingClientRect(),
      style = getComputedStyle(node);
    if (
      !node.matches('img') ||
      !node.complete ||
      !node.naturalWidth ||
      node.getRootNode() !== document ||
      r.width < 12 ||
      r.height < 12 ||
      r.width > 96 ||
      r.height > 96 ||
      r.left < 0 ||
      r.top < 0 ||
      r.right > innerWidth ||
      r.bottom > innerHeight
    )
      return { reason: 'The image is outside the supported viewport crop or has not decoded.' };
    if (covered(node, r)) return { reason: 'A pointer-inert layer crosses the image crop.' };
    if (compareHidden && !backdrop) return { reason: 'The paired screenshot was unavailable.' };
    const translucent = Number(style.opacity) > 0 && Number(style.opacity) < 1;
    if (translucent && !compareHidden)
      return { reason: 'Translucent image pixels require a paired capture.' };
    let radius = 0;
    for (let e = node; e; e = e.parentElement) {
      const s = getComputedStyle(e),
        box = e.getBoundingClientRect();
      if (
        s.filter !== 'none' ||
        s.maskImage !== 'none' ||
        s.clipPath !== 'none' ||
        s.mixBlendMode !== 'normal' ||
        (s.opacity !== '1' && !(e === node && translucent)) ||
        s.transform !== 'none' ||
        s.scale !== 'none' ||
        s.rotate !== 'none' ||
        s.translate !== 'none' ||
        s.perspective !== 'none' ||
        Number(s.zoom) !== 1
      )
        return {
          reason: 'A filter, transform, clip, opacity or blend effect changes the rendered image.'
        };
      if (e !== node && s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      if (
        e !== node &&
        (box.x !== r.x || box.y !== r.y || box.width !== r.width || box.height !== r.height)
      )
        continue;
      const corners = ['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].map(
        k => s['border' + k + 'Radius']
      );
      if (!corners.every(v => v === corners[0]) || !/^[\d.]+(?:px|%)$/.test(corners[0]))
        return { reason: 'The shape of the image clip is unresolved.' };
      if (corners[0].endsWith('%') && r.width !== r.height)
        return { reason: 'The elliptical image clip is unresolved.' };
      radius = Math.max(
        radius,
        Math.min(
          r.width / 2,
          r.height / 2,
          parseFloat(corners[0]) * (corners[0].endsWith('%') ? r.width / 100 : 1)
        )
      );
    }
    if (
      ['Top', 'Left', 'Bottom', 'Right'].some(
        k => parseFloat(style['border' + k + 'Width']) || parseFloat(style['padding' + k])
      )
    )
      return { reason: 'The image has its own border or padding.' };
    const x = Math.ceil(r.left * scaleX),
      y = Math.ceil(r.top * scaleY);
    const w = Math.floor(r.right * scaleX) - x,
      h = Math.floor(r.bottom * scaleY) - y;
    if (w < 8 || h < 8 || w * h > 65536) return;
    const data = ctx.getImageData(x, y, w, h).data,
      grid = new Int32Array(w * h).fill(-1),
      colors = new Map(),
      cores = new Set();
    const hidden = compareHidden && backdrop.getImageData(x, y, w, h).data;
    if (isolated) {
      const after = restored?.getImageData(x, y, w, h).data;
      if (!after || !data.every((v, i) => v === after[i]))
        return { reason: 'The image crop changed between the two visible captures.' };
    }
    let behind,
      uneven = false,
      blocked = false;
    const under = hidden && new Int32Array(w * h).fill(-1);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const px = (x + i + 0.5) / scaleX,
          py = (y + j + 0.5) / scaleY;
        const dx = radius - Math.min(px - r.left, r.right - px),
          dy = radius - Math.min(py - r.top, r.bottom - py);
        if (
          radius &&
          Math.hypot(Math.max(0, dx), Math.max(0, dy)) >
            radius - Math.min(radius, 1.5 * Math.max(1 / scaleX, 1 / scaleY))
        )
          continue;
        if (document.elementFromPoint(px, py) !== node) {
          blocked = true;
          continue;
        }
        // The hidden capture removes all sampled images in the tile.
        // Exclude any composited pixels that could include a second image.
        if (
          translucent &&
          !isolated &&
          document.elementsFromPoint(px, py).some(e => e !== node && e.matches('img'))
        ) {
          blocked = true;
          continue;
        }
        const pos = j * w + i,
          k = pos * 4,
          v = pack(data[k], data[k + 1], data[k + 2]);
        if (hidden) {
          const surface = pack(hidden[k], hidden[k + 1], hidden[k + 2]);
          under[pos] = surface;
          if (behind !== undefined && behind !== surface) uneven = true;
          behind = surface;
        }
        grid[pos] = v;
        colors.set(v, (colors.get(v) || 0) + 1);
        if (i && j && grid[pos - 1] === v && grid[pos - w] === v && grid[pos - w - 1] === v)
          cores.add(v);
      }
    function unresolved(reason) {
      // Only the paired capture can prove the boundary was painted by
      // this image. Never infer a local pair from colors alone.
      return (under && cores.size >= 2 && localImageEdge(grid, under, w, h)) || { reason };
    }
    if (blocked) {
      if (!isolated)
        return {
          occluded: true,
          reason:
            'Another element covers part of the image. An isolated capture is needed to verify its contribution.'
        };
      const fallback = unresolved('No repeatable edge was verified in the exposed pixels.');
      if (fallback.foreground) return fallback;
      const edge = !fallback.ambiguous && exposedImageEdge(grid, under, w, h);
      if (edge) return edge;
      // A shown-hidden-shown comparison also sees through transparent
      // portions of overlapping elements that intercept DOM hit testing.
      // This interval describes only the pixels visibly changed by the mask.
      let count = 0,
        low = Infinity,
        high = -Infinity,
        dark,
        bright;
      const changed = new Int32Array(w * h).fill(-1);
      for (let pos = 0; pos < w * h; pos++) {
        const k = 4 * pos,
          v = pack(data[k], data[k + 1], data[k + 2]);
        const bg = pack(hidden[k], hidden[k + 1], hidden[k + 2]);
        if (v === bg) continue;
        changed[pos] = v;
        under[pos] = bg;
        count++;
        const rgb = unpack(v),
          light = luminance(rgb);
        if (light < low) {
          low = light;
          dark = rgb;
        }
        if (light > high) {
          high = light;
          bright = rgb;
        }
      }
      const changedEdge = !fallback.ambiguous && exposedImageEdge(changed, under, w, h);
      if (changedEdge) return changedEdge;
      const maximum = (high + 0.05) / (low + 0.05);
      if (count >= 8 && maximum < 3) return { maximum, count, dark, bright };
      if (fallback.ambiguous) return fallback;
      return {
        reason:
          count +
          ' pixels changed when this image alone was hidden. No repeatable internal edge was verified.'
      };
    }
    if (uneven)
      return unresolved(
        'The backdrop varies beneath the image. No single local edge was verified.'
      );
    if (translucent)
      return unresolved(
        'The translucent image has no unique solid-color boundary on a verified backdrop.'
      );
    if (cores.size > 2 || colors.size > 128)
      return unresolved(
        'The image has multiple colors or continuous shading without a unique verified edge.'
      );
    if (cores.size !== 2)
      return unresolved('Two solid pixel regions could not be established at this display size.');
    const [base, ink] = Array.from(cores).sort((a, b) => colors.get(b) - colors.get(a));
    const bg = unpack(base),
      fg = unpack(ink);
    if (Math.min(colors.get(base), colors.get(ink)) < 6)
      return unresolved('A color patch is too small to verify.');
    let outsidePair = 0,
      total = 0;
    for (const [color, count] of colors) {
      total += count;
      if (!isBlend(unpack(color), fg, bg)) outsidePair += count;
    }
    if (outsidePair > total * 0.05)
      return unresolved('Additional shades prevent a two-color measurement.');
    // Both solid colors must touch or meet through a narrow antialiased edge.
    let touches = false,
      direct = 0,
      locallyMixed = outsidePair > 0;
    for (let j = 1; j < h - 1; j++)
      for (let i = 1; i < w - 1; i++) {
        const n = j * w + i,
          v = grid[n];
        if (v < 0) continue;
        const around = [grid[n - 1], grid[n + 1], grid[n - w], grid[n + w]];
        if (v !== base && v !== ink) {
          // Downsampling small raster icons can spread the transition across
          // two device pixels. Every such shade must border both solid regions.
          let nearBase = false,
            nearInk = false;
          for (let yy = Math.max(0, j - 2); yy <= Math.min(h - 1, j + 2); yy++)
            for (let xx = Math.max(0, i - 2); xx <= Math.min(w - 1, i + 2); xx++) {
              const neighbor = grid[yy * w + xx];
              nearBase ||= neighbor === base;
              nearInk ||= neighbor === ink;
            }
          if (!nearBase || !nearInk) locallyMixed = true;
        }
        if (v === base && around.includes(ink)) direct++;
        if ((v === base || around.includes(base)) && (v === ink || around.includes(ink)))
          touches = true;
      }
    if (touches && (!outsidePair || direct >= 3))
      return { foreground: fg, background: bg, locallyMixed };
    return unresolved('The two solid regions have no verified shared boundary.');
  };
};
