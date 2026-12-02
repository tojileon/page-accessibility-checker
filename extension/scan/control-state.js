globalThis.pageContrast ??= {};
globalThis.pageContrast.controlState = function (
  paint,
  { controlOwner },
  text,
  { stableRect, sampleRendered }
) {
  const { background, rgb, hex, canvasColor, review, rgba, measure, ratio, measuredPair } = paint;
  const { hasEmptyClip, textThreshold, textCheck } = text;

  function stateImageName(image) {
    // Explicit action names describe the *next* state. Past-participle
    // labels describe the current state. Do not infer this from row text.
    const label = (image.getAttribute('aria-label') || image.alt || '').trim().toLowerCase();
    const named = {
      expand: 'collapsed',
      collapse: 'expanded',
      expanded: 'expanded',
      collapsed: 'collapsed'
    };
    const indicated = Object.hasOwn(named, label) ? named[label] : null;
    try {
      const url = new URL(image.currentSrc || image.src);
      const names = [
        url.pathname.split('/').pop(),
        url.searchParams.get('name'),
        url.searchParams.get('resource')
      ];
      for (const name of names) {
        const match =
          /(?:^|[-_])(expanded|collapsed)\.(?:svg|png|gif|webp)(?:\.(?:xhtml|jsf|faces))?$/i.exec(
            decodeURIComponent(name || '')
          );
        if (match) {
          const actual = match[1].toLowerCase();
          return indicated && indicated !== actual ? 'conflicting' : actual;
        }
      }
    } catch {
      /* Opaque sources have no inspectable filename. */
    }
    return indicated;
  }
  const nativeReferences = new Map();
  const nativePaintProperties = [
    'appearance',
    'accent-color',
    'color',
    'background-color',
    'background-image',
    'background-clip',
    'box-shadow',
    'border-image-source',
    'outline-style',
    'filter',
    'opacity',
    'mix-blend-mode',
    'mask-image',
    ...['top', 'right', 'bottom', 'left'].flatMap(side =>
      ['width', 'style', 'color'].map(prop => 'border-' + side + '-' + prop)
    ),
    ...['top-left', 'top-right', 'bottom-left', 'bottom-right'].map(
      corner => 'border-' + corner + '-radius'
    )
  ];
  function fieldSurroundings(n) {
    const parent = n.assignedSlot || n.parentElement || n.getRootNode().host;
    const root = n.getRootNode();
    if (!parent || !root.elementsFromPoint) return;
    const outside = background(parent),
      r = n.getBoundingClientRect();
    if (!outside || !r.width || !r.height) return;
    const x = (r.left + r.right) / 2,
      y = (r.top + r.bottom) / 2;
    const win = n.ownerDocument.defaultView;
    // A DOM parent can be white while a sibling image is actually painted
    // behind the control. Check the boundary and the stack beneath its center.
    const ancestors = new Set();
    for (let e = parent; e; e = e.assignedSlot || e.parentElement || e.getRootNode().host)
      ancestors.add(e);
    for (const [px, py] of [
      [x, y],
      [r.left - 1, y],
      [r.right + 1, y],
      [x, r.top - 1],
      [x, r.bottom + 1]
    ]) {
      if (px < 0 || px >= win.innerWidth || py < 0 || py >= win.innerHeight) return;
      const stack = root.elementsFromPoint(px, py);
      if (px === x && py === y && !stack.some(e => n === e || n.contains(e))) return;
      let first;
      for (const e of stack) {
        if (n === e || n.contains(e)) continue;
        if (!ancestors.has(e)) return;
        first ||= e;
        const s = getComputedStyle(e);
        if (s.backgroundImage !== 'none') return;
        if (rgb(s.backgroundColor)) break;
      }
      // Large inline parents can have a CSS background over only part of the
      // control. Verify that the actual hit ancestor resolves to the same paint.
      const sampled = first && background(first);
      if (!sampled || hex(sampled) !== hex(outside)) return;
    }
    return outside;
  }
  function matchesNativePaint(n, outside) {
    const style = getComputedStyle(n);
    if (
      !outside ||
      !['auto', 'menulist', 'textfield', 'checkbox', 'radio'].includes(style.appearance)
    )
      return false;
    if (
      n.matches(
        ':focus,:hover,:indeterminate,[role],[aria-checked],[aria-selected],[aria-expanded],select[multiple]'
      )
    )
      return false;
    // Date, range, color, search and other compound widgets have separately
    // stylable internal parts which the outer element cannot characterize.
    if (
      n.localName === 'input' &&
      !['checkbox', 'radio', 'text', 'email', 'password', 'url', 'tel'].includes(n.type)
    )
      return false;
    if (n.localName === 'select' && n.size > 1) return false;
    const canvas = canvasColor(n.ownerDocument);
    if (!canvas || hex(outside) !== hex(canvas.slice(0, 3))) return false;
    if (
      ['::before', '::after'].some(
        p => !['none', 'normal'].includes(getComputedStyle(n, p).content)
      )
    )
      return false;
    for (let e = n; e; e = e.assignedSlot || e.parentElement || e.getRootNode().host) {
      const s = getComputedStyle(e);
      if (
        s.opacity !== '1' ||
        s.filter !== 'none' ||
        s.mixBlendMode !== 'normal' ||
        s.maskImage !== 'none' ||
        s.clipPath !== 'none' ||
        s.transform !== 'none'
      )
        return false;
    }
    let reference = nativeReferences.get(n.ownerDocument);
    if (!reference) {
      const host = n.ownerDocument.createElement('div');
      host.style.cssText =
        'all:initial!important;position:fixed!important;left:-10000px!important;pointer-events:none!important;visibility:hidden!important';
      n.ownerDocument.documentElement.append(host);
      reference = host.attachShadow({ mode: 'closed' });
      nativeReferences.set(n.ownerDocument, reference);
    }
    const copy = n.ownerDocument.createElement(n.localName);
    if (n.localName === 'input') {
      copy.type = n.type;
      copy.checked = n.checked;
    }
    if (n.placeholder) copy.placeholder = 'x';
    copy.style.colorScheme = style.colorScheme;
    reference.append(copy);
    const clean = getComputedStyle(copy);
    const props = [
      ...nativePaintProperties,
      '-webkit-text-fill-color',
      '-webkit-text-stroke-width',
      'text-shadow',
      'forced-color-adjust',
      'outline-color',
      'outline-width',
      'outline-offset'
    ];
    if (n.matches('input[type=checkbox],input[type=radio]')) props.push('width', 'height');
    let equal = props.every(prop => style.getPropertyValue(prop) === clean.getPropertyValue(prop));
    if (equal && n.matches(':placeholder-shown') && n.placeholder) {
      const actual = getComputedStyle(n, '::placeholder'),
        baseline = getComputedStyle(copy, '::placeholder');
      equal = ['color', '-webkit-text-fill-color', 'opacity', 'text-shadow'].every(
        prop => actual.getPropertyValue(prop) === baseline.getPropertyValue(prop)
      );
    }
    copy.remove();
    return equal;
  }
  function nativeChecks(n) {
    if (
      !n.matches('input,textarea,select') ||
      n.matches('input[type=image],input[type=button],input[type=submit],input[type=reset]')
    )
      return [];
    if (
      n.matches('input[type=radio],input[type=checkbox]') &&
      hasEmptyClip(n) &&
      Array.from(n.labels || []).some(
        label => !hasEmptyClip(label) && label.getClientRects().length
      )
    ) {
      return [
        review(
          'Selection indicator',
          '3:1 if required to identify the state',
          'The native input is visually clipped. Its label text is checked separately. Inspect the custom checked and unchecked indicators.'
        )
      ];
    }
    const checks = [],
      style = getComputedStyle(n),
      outside = fieldSurroundings(n);
    const textField =
      n.localName === 'textarea' ||
      ['text', 'search', 'email', 'url', 'password', 'tel', 'number'].includes(n.type);
    function checkText(s, part) {
      if (parseFloat(s.webkitTextStrokeWidth) > 0 || s.textShadow !== 'none')
        return review(part, textThreshold(s) + ':1', 'Inspect the painted text stroke or shadow.');
      if (!outside && !rgb(style.backgroundColor)) {
        return review(
          part,
          textThreshold(s) + ':1',
          'The transparent field may expose a different background. Sample the rendered text.'
        );
      }
      if (s.opacity === '1' || s === style) return textCheck(n, s, part);
      const ink = rgba(s.webkitTextFillColor || s.color);
      if (!ink) return review(part, textThreshold(s) + ':1', 'Inspect the translucent text.');
      return measure(
        n,
        'rgba(' + ink.slice(0, 3).join(', ') + ', ' + ink[3] * Number(s.opacity) + ')',
        textThreshold(s),
        part
      );
    }
    if (textField) {
      if (n.matches(':placeholder-shown') && n.placeholder)
        checks.push(checkText(getComputedStyle(n, '::placeholder'), 'Placeholder'));
      else if (n.value) checks.push(checkText(style, 'Input text'));
    }
    if (n.matches('select:not([multiple])') && n.size <= 1 && n.selectedIndex >= 0)
      checks.push(checkText(style, 'Displayed selection'));
    if (matchesNativePaint(n, outside)) {
      checks.push({
        status: 'Exempt',
        line: 'Supported native appearance and surrounding canvas match the browser reference (SC 1.4.11).'
      });
      return checks;
    }
    if (n.type === 'number' || (n.type === 'search' && n.value))
      checks.push(
        review(
          'Native field accessory',
          '3:1 for required visual cues',
          'Inspect the spin buttons or clear icon separately.'
        )
      );
    if (textField) {
      const inside = background(n);
      if (!outside && inside && stableRect?.(n)) {
        const surround = sampleRendered?.fieldBoundary?.(n, inside);
        if (surround && ratio(inside, surround) >= 3) {
          checks.push(
            measuredPair(inside, surround, 3, 'Field boundary (verified rendered edges)')
          );
          return checks;
        }
      }
      if (
        outside &&
        inside &&
        style.boxShadow === 'none' &&
        style.borderImageSource === 'none' &&
        style.outlineStyle === 'none'
      ) {
        if (ratio(inside, outside) >= 3) {
          checks.push(measuredPair(inside, outside, 3, 'Field surface against surroundings'));
          return checks;
        }
        const sides = ['Top', 'Right', 'Bottom', 'Left'];
        const border = rgb(style.borderTopColor);
        if (
          border &&
          sides.every(
            k =>
              style['border' + k + 'Style'] === 'solid' &&
              parseFloat(style['border' + k + 'Width']) > 0 &&
              style['border' + k + 'Color'] === style.borderTopColor
          )
        ) {
          const edge = measuredPair(border, outside, 3, 'Field border against surroundings');
          if (edge.status === 'Pass') checks.push(edge);
          else
            checks.push(
              review(
                'Field boundary',
                '3:1 when needed to locate the field',
                'Border ' +
                  hex(border) +
                  ' against ' +
                  hex(outside) +
                  ': ' +
                  ratio(border, outside).toFixed(3) +
                  ':1. Check for another identifying cue.'
              )
            );
          return checks;
        }
      }
    }
    checks.push(
      review(
        'Native control appearance',
        '3:1 for author-styled visual cues',
        'Could not establish an unmodified native appearance or a reliable boundary. Inspect the relevant boundary or indicator.'
      )
    );
    return checks;
  }
  const stateCues = {
    'aria-sort': /sort|ascending|descending/i,
    'aria-expanded': /expand|collapse|disclos|chevron|caret|arrow|opener|toggler/i,
    'aria-checked': /check|tick|radio|switch/i,
    'aria-selected': /select|tick|check/i,
    'aria-current': /current|active[-_ ]?page/i,
    'aria-pressed': /press|toggle|on[-_ ]?off/i
  };
  function identifiesCue(n, node, cue) {
    for (let e = node; e; e = e.parentElement) {
      if (e === n && node !== n) break;
      if (cue === stateCues['aria-expanded'] && e.localName === 'img') {
        const explicit = stateImageName(e);
        if (explicit)
          return (
            explicit === (n.getAttribute('aria-expanded') === 'true' ? 'expanded' : 'collapsed')
          );
      }
      const names = ['id', 'class', 'aria-label', 'alt', 'title', 'data-icon'].map(
        a => e.getAttribute(a) || ''
      );
      if (e.matches('img,input[type=image]')) {
        try {
          const u = new URL(e.currentSrc || e.src);
          if (['http:', 'https:', 'file:'].includes(u.protocol)) {
            names.push(decodeURIComponent(u.pathname.split('/').pop()));
            for (const key of ['name', 'resource']) names.push(u.searchParams.get(key) || '');
          }
        } catch {
          /* Missing or invalid source URL. */
        }
      }
      if (names.some(s => cue.test(s))) return true;
      if (e === n) break;
    }
    return false;
  }
  function ownsPart(n, node) {
    const owner = controlOwner(node);
    if (owner === n) return true;
    // A header can delegate its sort button; a tree item can delegate its expander.
    // Independent menu buttons and nested tree items get their own findings.
    if (!owner || !n.contains(owner) || controlOwner(owner.parentElement) !== n) return false;
    return ['aria-sort', 'aria-expanded'].some(
      attr =>
        n.hasAttribute(attr) && !owner.hasAttribute(attr) && identifiesCue(n, node, stateCues[attr])
    );
  }
  function unresolvedStates(n, checks) {
    const unresolved = [];
    for (const [attribute, cue] of Object.entries(stateCues)) {
      const value = n.getAttribute(attribute);
      if (
        value === null ||
        value === 'none' ||
        (value === 'false' && ['aria-current', 'aria-selected'].includes(attribute))
      )
        continue;
      const identified = checks.some(c => {
        if (c.stateAttribute === attribute && ['Pass', 'Fail'].includes(c.status)) return true;
        if (!c.sourceNode || !['Pass', 'Fail'].includes(c.status)) return false;
        return identifiesCue(n, c.sourceNode, cue);
      });
      if (!identified) {
        let tip = 'Locate the state indicator independently of the label.';
        if (['aria-current', 'aria-selected'].includes(attribute)) {
          const fill = rgb(getComputedStyle(n).backgroundColor);
          const outside = fill && fieldSurroundings(n);
          if (outside && hex(fill) !== hex(outside))
            tip +=
              ' Current surface candidate: ' +
              ratio(fill, outside).toFixed(3) +
              ':1 (' +
              hex(fill) +
              ' on ' +
              hex(outside) +
              '). Confirm that this fill identifies the current state.';
        }
        unresolved.push(review(attribute + '=' + value, '3:1 for the visual state cue', tip));
      }
    }
    return unresolved;
  }

  function removeNativeReferences() {
    for (const reference of nativeReferences.values()) reference.host.remove();
  }

  return {
    nativeChecks,
    ownsPart,
    unresolvedStates,
    stateCues,
    identifiesCue,
    stateImageName,
    removeNativeReferences
  };
};
