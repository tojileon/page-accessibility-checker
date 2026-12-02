// Rendered-pixel checks of text, glyph, field and icon surfaces against the
// viewport capture. Installs textBackdrop, glyphBackdrop, fieldBoundary and
// matchesIcon on the rendered sampler.
globalThis.pageContrast ??= {};
globalThis.pageContrast.addSurfaceChecks = ({
  sampleIcon,
  backdrop,
  ctx,
  canvas,
  scaleX,
  scaleY,
  covered
}) => {
  const { pack, unpack, isBlend } = globalThis.pageContrast.pixels;
  sampleIcon.textBackdrop = (node, rects, ink) => {
    if (!backdrop || node.getRootNode() !== document) return;
    const surfaces = new Map(),
      base = [];
    for (const r of rects) {
      if (
        r.left < 0 ||
        r.top < 0 ||
        r.right > innerWidth ||
        r.bottom > innerHeight ||
        covered(node, r)
      )
        return;
      const x = Math.floor(r.left * scaleX),
        y = Math.floor(r.top * scaleY);
      const w = Math.ceil(r.right * scaleX) - x,
        h = Math.ceil(r.bottom * scaleY) - y;
      if (w < 2 || h < 2 || w * h > 262144) return;
      const normal = ctx.getImageData(x, y, w, h).data,
        under = backdrop.getImageData(x, y, w, h).data;
      let cores = 0,
        unchanged = 0;
      for (let i = 0; i < normal.length; i += 4) {
        if (under[i + 3] !== 255) return;
        const key = pack(under[i], under[i + 1], under[i + 2]);
        let bg = surfaces.get(key);
        if (!bg) {
          bg = unpack(key);
          if (!base.length) base.push(...bg);
          if (
            surfaces.size >= 128 ||
            bg.some((v, k) => Math.abs(v - base[k]) > 12) ||
            key === pack(...ink)
          )
            return;
          surfaces.set(key, bg);
        }
        const color = [normal[i], normal[i + 1], normal[i + 2]],
          v = pack(...color);
        if (v === key) unchanged++;
        else if (v === pack(...ink)) cores++;
        else if (!isBlend(color, ink, bg)) return;
      }
      if (cores < 2 || unchanged < w * h * 0.1) return;
    }
    return surfaces.size ? Array.from(surfaces.values()) : undefined;
  };
  // Cross-check a source-defined glyph color with every pixel of its box.
  // The dominant surface must surround the glyph; fringes must blend only
  // between these two colors. A multi-ink graphic stays unresolved.
  sampleIcon.glyphBackdrop = (node, ink) => {
    const rect = node.getBoundingClientRect();
    if (
      node.ownerDocument !== document ||
      node.getRootNode() !== document ||
      rect.width > 80 ||
      rect.height > 80 ||
      rect.left < 1 ||
      rect.top < 1 ||
      rect.right >= innerWidth - 1 ||
      rect.bottom >= innerHeight - 1 ||
      covered(node, rect)
    )
      return;
    const pad =
      node instanceof SVGElement
        ? 1
        : Math.ceil(parseFloat(getComputedStyle(node).fontSize) * 0.3 * Math.max(scaleX, scaleY));
    const x = Math.floor(rect.left * scaleX) - pad,
      y = Math.floor(rect.top * scaleY) - pad;
    const w = Math.ceil(rect.right * scaleX) + pad - x,
      h = Math.ceil(rect.bottom * scaleY) + pad - y;
    if (x < 0 || y < 0 || x + w > canvas.width || y + h > canvas.height) return;
    if (w < 3 || h < 3 || w * h > 65536) return;
    const owner = node.closest('button,a[href],[role="button"]');
    const bytes = ctx.getImageData(x, y, w, h).data;
    const counts = new Map(),
      solid = pack(...ink);
    for (let j = 0; j < bytes.length; j += 4) {
      const color = pack(bytes[j], bytes[j + 1], bytes[j + 2]);
      counts.set(color, (counts.get(color) || 0) + 1);
    }
    if ((counts.get(solid) || 0) < 3) return;
    const [surface, count] = Array.from(counts).sort((a, b) => b[1] - a[1])[0];
    if (surface === solid || count < w * h * 0.45) return;
    const bg = unpack(surface);
    for (const color of counts.keys()) {
      if (color !== solid && color !== surface && !isBlend(unpack(color), ink, bg)) return;
    }
    for (let j = 0; j < w * h; j++) {
      const dx = j % w,
        dy = Math.floor(j / w);
      if (pack(bytes[4 * j], bytes[4 * j + 1], bytes[4 * j + 2]) === surface) continue;
      if (!dx || !dy || dx === w - 1 || dy === h - 1) return;
      const hit = document.elementFromPoint((x + dx + 0.5) / scaleX, (y + dy + 0.5) / scaleY);
      if (!node.contains(hit) && !(owner && hit && owner.contains(hit) && hit.contains(node)))
        return;
    }
    return bg;
  };
  // Require the same abrupt, opaque color transition along all four sides.
  // The observed inside color must agree with the independently resolved fill.
  sampleIcon.fieldBoundary = (node, fill) => {
    if (node.ownerDocument !== document || node.getRootNode() !== document) return;
    const r = node.getBoundingClientRect(),
      s = getComputedStyle(node);
    if (
      covered(node, r) ||
      s.outlineStyle !== 'none' ||
      s.boxShadow !== 'none' ||
      s.backgroundImage !== 'none'
    )
      return;
    const left = Math.round(r.left * scaleX),
      right = Math.round(r.right * scaleX);
    const top = Math.round(r.top * scaleY),
      bottom = Math.round(r.bottom * scaleY);
    const w = right - left,
      h = bottom - top;
    if (
      w < 16 ||
      h < 16 ||
      left < 2 ||
      top < 2 ||
      right + 2 > canvas.width ||
      bottom + 2 > canvas.height ||
      w * h > 262144
    )
      return;
    const stride = w + 4,
      pixels = ctx.getImageData(left - 2, top - 2, stride, h + 4).data;
    const ink = pack(...fill);
    if (document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) !== node) return;
    let outside,
      shared = 0,
      sampled = 0;
    function check(x, y, dx, dy) {
      sampled++;
      const value = (a, b) => {
        const j = 4 * ((y + b + 2) * (w + 4) + x + a + 2);
        return pixels[j + 3] === 255 ? pack(pixels[j], pixels[j + 1], pixels[j + 2]) : -1;
      };
      const edge = value(dx, dy);
      outside ??= edge;
      const hit = document.elementFromPoint((left + x + 0.5) / scaleX, (top + y + 0.5) / scaleY);
      if (hit !== node) {
        const button = hit?.closest('button,input[type=submit]');
        if (!node.form || button?.form !== node.form) return false;
        shared++;
      }
      return (
        edge >= 0 &&
        edge !== ink &&
        edge === outside &&
        value(2 * dx, 2 * dy) === edge &&
        value(0, 0) === ink &&
        value(-dx, -dy) === ink
      );
    }
    const insetX = Math.min(6, Math.floor(w / 10)),
      insetY = Math.min(6, Math.floor(h / 10));
    for (let x = insetX; x < w - insetX; x++)
      if (!check(x, 0, 0, -1) || !check(x, h - 1, 0, 1)) return;
    for (let y = insetY; y < h - insetY; y++)
      if (!check(0, y, -1, 0) || !check(w - 1, y, 1, 0)) return;
    return shared <= sampled / 4 ? unpack(outside) : undefined;
  };
  // Cross-check a known source pair throughout the visible glyph, even
  // when a transparent native select receives pointer events above it.
  sampleIcon.matchesIcon = (node, ink, bg) => {
    if (node.ownerDocument !== document || node.getRootNode() !== document) return false;
    const r = node.getBoundingClientRect();
    if (
      covered(node, r) ||
      r.width < 4 ||
      r.height < 4 ||
      r.width > 64 ||
      r.height > 64 ||
      r.left < 0 ||
      r.top < 0 ||
      r.right > innerWidth ||
      r.bottom > innerHeight
    )
      return false;
    const x = Math.ceil(r.left * scaleX),
      y = Math.ceil(r.top * scaleY);
    const w = Math.floor(r.right * scaleX) - x,
      h = Math.floor(r.bottom * scaleY) - y;
    if (w < 2 || h < 2 || w * h > 65536) return false;
    const bytes = ctx.getImageData(x, y, w, h).data;
    let background = 0,
      strong = 0;
    const distance = Math.max(...ink.map((v, i) => Math.abs(v - bg[i])));
    if (!distance) return false;
    for (let j = 0; j < w * h; j++) {
      const color = Array.from(bytes.subarray(4 * j, 4 * j + 3));
      if (bytes[j * 4 + 3] !== 255 || !isBlend(color, ink, bg)) return false;
      if (color.every((v, i) => v === bg[i])) {
        background++;
        continue;
      }
      if (Math.max(...color.map((v, i) => Math.abs(v - ink[i]))) > distance * 0.15) continue;
      const px = (x + (j % w) + 0.5) / scaleX,
        py = (y + Math.floor(j / w) + 0.5) / scaleY;
      const hit = document.elementsFromPoint(px, py).find(e => getComputedStyle(e).opacity !== '0');
      if (!hit || !(node.contains(hit) || hit.contains(node))) return false;
      strong++;
    }
    return strong >= 2 && background >= 2;
  };
};
