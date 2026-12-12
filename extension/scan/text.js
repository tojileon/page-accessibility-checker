globalThis.pageContrast ??= {};
globalThis.pageContrast.text = function (level, paint, targets, { stableRect, sampleRendered }) {
  const { measure, rgba, review, rgb, ratio, measuredPair } = paint;
  const { controlOwner, labelTargets, inactiveFinding, contentOwner } = targets;

  function textThreshold(style) {
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 56 / 3 && Number(style.fontWeight) >= 700);
    return level === 'AAA' ? (large ? 4.5 : 7) : large ? 3 : 4.5;
  }
  function textCheck(node, style, part) {
    // Chromium uses -webkit-text-fill-color for the rendered ink when set.
    return measure(node, style.webkitTextFillColor || style.color, textThreshold(style), part);
  }

  // Parts of the text checker, in dependency order. Each reads what it needs from scan.
  const scan = {
    level,
    stableRect,
    sampleRendered,
    measure,
    review,
    rgba,
    rgb,
    ratio,
    measuredPair,
    textThreshold,
    textCheck
  };
  for (const part of ['textGeometry', 'textLayers', 'textLabels'])
    Object.assign(scan, globalThis.pageContrast[part](scan));
  const { possibleTextLayer, labelCheck, generatedCheck, hasEmptyClip, descendantText, inkBands } =
    scan;

  function visibleAction(node) {
    return (
      node?.nodeType === 1 &&
      node.matches('a[href],button') &&
      node.innerText.trim() &&
      node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      node.getBoundingClientRect().width
    );
  }
  const significantChildren = node =>
    Array.from(node.childNodes).filter(
      child => child.nodeType === 1 || (child.nodeType === 3 && child.data.trim())
    );
  function separatorReason(text) {
    const mark = text.data.trim();
    if (!['|', '(', ')'].includes(mark)) return;
    const e = text.parentElement;
    if (
      controlOwner(e) ||
      e.closest(
        'pre,code,kbd,samp,var,math,svg,label,p,h1,h2,h3,h4,h5,h6,[role=math],[aria-label],[aria-labelledby],[contenteditable=true]'
      )
    )
      return;
    if (mark === '|') {
      const wrapped = e.matches('span') && significantChildren(e).length === 1;
      const container = wrapped ? e.parentElement : e;
      if (!container || container.childNodes.length > 150) return;
      const parts = significantChildren(container);
      const index = parts.indexOf(wrapped ? e : text);
      if (!visibleAction(parts[index - 1]) || !visibleAction(parts[index + 1])) return;
      const divider = wrapped && /(?:^|[-_\s])(divider|separator)(?:$|[-_\s])/i.test(e.className);
      const doc = e.ownerDocument;
      const footerLinks =
        parts.length >= 7 &&
        parts.length % 2 === 1 &&
        parts.every((p, i) =>
          i % 2
            ? p.nodeType === 3 && p.data.trim() === '|'
            : visibleAction(p) && p.matches('a[href]') && /\p{L}{2}/u.test(p.innerText)
        ) &&
        doc.documentElement.scrollHeight -
          (container.getBoundingClientRect().bottom + doc.defaultView.scrollY) <
          100;
      if (divider || footerLinks || container.closest('nav,[role=navigation],footer'))
        return 'This bar separates independently labelled navigation actions.';
    } else {
      // Verify the displayed source against the preceding story URL, including
      // optional publisher paths. Parentheses in ordinary prose remain text.
      const parts = significantChildren(e);
      const source = parts[1],
        story = e.previousElementSibling;
      if (
        parts.length !== 3 ||
        parts[0].nodeType !== 3 ||
        parts[0].data.trim() !== '(' ||
        parts[2].nodeType !== 3 ||
        parts[2].data.trim() !== ')' ||
        !visibleAction(source) ||
        !source.matches('a[href]') ||
        !visibleAction(story) ||
        !story.matches('a[href]')
      )
        return;
      const siblings = significantChildren(e.parentElement);
      if (siblings[siblings.indexOf(e) - 1] !== story) return;
      const label = source.innerText.trim();
      if (!/^[\w.-]+\.[a-z]{2,}(?:\/[\w./%-]+)?$/i.test(label) || !/^https?:$/.test(story.protocol))
        return;
      const [host, ...path] = label.split('/');
      const domain = host.toLowerCase();
      if (story.hostname !== domain && !story.hostname.endsWith('.' + domain)) return;
      const prefix = '/' + path.join('/');
      if (path.length && story.pathname !== prefix && !story.pathname.startsWith(prefix + '/'))
        return;
      return 'These parentheses frame a source link that repeats the adjacent story’s domain. Both links are checked separately.';
    }
  }
  function applicability(check, status, expectation, reason) {
    // Keep measured colors, bounds and the source node in the result.
    const evidence = check.line.split(' · Expected:')[0];
    return {
      ...check,
      iconKey: undefined,
      status,
      line: evidence + ' · Expected: ' + expectation + ' · ' + reason
    };
  }
  function possibleBrandLink(link) {
    const doc = link.ownerDocument;
    if (
      !link.matches('a[href]') ||
      link.innerText.trim() ||
      link.childElementCount !== 1 ||
      !link.firstElementChild.matches('img') ||
      link.matches('[role],[aria-current],[aria-expanded],[aria-pressed]') ||
      !/^https?:$/.test(link.protocol) ||
      link.origin !== doc.location.origin ||
      link.pathname !== '/' ||
      link.search ||
      link.hash
    )
      return false;
    const box = link.firstElementChild.getBoundingClientRect();
    if (
      !box.width ||
      !box.height ||
      box.top + doc.defaultView.scrollY > 100 ||
      box.width > 160 ||
      box.height > 80
    )
      return false;
    const title = doc.title.trim().toLowerCase();
    // Require a nearby, independently clickable site name. Limit the search
    // to the local masthead even on pages built with layout tables.
    const header = link.closest('header,[role=banner],tr') || link.parentElement;
    return Array.from(header.querySelectorAll('a[href]')).some(other => {
      if (other === link || other.origin !== link.origin || !visibleAction(other)) return false;
      const name = other.innerText.trim().toLowerCase();
      if (name !== title) return false;
      const rect = other.getBoundingClientRect();
      return (
        rect.top < box.bottom &&
        rect.bottom > box.top &&
        rect.left - box.right <= 24 &&
        box.left - rect.right <= 24
      );
    });
  }
  function textRuns(n, part, owns, nodes = descendantText(n)) {
    const checks = [];
    for (const t of nodes) {
      // A text node directly in a shadow root has its host as the styled element.
      const e = t.parentElement || t.parentNode?.host;
      if (
        !owns(e) ||
        hasEmptyClip(e) ||
        e.closest('svg,script,style,textarea,select:not([multiple])') ||
        !t.textContent.trim() ||
        !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      )
        continue;
      const range = n.ownerDocument.createRange();
      range.selectNodeContents(t);
      const rects = Array.from(range.getClientRects()).filter(r => r.width && r.height);
      if (!rects.length) continue;
      const style = getComputedStyle(e);
      const glyph = t.textContent.trim();
      // An X that stands for an independently named action is a graphic.
      // Keep an actual letter (e.g. a keyboard key named X) in text contrast.
      const action = glyph.length === 1 && n.getAttribute('aria-label')?.trim();
      if (
        /^[xX×✕✖]$/u.test(glyph) &&
        n.matches('button,[role="button"]') &&
        !n.isContentEditable &&
        n.textContent.trim() === glyph &&
        action &&
        !/^[xX×✕✖]$/u.test(action) &&
        (!/^[xX]$/.test(glyph) || /\b(close|dismiss|remove|delete|clear|cancel)\b/i.test(action))
      ) {
        const result = labelCheck(e, style, 'Button symbol', rects, '', 3);
        checks.push({ ...result, textEvidence: false, sourceNode: e });
      } else if (/^[\uE000-\uF8FF]$/u.test(glyph)) {
        checks.push({
          ...measure(e, style.color, 3, 'Icon-font glyph'),
          sourceNode: e
        });
      } else {
        let result = labelCheck(e, style, part, rects);
        if (result.layerOverlap) {
          const bands = inkBands(e, t.textContent, style, rects);
          if (bands && !possibleTextLayer(e, bands)) result = labelCheck(e, style, part, bands);
        }
        const separator = separatorReason(t);
        checks.push(
          separator
            ? applicability(result, 'Exempt', 'no text minimum for decoration', separator)
            : result
        );
      }
    }
    return checks;
  }
  function contentChecks(n, kind) {
    if (kind === 'Label') {
      const targets = labelTargets.get(n) || new Set();
      if (n.control) targets.add(n.control);
      if (targets.size) {
        const states = Array.from(targets, inactiveFinding);
        if (states.every(Boolean))
          return states.find(s => s[0].status === 'Review needed') || states[0];
      }
    }
    const checks = textRuns(n, kind, e => !controlOwner(e) && contentOwner(e) === n);
    for (const e of [n, ...n.querySelectorAll('*')]) {
      if (
        controlOwner(e) ||
        contentOwner(e) !== n ||
        !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      )
        continue;
      for (const pseudo of ['::before', '::after']) {
        const style = getComputedStyle(e, pseudo);
        if (
          ['normal', 'none'].includes(style.content) ||
          style.display === 'none' ||
          style.visibility !== 'visible' ||
          style.opacity === '0'
        )
          continue;
        const generated = generatedCheck(e, style, pseudo);
        if (generated) checks.push(generated);
      }
    }
    return checks;
  }

  return {
    contentChecks,
    textRuns,
    labelCheck,
    possibleBrandLink,
    applicability,
    possibleTextLayer,
    generatedCheck,
    hasEmptyClip,
    textThreshold,
    textCheck
  };
};
