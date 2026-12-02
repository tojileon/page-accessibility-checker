// Loaded in the extension's isolated world before a baseline or comparison scan.
globalThis.pageContrast ??= {};
globalThis.pageContrast.compare = (() => {
  const stateAttrs = [
    'aria-sort',
    'aria-checked',
    'aria-selected',
    'aria-expanded',
    'aria-current',
    'aria-pressed'
  ];
  function scope(n) {
    const root = n.getRootNode();
    const owner = root.host || n.ownerDocument.defaultView.frameElement;
    if (!owner) return '';
    const peers = Array.from(owner.getRootNode().querySelectorAll(owner.localName));
    return scope(owner) + '/' + owner.localName + ':' + (owner.id || peers.indexOf(owner));
  }
  function signature(item) {
    const n = item.n;
    const name = item.title.replace(/^\d+\. /, '');
    const id = JSON.stringify([
      scope(n),
      n.localName,
      n.id || n.getAttribute('name') || name,
      n.type || '',
      n.role || ''
    ]);
    const state = stateAttrs
      .map(a => n.getAttribute(a))
      .concat(n.matches('input[type=checkbox],input[type=radio]') ? n.checked : null);
    const cues = {};
    function add(cue) {
      cues[cue] = (cues[cue] || 0) + 1;
    }
    function transparent(color) {
      return color === 'transparent' || color === 'rgba(0, 0, 0, 0)';
    }
    for (const e of [n, ...n.querySelectorAll('*')]) {
      if (
        !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
        !e.getClientRects().length
      )
        continue;
      const s = getComputedStyle(e);
      if (
        e.matches('svg,img,canvas') &&
        e.getBoundingClientRect().width &&
        e.getBoundingClientRect().height
      )
        add(e.localName + ' icon');
      // Only compare solid paints against a known flat adjacent background.
      let backdrop;
      for (let a = e.parentElement; a; a = a.parentElement) {
        const style = getComputedStyle(a);
        if (style.backgroundImage !== 'none' || style.opacity !== '1') break;
        if (!transparent(style.backgroundColor)) {
          backdrop = style.backgroundColor;
          break;
        }
      }
      const surface = transparent(s.backgroundColor) ? backdrop : s.backgroundColor;
      if (e.matches('path,circle,ellipse,line,rect,polygon,polyline,use')) {
        const fill =
          !e.matches('line') &&
          s.fill !== 'none' &&
          !transparent(s.fill) &&
          Number(s.fillOpacity) > 0;
        const stroke =
          s.stroke !== 'none' &&
          !transparent(s.stroke) &&
          parseFloat(s.strokeWidth) > 0 &&
          Number(s.strokeOpacity) > 0;
        if (fill || stroke) add('painted SVG shape');
        if (
          surface &&
          ((fill && s.fill.startsWith('rgb(') && s.fill !== surface) ||
            (stroke && s.stroke.startsWith('rgb(') && s.stroke !== surface))
        )
          add('distinct SVG paint');
      }
      for (const part of ['', '::before', '::after']) {
        const css = part ? getComputedStyle(e, part) : s;
        if (
          part &&
          (['none', 'normal'].includes(css.content) ||
            css.display === 'none' ||
            css.visibility !== 'visible' ||
            css.opacity === '0')
        )
          continue;
        const prefix = part ? part + ' ' : '';
        if (part && !['""', "''"].includes(css.content) && !transparent(css.color))
          add(prefix + 'symbol');
        if (css.backgroundImage !== 'none') add(prefix + 'background image');
        if (css.maskImage !== 'none') add(prefix + 'mask');
        if (css.boxShadow !== 'none') add(prefix + 'shadow');
        if (!transparent(css.backgroundColor)) {
          add(prefix + 'background fill');
          const adjacent = part ? surface : backdrop;
          if (adjacent && adjacent !== css.backgroundColor) add(prefix + 'distinct background');
        }
        if (
          ['Top', 'Bottom', 'Left', 'Right'].some(
            side =>
              parseFloat(css['border' + side + 'Width']) > 0 &&
              !transparent(css['border' + side + 'Color'])
          )
        )
          add(prefix + 'border');
      }
    }
    return { id, name, nameParts: item.nameParts, state: JSON.stringify(state), cues };
  }
  // report(item, kind, message), when given, receives each comparison verdict:
  // matched, missing, ambiguous, state, cues or new. The shared results panel
  // lists them as Windows theme comparison findings.
  function compare(items, current, saved, report) {
    function group(list) {
      const map = new Map();
      list.forEach((v, i) => {
        if (!map.has(v.id)) map.set(v.id, []);
        map.get(v.id).push(i);
      });
      return map;
    }
    const before = group(saved),
      after = group(current);
    function flag(item, kind, message) {
      if (item.status === 'Pass') item.status = 'Review needed';
      item.details = 'Theme comparison · ' + message + '\n' + item.details;
      report?.(item, kind, message);
    }
    for (const [id, indexes] of before) {
      const matches = after.get(id) || [];
      const prev = saved[indexes[0]];
      if (!matches.length) {
        const message =
          'Missing from current scan (' +
          indexes.length +
          '). Restore the same page state and confirm whether this control disappeared.';
        const missing = {
          title: prev.name,
          nameParts: prev.nameParts || [{ text: prev.name, lang: '' }],
          status: 'Review needed',
          details: 'Theme comparison · ' + message
        };
        items.push(missing);
        report?.(missing, 'missing', message);
        continue;
      }
      if (matches.length !== 1 || indexes.length !== 1) {
        matches.forEach(i =>
          flag(
            items[i],
            'ambiguous',
            'Ambiguous controls with the same identity. Normal: ' +
              indexes.length +
              ', current: ' +
              matches.length +
              '. Inspect individually.'
          )
        );
        continue;
      }
      const i = matches[0],
        next = current[i];
      if (next.state !== prev.state) {
        flag(
          items[i],
          'state',
          'Control state changed. Restore the baseline state and compare again.'
        );
        continue;
      }
      const lost = Object.keys(prev.cues).filter(k => (next.cues[k] || 0) < prev.cues[k]);
      if (lost.length)
        flag(
          items[i],
          'cues',
          'Potentially missing visual cues: ' +
            lost.join(', ') +
            '. Check whether an equivalent indicator is visible.'
        );
      else {
        const message = 'Matched control. No tracked cue count decreased.';
        items[i].details += '\nTheme comparison · ' + message;
        report?.(items[i], 'matched', message);
      }
    }
    current.forEach((v, i) => {
      if (!before.has(v.id)) flag(items[i], 'new', 'New or renamed control. No baseline match.');
    });
  }
  return { signature, compare };
})();
void 0;
