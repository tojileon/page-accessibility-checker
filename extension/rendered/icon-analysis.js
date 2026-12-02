// Analyze one bounded icon from source bytes or a viewport crop without inferring
// source ink from a single antialiased edge pixel. Pure pixel math: no DOM access.
// Load order: the "rendered" group in script-groups.json.
(() => {
  const pack = (r, g, b) => (r << 16) | (g << 8) | b;
  const unpack = v => [v >>> 16, (v >>> 8) & 255, v & 255];
  const { luminance } = globalThis.pageContrast.color;
  function isBlend(color, ink, bg) {
    const direction = ink.map((v, i) => v - bg[i]);
    const length = direction.reduce((sum, v) => sum + v * v, 0);
    if (!length) return false;
    const t = color.reduce((sum, v, i) => sum + (v - bg[i]) * direction[i], 0) / length;
    return (
      t >= 0 && t <= 1.01 && color.every((v, i) => Math.abs(v - bg[i] - t * direction[i]) <= 2)
    );
  }

  // All four sides must have a long, straight run of the same ink.
  function frameInside(grid, w, h) {
    const limit = Math.min(6, Math.floor(Math.min(w, h) / 4));
    function run(horizontal, start, end, axis) {
      const at = i => grid[horizontal ? axis * w + i : i * w + axis];
      const color = at(start);
      for (let i = start + 1; i < end; i++) if (at(i) !== color) return null;
      return color;
    }
    function sides(horizontal) {
      const long = horizontal ? w : h,
        short = horizontal ? h : w;
      const start = Math.floor(long * 0.29),
        end = Math.ceil(long * 0.71);
      const pairs = new Map();
      for (let near = 0; near <= limit; near++) {
        const color = run(horizontal, start, end, near);
        if (color === null || pairs.has(color)) continue;
        for (let far = short - 1; far >= short - 1 - limit; far--) {
          if (run(horizontal, start, end, far) === color) {
            pairs.set(color, { near, far, color });
            break;
          }
        }
      }
      return [...pairs.values()];
    }
    if (w < 10 || h < 10) return null;
    const horizontal = sides(true),
      vertical = sides(false);
    for (const row of horizontal) {
      for (const col of vertical) {
        if (row.color !== col.color) continue;
        const freq = new Map();
        for (let y = row.near + 2; y < row.far - 1; y++)
          for (let x = col.near + 2; x < col.far - 1; x++) {
            const v = grid[y * w + x];
            freq.set(v, (freq.get(v) || 0) + 1);
          }
        let bg,
          modeCount = 0;
        for (const [color, n] of freq) {
          if (n > modeCount) {
            bg = color;
            modeCount = n;
          }
        }
        if (
          bg === undefined ||
          row.color === bg ||
          modeCount < Math.max(5, (row.far - row.near - 3) * (col.far - col.near - 3) * 0.45)
        )
          continue;
        // The inner flat background must touch all sides of the frame. This
        // excludes separate bands of colour, table grids, and cropped photos.
        const cx = Math.floor((col.near + col.far) / 2),
          cy = Math.floor((row.near + row.far) / 2);
        const depthLimit = Math.min(
          4,
          Math.floor(Math.min(col.far - col.near, row.far - row.near) / 4)
        );
        function reachesBg(x, y, dx, dy) {
          for (let d = 1; d <= depthLimit; d++)
            if (grid[(y + dy * d) * w + x + dx * d] === bg) return true;
          return false;
        }
        if (
          reachesBg(cx, row.near, 0, 1) &&
          reachesBg(cx, row.far, 0, -1) &&
          reachesBg(col.near, cy, 1, 0) &&
          reachesBg(col.far, cy, -1, 0)
        ) {
          return {
            left: col.near,
            right: col.far,
            top: row.near,
            bottom: row.far,
            edge: row.color,
            bg,
            depthLimit
          };
        }
      }
    }
    return null;
  }
  function analyze(bytes, w, h, background, { source = false, declaredInk = [] } = {}) {
    if (
      !Array.isArray(background) ||
      background.length !== 3 ||
      w < 2 ||
      h < 2 ||
      w * h > 65536 ||
      bytes.length !== w * h * 4
    )
      return null;
    const grid = new Int32Array(w * h);
    for (let j = 0; j < grid.length; j++) {
      const i = j * 4,
        a = bytes[i + 3] / 255;
      grid[j] = pack(...background.map((v, k) => Math.round(bytes[i + k] * a + v * (1 - a))));
    }
    let bg = pack(...background);
    const frame = frameInside(grid, w, h);
    const omit = new Uint8Array(grid.length);
    if (frame) {
      // Remove only the connected perimeter. An unrelated interior coloured
      // component remains in the sample even if it uses the frame colour.
      const edge = unpack(frame.edge);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const distance = Math.max(
            frame.left - x,
            x - frame.right,
            frame.top - y,
            y - frame.bottom
          );
          if (
            distance > 0 &&
            grid[y * w + x] !== bg &&
            (distance > 1 || !isBlend(unpack(grid[y * w + x]), edge, background))
          )
            return null;
        }
      bg = frame.bg;
      const queue = [];
      function mark(x, y) {
        if (x < frame.left || x > frame.right || y < frame.top || y > frame.bottom) return;
        const j = y * w + x;
        if (omit[j] || grid[j] === bg) return;
        queue.push(j);
        omit[j] = 1;
      }
      for (let x = frame.left; x <= frame.right; x++) {
        mark(x, frame.top);
        mark(x, frame.bottom);
      }
      for (let y = frame.top; y <= frame.bottom; y++) {
        mark(frame.left, y);
        mark(frame.right, y);
      }
      for (let i = 0; i < queue.length; i++) {
        const x = queue[i] % w,
          y = Math.floor(queue[i] / w);
        if (
          Math.min(x - frame.left, frame.right - x, y - frame.top, frame.bottom - y) >=
          frame.depthLimit
        )
          return null;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) mark(x + dx, y + dy);
      }
      // Connectivity alone would also erase a faint mark attached to the
      // perimeter. Require symmetric corner pixels and constant straight
      // sides, sampled from the middle of each side.
      const cx = Math.floor((frame.left + frame.right) / 2),
        cy = Math.floor((frame.top + frame.bottom) / 2);
      const inside = unpack(bg);
      const frameInks = declaredInk.filter(ink => isBlend(edge, ink, inside));
      for (const j of queue) {
        const x = j % w,
          y = Math.floor(j / w),
          v = grid[j];
        const fromSide = Math.min(x - frame.left, frame.right - x),
          fromEnd = Math.min(y - frame.top, frame.bottom - y);
        const corner = fromSide < frame.depthLimit && fromEnd < frame.depthLimit;
        const color = unpack(v);
        // A stroke on a half pixel can cover more of a corner than a straight
        // side. Require its declared ink to explain the extra coverage.
        if (
          !isBlend(color, edge, inside) &&
          !isBlend(color, edge, background) &&
          !(corner && frameInks.some(ink => isBlend(color, ink, inside)))
        )
          return null;
        // Opposite antialiased edges of the same declared stroke can round
        // one channel value apart. Each straight side must still be uniform.
        const matches = other =>
          v === other ||
          (frameInks.length > 0 && unpack(other).every((n, k) => Math.abs(n - color[k]) <= 1));
        if (
          !matches(grid[y * w + frame.left + frame.right - x]) ||
          !matches(grid[(frame.top + frame.bottom - y) * w + x])
        )
          return null;
        if (fromSide >= frame.depthLimit && grid[y * w + cx] !== v) return null;
        if (fromEnd >= frame.depthLimit && grid[cy * w + x] !== v) return null;
      }
    }
    const bounds = frame || { left: 0, right: w - 1, top: 0, bottom: h - 1 };
    const backdrop = unpack(bg),
      colors = new Map(),
      cores = new Map();
    let count = 0,
      bgCount = 0,
      ink,
      dist = 0;
    for (let y = bounds.top; y <= bounds.bottom; y++)
      for (let x = bounds.left; x <= bounds.right; x++) {
        const j = y * w + x,
          v = grid[j];
        if (omit[j]) continue;
        if (v === bg) {
          bgCount++;
          continue;
        }
        if (!source && !frame && (x === 0 || y === 0 || x === w - 1 || y === h - 1)) return null;
        colors.set(v, (colors.get(v) || 0) + 1);
        count++;
        const color = unpack(v),
          d = color.reduce((sum, k, i) => sum + (k - backdrop[i]) ** 2, 0);
        if (d > dist) {
          dist = d;
          ink = v;
        }
        if (
          x < bounds.right &&
          y < bounds.bottom &&
          grid[j + 1] === v &&
          grid[j + w] === v &&
          grid[j + w + 1] === v &&
          !omit[j + 1] &&
          !omit[j + w] &&
          !omit[j + w + 1]
        )
          cores.set(v, (cores.get(v) || 0) + 1);
      }
    if (
      count < 4 ||
      bgCount < 4 ||
      (!source && count / (count + bgCount) > 0.7) ||
      ink === undefined
    )
      return null;
    const foreground = unpack(ink);
    const oneInk =
      [...colors.keys()].every(c => isBlend(unpack(c), foreground, backdrop)) &&
      [...cores.keys()].every(v => v === ink);
    const common = { foreground, background: backdrop, verified: false };
    if (frame) Object.assign(common, { frameRemoved: true, frameColor: unpack(frame.edge) });
    if (!oneInk) {
      if (cores.size < 2 || cores.size > 8) return null;
      return {
        ...common,
        basis: 'multiple solid colors',
        coreColors: [...cores.keys()].map(unpack)
      };
    }
    if (!cores.has(ink)) return { ...common, basis: 'edge estimate' };
    // An estimate can support a rendered Pass when every painted feature
    // has a solid center and only a one-device-pixel antialiased fringe.
    // Never infer a source failure from a below-threshold smoothed sample.
    function solidSilhouette() {
      if (colors.get(ink) < count * 0.25) return false;
      // A pointed glyph can taper through a nearly opaque pixel before its
      // final fringe. Each component must still contain an exact 2x2 ink core.
      const stroke = new Set([ink]);
      if (frame)
        for (const v of colors.keys())
          if (
            unpack(v).every(
              (n, k) => Math.abs(n - foreground[k]) <= 0.02 * Math.abs(foreground[k] - backdrop[k])
            )
          )
            stroke.add(v);
      const visited = new Uint8Array(grid.length);
      for (let y = bounds.top; y <= bounds.bottom; y++)
        for (let x = bounds.left; x <= bounds.right; x++) {
          const seed = y * w + x;
          if (omit[seed] || grid[seed] === bg || visited[seed]) continue;
          const queue = [seed];
          visited[seed] = 1;
          let hasCore = false;
          for (let q = 0; q < queue.length; q++) {
            const j = queue[q],
              px = j % w,
              py = Math.floor(j / w);
            if (
              grid[j] === ink &&
              px < bounds.right &&
              py < bounds.bottom &&
              grid[j + 1] === ink &&
              grid[j + w] === ink &&
              grid[j + w + 1] === ink &&
              !omit[j + 1] &&
              !omit[j + w] &&
              !omit[j + w + 1]
            )
              hasCore = true;
            let touchesInk = false;
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) {
                const nx = px + dx,
                  ny = py + dy;
                if (nx < bounds.left || ny < bounds.top || nx > bounds.right || ny > bounds.bottom)
                  continue;
                const adjacent = ny * w + nx;
                if (omit[adjacent] || grid[adjacent] === bg) continue;
                if (stroke.has(grid[adjacent])) touchesInk = true;
                if (!visited[adjacent]) {
                  visited[adjacent] = 1;
                  queue.push(adjacent);
                }
              }
            if (!touchesInk) return false;
          }
          if (!hasCore) return false;
        }
      return true;
    }
    const supported = solidSilhouette();
    if (supported && (colors.size === 1 || source || declaredInk.some(c => pack(...c) === ink)))
      return {
        ...common,
        verified: true,
        basis: colors.size === 1 ? 'flat pixels' : source ? 'source core' : 'source-matched ink'
      };
    if (supported) {
      const fgL = luminance(foreground) + 0.05,
        bgL = luminance(backdrop) + 0.05;
      return {
        ...common,
        basis: 'rendered silhouette',
        renderedFloor: Math.max(fgL, bgL) / Math.min(fgL, bgL)
      };
    }
    return { ...common, basis: 'rendered core' };
  }
  // Measure the mark inside an opaque badge against its actual fill, then
  // measure the badge against the surrounding surface. Only accept both when
  // each separated silhouette independently satisfies the source-pixel checks.
  function enclosedGlyph(bytes, w, h, bg) {
    if (w < 5 || h < 5 || w * h > 4096) return null;
    const width = w + 4,
      height = h + 4,
      surface = pack(...bg);
    const grid = new Int32Array(width * height).fill(surface),
      counts = new Map();
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4,
          a = bytes[i + 3] / 255;
        const color = pack(...bg.map((v, k) => Math.round(bytes[i + k] * a + v * (1 - a))));
        grid[(y + 2) * width + x + 2] = color;
        if (color !== surface && a === 1) counts.set(color, (counts.get(color) || 0) + 1);
      }
    const carrier = Array.from(counts).sort((a, b) => b[1] - a[1])[0];
    if (!carrier || carrier[1] < 8) return null;
    const fill = carrier[0],
      outside = new Uint8Array(grid.length),
      queue = [0];
    outside[0] = 1;
    for (let i = 0; i < queue.length; i++) {
      const j = queue[i],
        x = j % width,
        y = Math.floor(j / width);
      // Diagonal gaps also expose a mark to the outside.
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || y + dy < 0 || x + dx >= width || y + dy >= height) continue;
          const k = j + dy * width + dx;
          if (!outside[k] && grid[k] !== fill) {
            outside[k] = 1;
            queue.push(k);
          }
        }
    }
    const face = new Uint8ClampedArray(grid.length * 4),
      mark = new Uint8ClampedArray(face.length);
    let enclosed = 0;
    const color = unpack(fill);
    for (let j = 0; j < grid.length; j++) {
      if (!outside[j] && grid[j] !== fill) enclosed++;
      face.set([...unpack(outside[j] ? grid[j] : fill), 255], j * 4);
      mark.set([...unpack(outside[j] ? fill : grid[j]), 255], j * 4);
    }
    if (enclosed < 4) return null;
    // A smoothed edge can render as an even one-pixel ring between the mark and the
    // surface. A badge has solid fill; a ring that is only a blend of the two is the edge.
    const inner = new Map();
    let solid = false;
    for (let j = 0; j < grid.length; j++) {
      if (!outside[j] && grid[j] !== fill) inner.set(grid[j], (inner.get(grid[j]) || 0) + 1);
      if (grid[j] !== fill || solid) continue;
      const x = j % width,
        y = Math.floor(j / width);
      solid = [-1, 0, 1].every(dy =>
        [-1, 0, 1].every(dx => grid[(y + dy) * width + x + dx] === fill)
      );
    }
    const ink = unpack(Array.from(inner).sort((a, b) => b[1] - a[1])[0][0]);
    if (!solid && isBlend(color, ink, bg)) return null;
    const boundary = analyze(face, width, height, bg, { source: true });
    if (!boundary?.verified || boundary.frameRemoved || pack(...boundary.foreground) !== fill)
      return null;
    const symbol = analyze(mark, width, height, color, { source: true });
    return symbol?.verified && !symbol.frameRemoved ? { boundary, symbol } : null;
  }
  globalThis.pageContrast ??= {};
  globalThis.pageContrast.pixels = { pack, unpack, isBlend };
  globalThis.pageContrast.enclosedGlyph = enclosedGlyph;
  globalThis.pageContrast.analyzeIconPixels = analyze;
})();
