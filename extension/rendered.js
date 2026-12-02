// Sample one element from an overlay-free viewport capture. The rendered/ modules
// supply the pixel analysis and install the image-pair and surface checks.
(() => {
  const { pack, isBlend } = globalThis.pageContrast.pixels;
  const { analyzeIconPixels: analyze, enclosedGlyph } = globalThis.pageContrast;
  globalThis.pageContrast.rendered = async function (dataUrl, backdropUrl, restoredUrl) {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return () => null;
    ctx.drawImage(image, 0, 0);
    async function plane(url) {
      if (!url) return;
      const layer = new Image();
      layer.src = url;
      try {
        await layer.decode();
        if (layer.naturalWidth !== canvas.width || layer.naturalHeight !== canvas.height) return;
        const copy = document.createElement('canvas');
        copy.width = canvas.width;
        copy.height = canvas.height;
        const context = copy.getContext('2d', { willReadFrequently: true });
        context?.drawImage(layer, 0, 0);
        return context;
      } catch {
        /* Normal screenshot remains usable. */
      }
    }
    const [backdrop, restored] = await Promise.all([plane(backdropUrl), plane(restoredUrl)]);
    const scaleX = canvas.width / innerWidth,
      scaleY = canvas.height / innerHeight;
    let inertLayers;
    function covered(node, r) {
      if (!inertLayers) {
        inertLayers = [];
        for (const e of document.querySelectorAll('*')) {
          if (
            getComputedStyle(e).pointerEvents !== 'none' ||
            !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
          )
            continue;
          const b = e.getBoundingClientRect();
          if (b.width && b.height) inertLayers.push({ e, b });
        }
      }
      return inertLayers.some(
        ({ e, b }) =>
          !node.contains(e) &&
          !e.contains(node) &&
          r.left < b.right &&
          r.right > b.left &&
          r.top < b.bottom &&
          r.bottom > b.top
      );
    }
    function interior(node, forText) {
      const s = getComputedStyle(node),
        r = node.getBoundingClientRect();
      if (
        r.left < 0 ||
        r.top < 0 ||
        r.right > innerWidth ||
        r.bottom > innerHeight ||
        covered(node, r)
      )
        return;
      const inset = side =>
        parseFloat(s['border' + side + 'Width']) + (forText ? parseFloat(s['padding' + side]) : 0);
      const x = Math.ceil((r.left + inset('Left')) * scaleX),
        y = Math.ceil((r.top + inset('Top')) * scaleY);
      const w = Math.floor((r.right - inset('Right')) * scaleX) - x,
        h = Math.floor((r.bottom - inset('Bottom')) * scaleY) - y;
      if (w < 4 || h < 4 || w * h > 65536) return;
      const data = ctx.getImageData(x, y, w, h).data;
      // Test the entire sampled region, including background. A small control
      // may be partly covered by a sibling or clipped inside a scroll pane.
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const target = document.elementFromPoint((x + i + 0.5) / scaleX, (y + j + 0.5) / scaleY);
          if (!node.contains(target)) return;
        }
      return { data, w, h };
    }
    function confirmsLabel(node, fg, bg) {
      if (
        node.ownerDocument !== document ||
        node.getRootNode() !== document ||
        !node.matches('input[type=button],input[type=submit],input[type=reset],button') ||
        node.childElementCount ||
        !(node.value || node.textContent.trim())
      )
        return false;
      const s = getComputedStyle(node);
      if (
        s.textShadow !== 'none' ||
        parseFloat(s.webkitTextStrokeWidth) ||
        s.backgroundImage !== 'none' ||
        s.boxShadow !== 'none' ||
        s.backgroundClip === 'text' ||
        s.textOverflow === 'ellipsis'
      )
        return false;
      for (const pseudo of ['::before', '::after']) {
        if (!['normal', 'none'].includes(getComputedStyle(node, pseudo).content)) return false;
      }
      for (let e = node; e; e = e.parentElement) {
        const style = getComputedStyle(e);
        if (
          style.opacity !== '1' ||
          style.filter !== 'none' ||
          style.mixBlendMode !== 'normal' ||
          style.maskImage !== 'none' ||
          style.clipPath !== 'none' ||
          style.transform !== 'none' ||
          style.rotate !== 'none' ||
          style.scale !== 'none' ||
          style.translate !== 'none'
        )
          return false;
      }
      const crop = interior(node, true);
      if (!crop) return false;
      const { data, w, h } = crop,
        ink = pack(...fg),
        surface = pack(...bg);
      if (ink === surface) return false;
      const grid = new Int32Array(w * h),
        strong = new Uint8Array(w * h);
      let cores = 0,
        painted = 0;
      for (let j = 0; j < grid.length; j++) {
        const i = j * 4,
          v = pack(data[i], data[i + 1], data[i + 2]);
        if (data[i + 3] !== 255) return false;
        grid[j] = v;
        if (v === surface) continue;
        if (j % w === 0 || j % w === w - 1 || j < w || j >= w * (h - 1)) return false;
        if (v === ink) cores++;
        const coverage = [];
        for (let k = 0; k < 3; k++) {
          if (data[i + k] < Math.min(fg[k], bg[k]) || data[i + k] > Math.max(fg[k], bg[k]))
            return false;
          if (Math.abs(fg[k] - bg[k]) >= 8) coverage.push((data[i + k] - bg[k]) / (fg[k] - bg[k]));
        }
        coverage.sort((a, b) => a - b);
        strong[j] =
          v === ink ||
          (coverage.length &&
            coverage[Math.floor((coverage.length - 1) / 2)] >= 0.75 &&
            // With grayscale antialiasing all channels share one coverage.
            // Subpixel rendering can instead have one nearly solid channel.
            (coverage.at(-1) >= 0.9 || isBlend([data[i], data[i + 1], data[i + 2]], fg, bg)));
        painted++;
      }
      if (cores < 3 || painted > grid.length * 0.65) return false;
      for (let j = 0; j < grid.length; j++) {
        if (grid[j] === ink || grid[j] === surface) continue;
        if (strong[j] || [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1].some(d => strong[j + d]))
          continue;
        // A horizontal RGB fringe can extend two pixels from a stroke. The
        // intervening pixel must progress toward the ink in every channel.
        const fringe = [-1, 1].some(step => {
          const middle = j + step;
          const stroke = middle + step;
          if (
            grid[middle] === surface ||
            !(strong[stroke] || strong[stroke - w] || strong[stroke + w])
          )
            return false;
          return bg.every((base, channel) => {
            const current = Math.abs(data[j * 4 + channel] - base);
            const next = Math.abs(data[middle * 4 + channel] - base);
            return next >= current;
          });
        });
        if (!fringe) return false;
      }
      return true;
    }
    function sampleIcon(node, imageCheck = false) {
      if (
        !node ||
        node.ownerDocument !== document ||
        !node.isConnected ||
        node.getRootNode() !== document ||
        !node.matches(
          'img,svg,i,span,button,a,input[type=image],input[type=submit],input[type=button],input[type=reset],[role=button]'
        )
      )
        return null;
      if (
        node.matches('input:not([type=image])') &&
        (!imageCheck || !node.hasAttribute('value') || node.value.trim())
      )
        return null;
      if (
        !node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
        node.innerText?.trim() ||
        node.querySelector('svg text,canvas,input,button,a[href],iframe')
      )
        return null;
      const r = node.getBoundingClientRect();
      if (
        r.width < 4 ||
        r.height < 4 ||
        r.width > 64 ||
        r.height > 64 ||
        r.left < 2 ||
        r.top < 2 ||
        r.right > innerWidth - 2 ||
        r.bottom > innerHeight - 2 ||
        covered(node, r)
      )
        return null;
      const x = Math.floor(r.left * scaleX) - 1,
        y = Math.floor(r.top * scaleY) - 1;
      const w = Math.ceil(r.right * scaleX) - x + 1,
        h = Math.ceil(r.bottom * scaleY) - y + 1;
      if (x < 0 || y < 0 || x + w > canvas.width || y + h > canvas.height || w * h > 65536)
        return null;
      let interiorProof = null;
      if (imageCheck) {
        const crop = interior(node, false);
        if (crop) {
          const { data, w, h } = crop,
            bg = Array.from(data.subarray(0, 3)),
            surface = pack(...bg);
          const flat = j =>
            data[j * 4 + 3] === 255 &&
            pack(data[j * 4], data[j * 4 + 1], data[j * 4 + 2]) === surface;
          let uniform = true;
          for (let j = 0; j < w * h && uniform; j++)
            if (j < w || j >= w * (h - 1) || j % w === 0 || j % w === w - 1) uniform = flat(j);
          if (uniform) {
            const enclosed = enclosedGlyph(data, w, h, bg);
            if (enclosed) return { enclosed };
            // Preserve source-matched measurements and their provenance when
            // the ordinary viewport path succeeds.
            const core = analyze(data, w, h, bg);
            if (core?.renderedFloor >= 3 || (core?.verified && !core.frameRemoved))
              interiorProof = core;
          }
        }
      }
      const data = ctx.getImageData(x, y, w, h).data;
      const bg = Array.from(data.subarray(0, 3)),
        hits = new Set();
      for (let j = 0; j < w * h; j++) {
        const i = j * 4;
        if (data[i + 3] !== 255) return null;
        if (bg.every((c, k) => data[i + k] === c)) continue;
        const px = (x + (j % w) + 0.5) / scaleX,
          py = (y + Math.floor(j / w) + 0.5) / scaleY;
        if (px < r.left || px >= r.right || py < r.top || py >= r.bottom) return interiorProof;
        const cell = Math.floor(px) + ',' + Math.floor(py);
        if (!hits.has(cell)) {
          hits.add(cell);
          if (!node.contains(document.elementFromPoint(px, py))) return null;
        }
      }
      const declaredInk = [];
      for (const part of ['::before', '::after']) {
        const s = getComputedStyle(node, part);
        if (
          ['none', 'normal'].includes(s.content) ||
          s.display === 'none' ||
          s.visibility !== 'visible' ||
          s.opacity !== '1' ||
          s.backgroundImage !== 'none'
        )
          continue;
        const paint = s.content === '""' || s.content === "''" ? s.backgroundColor : s.color;
        const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(paint);
        if (match) declaredInk.push(match.slice(1).map(Number));
      }
      const result = analyze(data, w, h, bg, { declaredInk });
      const cs = getComputedStyle(node);
      if (
        result &&
        !result.frameRemoved &&
        ['Top', 'Right', 'Bottom', 'Left'].some(
          side => parseFloat(cs['border' + side + 'Width']) > 0
        )
      )
        return null;
      return result || interiorProof;
    }
    const view = { sampleIcon, backdrop, restored, ctx, canvas, scaleX, scaleY, covered };
    globalThis.pageContrast.addImagePair(view);
    globalThis.pageContrast.addSurfaceChecks(view);
    sampleIcon.confirmsLabel = confirmsLabel;
    return sampleIcon;
  };
})();
