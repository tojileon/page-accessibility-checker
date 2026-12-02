// Read paint declarations from already-decoded, small, static SVG icons. Parsing
// stays in a detached XML document. Callers must correlate the result with
// the pixels of the selected graphic before using it in a contrast verdict.
(() => {
  const limit = 128 * 1024;
  const svgNS = 'http://www.w3.org/2000/svg';
  const geometry = new Set(
    (
      'id class version viewBox preserveAspectRatio width height x y cx cy r rx ry x1 y1 x2 y2' +
      ' d points transform fill-rule clip-rule stroke-width stroke-linecap stroke-linejoin stroke-miterlimit' +
      ' stroke-dasharray stroke-dashoffset shape-rendering vector-effect'
    ).split(' ')
  );
  const shapes = new Set(['path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon']);
  const metadata = new Set(['title', 'desc']);
  const named = {
    black: '#000000',
    white: '#ffffff',
    gray: '#808080',
    grey: '#808080',
    silver: '#c0c0c0',
    red: '#ff0000',
    blue: '#0000ff',
    green: '#008000',
    yellow: '#ffff00',
    lime: '#00ff00',
    navy: '#000080',
    maroon: '#800000',
    aqua: '#00ffff',
    teal: '#008080',
    purple: '#800080',
    orange: '#ffa500'
  };
  function parsePaint(raw) {
    raw = raw.trim().toLowerCase();
    if (raw === 'none') return 'none';
    if (Object.hasOwn(named, raw)) raw = named[raw];
    if (/^#[0-9a-f]{3}f?$/.test(raw)) raw = '#' + [...raw.slice(1, 4)].map(c => c + c).join('');
    if (/^#[0-9a-f]{6}(?:ff)?$/.test(raw)) return raw.slice(0, 7);
    const m = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(raw);
    if (!m || m.slice(1).some(c => Number(c) > 255)) return null;
    return (
      '#' +
      m
        .slice(1)
        .map(c => Number(c).toString(16).padStart(2, '0'))
        .join('')
    );
  }
  const paintProperties = new Set([
    'fill',
    'stroke',
    'stroke-width',
    'opacity',
    'fill-opacity',
    'stroke-opacity'
  ]);
  function setPaint(state, name, value) {
    if (name === 'fill' || name === 'stroke') {
      const color = parsePaint(value);
      if (!color) return false;
      state[name] = color;
    } else if (name === 'stroke-width') {
      if (!/^\d*\.?\d+(?:px)?$/.test(value)) return false;
      state.strokeWidth = parseFloat(value);
    } else if (!/^1(?:\.0+)?$/.test(value)) return false;
    return true;
  }
  function applyStyle(state, css) {
    const list = css.trim().replace(/;$/, '');
    if (!list) return true;
    const seen = new Set();
    for (const declaration of list.split(';')) {
      const match = /^\s*([a-z-]+)\s*:\s*([^:;!]+?)\s*$/i.exec(declaration);
      if (!match) return false;
      const name = match[1].toLowerCase();
      if (seen.has(name) || !paintProperties.has(name) || !setPaint(state, name, match[2]))
        return false;
      seen.add(name);
    }
    return true;
  }
  function declaredPalette(xml) {
    if (!xml || xml.length > limit || /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml))
      return null;
    const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
    const root = doc.documentElement;
    if (
      root.localName !== 'svg' ||
      root.namespaceURI !== svgNS ||
      doc.doctype ||
      doc.querySelector('parsererror')
    )
      return null;
    const elements = Array.from(doc.getElementsByTagName('*'));
    if (elements.length > 512) return null;
    // Only standalone class selectors with opaque paint declarations have a
    // cascade we can evaluate without a live stylesheet or a viewport.
    const rules = [];
    for (const sheet of elements.filter(n => n.localName === 'style')) {
      if (
        sheet.attributes.length &&
        !(sheet.attributes.length === 1 && sheet.getAttribute('type') === 'text/css')
      )
        return null;
      let css = sheet.textContent.replace(/\/\*[\s\S]*?\*\//g, '').trim();
      while (css) {
        const rule = /^\.([a-zA-Z_][\w-]*)\s*\{([^{}]*)\}/.exec(css);
        if (!rule || rules.length >= 256 || !applyStyle({}, rule[2])) return null;
        rules.push([rule[1], rule[2]]);
        css = css.slice(rule[0].length).trim();
      }
    }
    const states = new WeakMap(),
      colors = new Set();
    for (const e of elements) {
      const tag = e.localName;
      if (e.namespaceURI !== svgNS) return null;
      if (tag === 'style') continue;
      if (
        !(
          tag === 'svg' ||
          tag === 'g' ||
          tag === 'defs' ||
          tag === 'clipPath' ||
          shapes.has(tag) ||
          metadata.has(tag)
        )
      )
        return null;
      const state = {
        ...(states.get(e.parentElement) || { fill: '#000000', stroke: 'none', strokeWidth: 1 })
      };
      // CSS selectors, animation, contextual paint and nonuniform effects
      // are outside this proof. A narrow allowlist also rejects URL references.
      for (const attr of e.attributes) {
        const name = attr.name,
          value = attr.value.trim();
        if (attr.namespaceURI === 'http://www.w3.org/2000/xmlns/') continue;
        if (name === 'clip-path') {
          const match = /^url\(#([a-zA-Z_][\w.-]*)\)$/.exec(value);
          if (!match || doc.getElementById(match[1])?.localName !== 'clipPath') return null;
          continue;
        }
        if (attr.namespaceURI || /url\s*\(|(?:var|env|calc)\s*\(/i.test(value)) return null;
        if (name === 'style') continue; // Applied after presentation attributes, as CSS requires.
        if (paintProperties.has(name)) {
          if (!setPaint(state, name, value)) return null;
        } else if (!geometry.has(name) && name !== 'role' && !name.startsWith('aria-')) return null;
      }
      for (const [cls, css] of rules)
        if (e.classList.contains(cls) && !applyStyle(state, css)) return null;
      if (e.hasAttribute('style') && !applyStyle(state, e.getAttribute('style'))) return null;
      states.set(e, state);
      if (!shapes.has(tag) || e.closest('defs,clipPath')) continue;
      if (tag !== 'line' && state.fill !== 'none') colors.add(state.fill);
      if (state.strokeWidth > 0 && state.stroke !== 'none') colors.add(state.stroke);
      if (colors.size > 32) return null;
    }
    if (!colors.size) return null;
    return [...colors].map(color =>
      color
        .slice(1)
        .match(/../g)
        .map(n => parseInt(n, 16))
    );
  }
  function svgURL(src) {
    const u = new URL(src, document.baseURI);
    if (u.hash) return null;
    if (u.protocol === 'data:')
      return src.length <= limit * 3 + 1024 && /^data:image\/svg\+xml(?:;[^,]*)?,/i.test(src)
        ? src
        : null;
    if (
      !['http:', 'https:'].includes(u.protocol) ||
      u.origin !== location.origin ||
      u.username ||
      u.password
    )
      return null;
    if (
      /\.svg(?:\.(?:xhtml|jsf|faces))?(?:$|\/)/i.test(u.pathname) ||
      [...u.searchParams.values()].some(v => /\.svg$/i.test(v))
    ) {
      return u.href;
    }
    return null;
  }
  async function readFile(url) {
    const ctl = new AbortController(),
      timer = setTimeout(() => ctl.abort(), 1200);
    try {
      const r = await fetch(url, {
        credentials: 'same-origin',
        cache: 'force-cache',
        redirect: 'error',
        signal: ctl.signal
      });
      if (!r.ok || !r.body || Number(r.headers.get('Content-Length')) > limit) return null;
      const reader = r.body.getReader(),
        decoder = new TextDecoder('utf-8', { fatal: true });
      let bytes = 0,
        xml = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > limit) {
          await reader.cancel();
          return null;
        }
        xml += decoder.decode(value, { stream: true });
      }
      return declaredPalette(xml + decoder.decode());
    } catch {
      return null;
    } finally {
      ctl.abort();
      clearTimeout(timer);
    }
  }
  globalThis.pageContrast ??= {};
  globalThis.pageContrast.svgInkReader = () => {
    const cache = new Map();
    async function palette(image) {
      try {
        if (image?.localName !== 'img' || !image.complete || image.naturalWidth < 1) return null;
        const src = image.currentSrc || image.src;
        const url = svgURL(src);
        if (!url) return null;
        if (!cache.has(url)) {
          if (cache.size >= 192) return null;
          cache.set(url, readFile(url));
        }
        const colors = await cache.get(url);
        return (image.currentSrc || image.src) === src ? colors : null;
      } catch {
        return null;
      }
    }
    const read = async image => {
      const colors = await palette(image);
      return colors?.length === 1 ? colors[0] : null;
    };
    read.palette = palette;
    return read;
  };
})();
void 0;
