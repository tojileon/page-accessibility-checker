// Per-scan, in-memory keys for measurements determined entirely by source paint.
// A null key always means to assess this instance independently.
(() => {
  const htmlTags = new Set([
    'a',
    'button',
    'div',
    'li',
    'td',
    'th',
    'span',
    'i',
    'em',
    'b',
    'strong',
    'img',
    'input'
  ]);
  const svgTags = new Set([
    'svg',
    'g',
    'circle',
    'ellipse',
    'rect',
    'path',
    'line',
    'polyline',
    'polygon'
  ]);
  const stateAttrs = [
    'aria-expanded',
    'aria-pressed',
    'aria-checked',
    'aria-selected',
    'aria-current',
    'aria-sort',
    'aria-invalid',
    'aria-busy',
    'aria-haspopup',
    'aria-disabled'
  ];
  const state =
    ':disabled,:checked,:indeterminate,:focus-within,:hover,:active,[disabled],[inert],[contenteditable]:not([contenteditable=false])';
  const stateValues = e => stateAttrs.map(a => e.getAttribute(a));
  const borders = ['top', 'right', 'bottom', 'left'].flatMap(side =>
    ['style', 'color', 'width'].map(prop => 'border-' + side + '-' + prop)
  );
  const paint = [
    'color',
    '-webkit-text-fill-color',
    'background-color',
    'background-image',
    'background-size',
    'background-repeat',
    'background-position',
    'background-origin',
    'background-clip',
    'padding',
    'border-radius',
    ...borders,
    'display',
    'box-sizing',
    'appearance',
    'font-family',
    'font-size',
    'font-style',
    'font-weight',
    'line-height',
    'text-transform',
    'text-decoration-line',
    'text-decoration-color',
    'direction',
    'writing-mode',
    'white-space',
    'letter-spacing',
    'forced-color-adjust',
    'color-scheme',
    'fill',
    'stroke',
    'stroke-width',
    'fill-rule',
    'stroke-linecap',
    'stroke-linejoin',
    'stroke-dasharray',
    'stroke-dashoffset',
    'vector-effect',
    'object-fit',
    'object-position',
    'shape-rendering',
    'image-rendering'
  ];
  const geometry = [
    'd',
    'x',
    'y',
    'x1',
    'y1',
    'x2',
    'y2',
    'cx',
    'cy',
    'r',
    'rx',
    'ry',
    'width',
    'height',
    'viewBox',
    'preserveAspectRatio',
    'points',
    'pathLength'
  ];
  const pngProof = new Map();
  function staticPng(src) {
    if (typeof src !== 'string' || src.length > 90000 || !/^data:image\/png;base64,/i.test(src))
      return false;
    if (pngProof.has(src)) return pngProof.get(src);
    let ok = false;
    try {
      const data = atob(src.slice(src.indexOf(',') + 1));
      const uint32 = i =>
        data.charCodeAt(i) * 16777216 +
        data.charCodeAt(i + 1) * 65536 +
        data.charCodeAt(i + 2) * 256 +
        data.charCodeAt(i + 3);
      if (
        data.slice(0, 8) === '\x89PNG\r\n\x1a\n' &&
        uint32(8) === 13 &&
        data.slice(12, 16) === 'IHDR'
      ) {
        let sawData = false;
        for (let i = 8; i + 12 <= data.length; ) {
          const len = uint32(i),
            type = data.slice(i + 4, i + 8);
          i += len + 12;
          if (i > data.length || ['acTL', 'fcTL', 'fdAT'].includes(type)) break;
          if (type === 'IDAT') sawData = true;
          if (type === 'IEND') {
            ok = sawData && !len && i === data.length;
            break;
          }
        }
      }
    } catch {
      /* Unsupported or invalid image. */
    }
    if (pngProof.size < 64) pngProof.set(src, ok);
    return ok;
  }
  function simple(s, allowTransform = false) {
    return (
      s.visibility === 'visible' &&
      s.display !== 'none' &&
      s.opacity === '1' &&
      s.filter === 'none' &&
      s.backdropFilter === 'none' &&
      s.mixBlendMode === 'normal' &&
      s.backgroundBlendMode === 'normal' &&
      s.backgroundClip !== 'text' &&
      s.maskImage === 'none' &&
      s.clipPath === 'none' &&
      (allowTransform || s.transform === 'none') &&
      s.translate === 'none' &&
      s.rotate === 'none' &&
      s.scale === 'none' &&
      s.perspective === 'none' &&
      s.boxShadow === 'none' &&
      s.textShadow === 'none' &&
      s.borderImageSource === 'none' &&
      s.animationName === 'none' &&
      s.webkitTextStrokeWidth === '0px' &&
      s.contentVisibility === 'visible' &&
      s.outlineStyle === 'none'
    );
  }
  function generatedParts(e) {
    const parts = [];
    for (const pseudo of ['::before', '::after']) {
      const s = getComputedStyle(e, pseudo);
      if (
        ['normal', 'none'].includes(s.content) ||
        s.display === 'none' ||
        s.visibility === 'hidden'
      )
        continue;
      // Layout clearfixes generate empty pseudo-elements on entire branches.
      // Their geometry is captured below. They add no visible ink of their own.
      if (
        /^"\s*"$/.test(s.content) &&
        s.backgroundColor === 'rgba(0, 0, 0, 0)' &&
        s.backgroundImage === 'none' &&
        s.boxShadow === 'none' &&
        s.outlineStyle === 'none' &&
        s.borderImageSource === 'none' &&
        s.backdropFilter === 'none' &&
        ['Top', 'Right', 'Bottom', 'Left'].every(side => s['border' + side + 'Width'] === '0px')
      )
        continue;
      if (!simple(s, true) || s.backgroundImage !== 'none' || s.content.includes('url('))
        return null;
      parts.push([
        pseudo,
        s.content,
        s.width,
        s.height,
        s.position,
        s.inset,
        s.margin,
        s.transform,
        s.transformOrigin,
        ...paint.map(k => s.getPropertyValue(k))
      ]);
    }
    return parts;
  }
  function plainText(t) {
    return /^[\p{Letter}\p{Number} ,.:'’()_-]+$/u.test(t) && /\p{Letter}/u.test(t);
  }
  function key(n, cueSignature) {
    if (
      document !== n.ownerDocument ||
      document !== n.getRootNode() ||
      window !== window.top ||
      !n.matches(
        'a,button,input[type=button],input[type=submit],input[type=reset],[role=button],[role=link],[role=treeitem],[role=tab],[role=menuitem],[tabindex],[onclick]'
      ) ||
      n.closest('[inert],[contenteditable]:not([contenteditable=false])')
    )
      return null;
    if (
      n.matches(state) ||
      n.querySelector(
        'a,button,input,select,textarea,[onclick],[tabindex],[role]:not([role=img],[role=presentation],[role=none])'
      )
    )
      return null;
    if (n.getAnimations({ subtree: true }).length) return null;
    const nodes = [n, ...n.querySelectorAll('*')];
    if (nodes.length > 24) return null;
    const r = n.getBoundingClientRect();
    const stateful = stateAttrs.some(attr => n.hasAttribute(attr));
    const inputLabel = n.matches('input[type=button],input[type=submit],input[type=reset]');
    const simpleLabel =
      nodes.length === 1 && plainText(inputLabel ? n.value : n.textContent.trim());
    if (
      r.width <= 0 ||
      r.height <= 0 ||
      r.left < 0 ||
      r.top < 0 ||
      r.bottom > innerHeight ||
      r.right > innerWidth ||
      n.getClientRects().length !== 1
    )
      return null;
    const layers = [];
    for (let a = n.parentElement; a; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (
        !simple(s) ||
        s.backgroundImage !== 'none' ||
        generatedParts(a)?.length !== 0 ||
        a.getAnimations().length
      )
        return null;
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
        const ar = a.getBoundingClientRect();
        if (r.left < ar.left || r.right > ar.right || r.top < ar.top || r.bottom > ar.bottom)
          return null;
      }
      layers.push([s.backgroundColor, s.colorScheme, s.forcedColorAdjust, stateValues(a)]);
    }
    const body = [];
    for (const e of nodes) {
      const svg = e.namespaceURI === 'http://www.w3.org/2000/svg';
      if (
        !(svg ? svgTags : htmlTags).has(e.localName) ||
        e.shadowRoot ||
        e.matches(state) ||
        (e !== n &&
          e.getAttribute('role') &&
          !['img', 'presentation', 'none'].includes(e.getAttribute('role')))
      )
        return null;
      const s = getComputedStyle(e);
      const parts = generatedParts(e);
      if (
        !simple(s) ||
        !parts ||
        (s.pointerEvents === 'none' && e === n) ||
        s.backgroundAttachment !== 'scroll' ||
        (s.content && !['none', 'normal'].includes(s.content))
      )
        return null;
      const bg = s.backgroundImage;
      if (bg !== 'none') {
        const url = /^url\("([^"]+)"\)$/.exec(bg);
        if (!url || !staticPng(url[1])) return null;
      }
      if (e.localName === 'img' && (!e.complete || !e.naturalWidth || !staticPng(e.currentSrc)))
        return null;
      if (
        svg &&
        (['fill', 'stroke'].some(k => s[k].startsWith('url(')) ||
          s.fillOpacity !== '1' ||
          s.strokeOpacity !== '1' ||
          s.markerStart !== 'none' ||
          s.markerMid !== 'none' ||
          s.markerEnd !== 'none')
      )
        return null;
      const box = e.getBoundingClientRect();
      if (box.left < r.left || box.top < r.top || box.right > r.right || box.bottom > r.bottom)
        return null;
      const structure = Array.from(e.childNodes, c =>
        c.nodeType === Node.TEXT_NODE
          ? ['text', plainText(c.textContent.trim()) ? 'plain words' : c.textContent]
          : c.nodeType === Node.ELEMENT_NODE
            ? ['child', nodes.indexOf(c)]
            : null
      );
      body.push([
        e.namespaceURI,
        e.localName,
        inputLabel ? [n.type, !!n.value] : null,
        e.getAttribute('role'),
        stateValues(e),
        structure,
        parts,
        stateful
          ? cueSignature
            ? cueSignature(e)
            : ['class', 'id', 'title', 'aria-label', 'alt', 'data-icon'].map(k => e.getAttribute(k))
          : null,
        simpleLabel && bg === 'none'
          ? null
          : [
              box.left - r.left,
              box.top - r.top,
              box.width,
              box.height,
              e.clientWidth,
              e.clientHeight
            ],
        paint.map(p => s.getPropertyValue(p)),
        svg ? geometry.map(p => [e.getAttribute(p), s.getPropertyValue(p)]) : null,
        e.localName === 'img' ? [e.currentSrc, e.naturalWidth, e.naturalHeight] : null
      ]);
    }
    // Exclude visible overlaps and unexpected underlying layers at the center
    // and quadrants; the caller also excludes all screenshot-derived results.
    for (const [dx, dy] of [
      [0.5, 0.5],
      [0.25, 0.25],
      [0.75, 0.25],
      [0.25, 0.75],
      [0.75, 0.75]
    ]) {
      const stack = document.elementsFromPoint(r.left + r.width * dx, r.top + r.height * dy);
      if (
        !stack.length ||
        !n.contains(stack[0]) ||
        stack.some(e => !n.contains(e) && !e.contains(n))
      )
        return null;
    }
    return JSON.stringify([
      devicePixelRatio,
      matchMedia('(forced-colors: active)').matches,
      layers,
      body
    ]);
  }
  globalThis.pageContrast ??= {};
  globalThis.pageContrast.reuseKey = key;
})();
void 0;
