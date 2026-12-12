// Lives in Chrome's isolated world. Element references and page evidence stay in
// the document that was inspected. A fresh navigation creates a fresh session.
(() => {
  if (globalThis.wcagAudit) return;
  const pages = new Map();
  const stateSamples = new WeakMap();
  let pending, scanRoot, surface, initial, baseState, requestedState;
  const surfaces = globalThis.wcagUi.surfaces;
  const registry = globalThis.wcagChecks;
  function page() {
    if (!pages.has(location.href))
      pages.set(location.href, { active: 'Default state', states: new Map() });
    return pages.get(location.href);
  }
  function session(name = page().active) {
    const route = page();
    if (!route.states.has(name))
      route.states.set(name, {
        url: location.href,
        pageState: name,
        checks: [],
        manual: [],
        selection: [],
        draft: null
      });
    return route.states.get(name);
  }
  const language = globalThis.wcagLanguage;
  const { authoredText, selectorInRoot } = globalThis.wcagUi.dom;
  function pageTitle() {
    return {
      title: document.title,
      titleLanguage: document.title
        ? language.inherited(document.querySelector('head title') || document.documentElement)
        : 'en'
    };
  }
  function info() {
    const state = session();
    return {
      ...pageTitle(),
      pageState: state.pageState,
      openDialog: surfaces?.describe(surfaces.find()),
      states: [...page().states.keys()],
      draft: state.draft,
      spacingActive: globalThis.wcagGuided?.active() || false,
      hasResults: state.checks.length > 0 || Boolean(state.draft),
      // A Windows contrast theme such as Night sky is active.
      forcedColors: matchMedia('(forced-colors: active)').matches,
      // Any named state on this URL has results, manual records or a draft.
      hasSaved: [...page().states.values()].some(s => s.checks.length || s.manual.length || s.draft)
    };
  }
  function selectorFor(element) {
    if (!element || element.getRootNode() !== document) return '';
    return selectorInRoot(element, document);
  }
  function where(element, fallback, fallbackParts = [fallback], fieldEvidence = false) {
    if (!element) return { label: fallback, labelParts: fallbackParts };
    const root = element.getRootNode();
    const nearest = element.closest(
      'form,section,fieldset,nav,header,footer,main,dialog,[role="dialog"],[role="alertdialog"]'
    );
    const region = scanRoot && !surfaces.contains(scanRoot, nearest) ? scanRoot : nearest;
    const heading = region?.querySelector('legend,h1,h2,h3,h4');
    const context = region?.getAttribute('aria-label')
      ? language.quote(region.getAttribute('aria-label'), region)
      : language.quote(authoredText(heading).trim(), heading, true);
    if (!context.length && region?.id) context.push(region.id);
    const fieldLabel = element.labels?.[0];
    let label = language.quote(element.getAttribute('aria-label'), element);
    if (!label.length && !fieldEvidence)
      label = language.quote(authoredText(fieldLabel).trim(), fieldLabel, true);
    if (!label.length)
      label = fallback ? fallbackParts : language.quote(element.getAttribute('alt'), element);
    if (!label.length) label = [element.localName];
    const frame = element.ownerDocument.defaultView.frameElement;
    const sections = [];
    if (frame)
      sections.push([
        'Frame ',
        ...language.quote(frame.title || frame.name || frame.localName, frame)
      ]);
    if (root.host) sections.push(['Shadow host ', root.host.id || root.host.localName]);
    if (context.length) sections.push(context);
    sections.push(label);
    const labelParts = language.limit(
      sections.flatMap((parts, i) => (i ? [' → ', ...parts] : parts)),
      350
    );
    return {
      element,
      selector: selectorFor(element),
      label: language.plain(labelParts),
      labelParts
    };
  }
  // Mixed checks keep their element rules (valid-lang, blink and marquee).
  // Do not credit a component scan with document-level coverage.
  const localChecks = {
    language: { label: 'Language of passages', criterion: '3.1.2 AA' },
    timing: { label: 'Moving text', criterion: '2.2.2 A' }
  };
  function begin(ids, name, level = 'AA', reuse = true, mode = 'page', expected) {
    const root = mode === 'page' ? null : surfaces.find(mode);
    const target = root && surfaces.describe(root);
    if (mode === 'page' && expected === null && surfaces.find())
      throw new Error('Close the dialog before retesting the page.');
    if (expected && !surfaces.same(target, expected))
      throw new Error(
        'Reopen the same ' + expected.kind.toLowerCase() + ' before running these checks again.'
      );
    if (!root && mode === 'overlay')
      throw new Error(
        'No open dialog, menu, listbox, popover or tooltip found. Try a longer delay.'
      );
    if (target) {
      ids = ids.filter(id => !['title', 'bypass', 'zoom'].includes(id));
      if (!ids.length)
        throw new Error('These checks apply to the whole page. Close the dialog first.');
    }
    if (!expected && mode !== 'overlay') surfaces?.cancel();
    // Keep a new explicit CLI or toolbar state name. A default or used state
    // gets a sibling so that unrelated checks and review notes never merge.
    requestedState = name;
    const states = page().states;
    const previous = states.get(name);
    baseState = previous?.surface ? previous.baseState || 'Default state' : name;
    if (!target) name = baseState;
    else if (
      !surfaces.same(previous?.surface, target) &&
      (name === 'Default state' ||
        previous?.surface ||
        previous?.checks.length ||
        previous?.manual.length ||
        previous?.draft)
    ) {
      const prefix = baseState === 'Default state' ? '' : baseState + ' · ';
      const label = (prefix + target.kind + ' · ' + target.title).slice(0, 94);
      name = label;
      let i = 1;
      while (states.has(name) && !surfaces.same(states.get(name).surface, target))
        name = label + ' (' + ++i + ')';
    } else if (!previous?.surface) baseState = 'Default state';
    scanRoot = root;
    surface = target;
    globalThis.pageContrast?.cleanup?.();
    globalThis.wcagPanel.close();
    initial = root && surfaces.contains(root, surfaces.active());
    page().active = name;
    const time = new Date().toISOString();
    pending = registry
      .filter(check => ids.includes(check.id))
      .map(({ id, label, criterion }) => ({
        id,
        label,
        criterion: id === 'text' && level === 'AAA' ? '1.4.6 AAA' : criterion,
        ...(target && localChecks[id]),
        level,
        time,
        pageState: name,
        // Repeated identical icons share one page box when reuse is on.
        reuse,
        findings: []
      }));
    return { ids, name, scoped: !!root };
  }
  // Structured contrast metrics and example colors that meet the threshold, found
  // by making one measured color darker or lighter in OKLCH while the other stays
  // fixed. Keeping its hue and as much chroma as sRGB allows preserves a brand
  // color's character, where a blend toward white would wash it out. The closest
  // foreground comes first. A background is offered too when no foreground passes,
  // or when the passing one swaps which color is lighter. Gradients and unresolved
  // paint have no single pair, so they get no example.
  function contrastDetails(line, min, level, suggest) {
    const { ratio, luminance, oklch, fromOklch } = globalThis.pageContrast?.color || {};
    const ratioMatch = /Current: (?:at most )?([\d.]+):1/i.exec(line);
    const [, fgHex, bgHex] =
      /Current: [\d.]+:1 \((#[0-9a-f]{6}) on (#[0-9a-f]{6})\)/i.exec(line) || [];
    const data = { level };
    if (ratioMatch) data.ratio = Number(ratioMatch[1]);
    if (min) data.required = min;
    if (fgHex) {
      data.foreground = fgHex.toLowerCase();
      data.background = bgHex.toLowerCase();
    }
    const hasMetrics =
      data.ratio !== undefined || data.required !== undefined || data.foreground !== undefined;
    if (!suggest || !fromOklch || !fgHex || !min)
      return { text: '', data: hasMetrics ? data : undefined };
    const rgb = value =>
      value
        .slice(1)
        .match(/../g)
        .map(c => parseInt(c, 16));
    const hex = color => '#' + color.map(c => c.toString(16).padStart(2, '0')).join('');
    const rounded = (a, b) => Math.floor(ratio(a, b) * 100) / 100;
    const shown = (a, b) => rounded(a, b).toFixed(2) + ':1';
    // The closest variant of `moving` that reaches the threshold against `fixed`.
    function nearest(moving, fixed) {
      const [start, chroma, hue] = oklch(moving);
      const at = lightness => fromOklch([lightness, chroma, hue]);
      let best;
      for (const end of [0, 1]) {
        if (ratio(at(end), fixed) < min) continue;
        // Contrast only rises once the lightness passes the fixed color's, so
        // the passing lightnesses form one interval ending at black or white.
        let low = start,
          high = end;
        for (let step = 0; step < 30; step++) {
          const mid = (low + high) / 2;
          if (ratio(at(mid), fixed) >= min) high = mid;
          else low = mid;
        }
        // Rounding to 8-bit channels can fall just short of the threshold.
        let lightness = high,
          color = at(lightness);
        while (ratio(color, fixed) < min && lightness !== end) {
          lightness = end ? Math.min(1, lightness + 0.002) : Math.max(0, lightness - 0.002);
          color = at(lightness);
        }
        if (ratio(color, fixed) < min) continue;
        const distance = Math.abs(oklch(color)[0] - start);
        if (!best || distance < best.distance) best = { color, distance };
      }
      return best?.color;
    }
    const fg = rgb(fgHex),
      bg = rgb(bgHex);
    const foreground = nearest(fg, bg);
    const reversed =
      foreground && luminance(fg) > luminance(bg) !== luminance(foreground) > luminance(bg);
    const parts = [];
    if (foreground) {
      data.suggestedForeground = {
        color: hex(foreground),
        ratio: rounded(foreground, bg),
        swapsLightness: Boolean(reversed)
      };
      parts.push(
        'For example, ' +
          hex(foreground) +
          ' on ' +
          bgHex +
          ' gives ' +
          shown(foreground, bg) +
          (reversed ? ', but it swaps which color is lighter.' : '.')
      );
    } else parts.push('No foreground color reaches ' + min + ':1 on ' + bgHex + '.');
    if (!foreground || reversed) {
      const background = nearest(bg, fg);
      if (background) {
        data.suggestedBackground = {
          color: hex(background),
          ratio: rounded(fg, background)
        };
      } else if (!foreground) {
        data.needsBothChanges = true;
      }
      parts.push(
        background
          ? 'Keeping the foreground ' +
              fgHex +
              ', a background of ' +
              hex(background) +
              ' gives ' +
              shown(fg, background) +
              '.'
          : 'No background color reaches ' + min + ':1 with ' + fgHex + ', so change both colors.'
      );
    }
    return { text: ' ' + parts.join(' '), data };
  }
  function contrast(id, owner, label, check, ownerParts = [label]) {
    if (scanRoot && !surfaces.contains(scanRoot, owner)) return;
    const entry = pending?.find(item => item.id === id);
    if (!entry) return;
    const failed = check.status === 'Fail';
    const passed = check.status === 'Pass';
    if (check.status === 'Exempt') {
      entry.findings.push({
        ...where(owner, label, ownerParts),
        status: 'exempt',
        criterion: entry.criterion,
        title: label + ' — exempt',
        titleParts: [...ownerParts, ' — exempt'],
        evidence: check.line
      });
      return;
    }
    const location = passed
      ? { element: owner, label, labelParts: ownerParts }
      : where(owner, label, ownerParts);
    const rect = owner.getBoundingClientRect();
    if ((!rect.width || !rect.height) && id === 'graphic') {
      const painted = check.sourceNode || owner.querySelector('img,svg,canvas');
      if (painted && owner.contains(painted)) location.markerElement = painted;
    }
    if (passed) {
      entry.findings.push({
        ...location,
        status: 'pass',
        title: entry.label,
        criterion: entry.criterion,
        evidence: check.line
      });
      return;
    }
    // Copies of the same icon image at the same size, with identical evidence
    // (so the same measured colors), are listed as one finding with several
    // occurrences. The scanner's iconKey also covers state and effects, but only
    // pixel-analyzed images have one, so an image file and size key is the fallback.
    const source = check.sourceNode;
    const iconKey =
      id === 'graphic' &&
      (check.iconKey ||
        (source?.localName === 'img' && (source.currentSrc || source.src)
          ? JSON.stringify([
              source.currentSrc || source.src,
              source.getBoundingClientRect().width,
              source.getBoundingClientRect().height
            ])
          : ''));
    const icon = iconKey ? { iconKey, iconName: iconName(source) } : {};
    const suffix = failed
      ? id === 'text'
        ? ' — text contrast is too low'
        : ' — graphic contrast is too low'
      : ' — verify ' + entry.label.toLowerCase();
    // The measured threshold, such as 4.5:1 for body text or 3:1 for large text.
    const expected = /· Expected: (\d+(?:\.\d+)?):1/.exec(check.line)?.[1];
    const min = id === 'text' ? Number(expected) : Number(expected || (failed ? 3 : 0));
    const level = id === 'graphic' ? 'AA' : entry.level || 'AA';
    const details = contrastDetails(check.line, min, level, failed);
    entry.findings.push({
      ...location,
      ...icon,
      status: failed ? 'fail' : 'review',
      criterion: entry.criterion,
      title: label + suffix,
      titleParts: [...ownerParts, suffix],
      evidence:
        failed && details.text
          ? check.line.replace(
              / · (?:Aim for a painted foreground of |Change the background as well\. Best foreground here: ).*$/,
              ''
            )
          : check.line,
      ...(details.data ? { contrast: details.data } : {}),
      ...(failed
        ? {
            fix:
              id === 'text'
                ? 'Change the text or its background color to reach at least ' +
                  (expected ? expected + ':1.' : 'the ratio shown in the evidence.') +
                  details.text
                : 'Change the necessary icon, boundary, or state indicator color, or its adjacent color, to reach at least ' +
                  (expected || '3') +
                  ':1.' +
                  details.text,
            verify:
              'Remeasure the rendered colors in the same page state and check the contrast in other applicable states.'
          }
        : {
            verify:
              'Identify the text or visual cue users need and sample its actual adjacent colors in this page state. Compare the lowest applicable ratio with the threshold before deciding whether to change the colors.'
          })
    });
  }
  // One Windows theme comparison verdict per control (see comparison.js). A
  // matched control passes; every other verdict needs a person to look.
  const themeVerdicts = {
    missing: [' — missing under Night sky', 'Restore the baseline page state, then compare again.'],
    ambiguous: [' — cannot be matched to the baseline', 'Inspect each matching control.'],
    state: [
      ' — state differs from the baseline',
      'Restore the baseline page state, then compare again.'
    ],
    cues: [
      ' — visual cue may be lost',
      'Keep a visible boundary or indicator in forced colors, such as a border or outline in system colors.'
    ],
    new: [
      ' — not in the normal baseline',
      'Save a new normal baseline if this control is expected.'
    ]
  };
  function theme(owner, label, ownerParts = [label], kind, message) {
    const entry = pending?.find(item => item.id === 'theme');
    if (!entry) return;
    if (kind === 'matched') {
      entry.findings.push({
        element: owner,
        label,
        labelParts: ownerParts,
        status: 'pass',
        title: entry.label,
        criterion: entry.criterion,
        evidence: message
      });
      return;
    }
    const [suffix, advice] = themeVerdicts[kind] || [' — compare again', ''];
    entry.findings.push({
      ...where(owner, label, ownerParts),
      status: 'review',
      criterion: entry.criterion,
      title: label + suffix,
      titleParts: [...ownerParts, suffix],
      evidence: message,
      fix: kind === 'cues' ? advice : '',
      verify: kind === 'cues' ? '' : advice
    });
  }
  function iconName(n) {
    const named = n?.getAttribute?.('alt') || n?.getAttribute?.('title');
    if (named) return named.trim();
    const file = (n?.currentSrc || n?.src || '').split(/[?#]/)[0].split('/').pop();
    if (!file || file.length > 100 || String(n?.src).startsWith('data:')) return 'Icon';
    try {
      return decodeURIComponent(file)
        .replace(/\.(svg|png|gif|webp|jpe?g)(?:\.\w+)?$/i, '')
        .replace(/[_-]+/g, ' ');
    } catch {
      return 'Icon';
    }
  }
  // Capture problems that made a contrast check fall back to source analysis.
  function note(ids, notes) {
    for (const check of pending.filter(c => ids.includes(c.id)))
      check.notes = [...(check.notes || []), ...notes];
  }
  function incomplete(ids, reason, element) {
    for (const check of pending.filter(c => ids.includes(c.id))) {
      check.findings.push({
        ...where(element, surface?.title || 'Current page'),
        status: 'untested',
        criterion: check.criterion,
        title: reason,
        evidence: 'This part of the page has no verdict.'
      });
    }
  }
  // Rules that test the document as a whole rather than one element.
  const pageRules = [
    'document-title',
    'html-has-lang',
    'html-lang-valid',
    'bypass',
    'meta-viewport',
    'meta-refresh',
    'meta-refresh-no-exceptions'
  ];
  // axe marks these rules experimental: their violations are listed for review.
  const experimentalRules = ['td-has-header', 'label-content-name-mismatch'];
  const experimentalNote =
    'axe marks this rule as experimental. Confirm the result before reporting it.';
  const fieldVerify =
    'In the browser’s accessibility tree, confirm the field’s name describes its purpose and matches the intended visible label.';
  const nameVerify =
    'Inspect the computed accessible name in the browser’s accessibility tree and confirm that it includes the visible label’s wording.';
  function labelNameGuidance(status) {
    return {
      fix:
        status === 'fail'
          ? 'Include the visible label’s wording in the accessible name. Use the visible label as the name where possible.'
          : 'If the accessible name omits the visible label’s wording, use that wording in the name.',
      verify: nameVerify
    };
  }
  const semanticFixes = {
    'button-name':
      'Give the button text that describes its action. For an icon-only button, provide an accessible name using aria-label or aria-labelledby.',
    'input-button-name': 'Set the button’s value to text that describes its action.',
    'link-name':
      'Give the link text that identifies its destination or purpose. For an image-only link, provide an equivalent accessible name.',
    'aria-command-name':
      'Name the control using its visible text or an aria-labelledby reference. If the control only contains an icon, provide a text name that describes its purpose.',
    'image-alt':
      'Add alt text that conveys the image’s purpose in context. Use alt="" if the image is purely decorative.',
    'input-image-alt': 'Set the image button’s alt text to the action it performs.',
    'svg-img-alt':
      'Give the SVG an accessible name that conveys its purpose. If it is decorative and provides no control name, hide it from assistive technology.',
    'document-title': 'Set a non-empty document title that identifies the page’s topic or purpose.',
    'html-has-lang': 'Set a valid language tag on the html element for the page’s main language.',
    'html-lang-valid': 'Use a valid language tag for the page’s main language on the html element.',
    'valid-lang': 'Use a valid language tag for the language of this passage.',
    'aria-hidden-focus':
      'If users should be able to reach the control, expose it to assistive technology. If the region is intentionally hidden, make its descendants unavailable to keyboard focus as well.',
    'nested-interactive':
      'Move the nested control out of the interactive ancestor so each action has its own element and keyboard stop.',
    'aria-required-parent':
      'Place the element inside the container required by its role, or use a role that matches the actual structure.',
    'aria-required-children':
      'Provide the child roles required by this container, or use a role that matches the actual structure.',
    'aria-prohibited-attr':
      'Remove the prohibited ARIA attribute if it serves no purpose. If it expresses a real control state, use an element or role that supports that state.',
    'aria-allowed-attr':
      'Use only ARIA attributes supported by the element’s role. If this attribute expresses a real control state, use an element or role that supports it.',
    // Used when no field inspection supplied a more specific fix.
    label:
      'Add a descriptive visible label and associate it with the field, using the label’s for attribute or by wrapping the field in the label.',
    'select-name':
      'Add a descriptive visible label and associate it with the select, using the label’s for attribute or by wrapping the select in the label.',
    'aria-input-field-name':
      'Add a descriptive visible label and point the field to it with aria-labelledby.',
    'aria-toggle-field-name':
      'Give the toggle visible text that describes the setting, or point it to a visible label with aria-labelledby.',
    'area-alt': 'Give the image map area alt text that identifies its link destination or purpose.',
    'role-img-alt':
      'Give the role="img" element an accessible name that conveys its purpose, using aria-label or aria-labelledby. If it is decorative, remove the role and hide it from assistive technology.',
    'object-alt':
      'Give the object an accessible name that conveys its content or purpose, using aria-label, aria-labelledby or a title attribute.',
    'frame-title': 'Give the frame a title attribute that describes its content.',
    bypass:
      'Provide a way to skip repeated content, such as a skip link to the main content, a main landmark or a heading at the start of the main content.',
    'autocomplete-valid':
      'Use the HTML autocomplete token that matches the information the field collects. Remove the attribute if no token applies.',
    'link-in-text-block':
      'Underline the link or distinguish it from the surrounding text without relying on color alone.',
    'scrollable-region-focusable':
      'Let keyboard users scroll the region: give it tabindex="0" and an accessible name, or make sure it contains a focusable element.',
    'meta-viewport':
      'Remove user-scalable=no from the viewport meta tag, and remove maximum-scale or set it to at least 2.',
    'meta-refresh-no-exceptions': 'Remove the delayed refresh and let users request the update.',
    'meta-refresh':
      'Remove the timed meta refresh. Redirect on the server instead, or let users choose when the page updates.',
    blink: 'Remove the blink element. Use static styling if the content needs emphasis.',
    marquee:
      'Replace the marquee element with static content, or provide a control that pauses, stops or hides the movement.',
    'aria-required-attr':
      'Add the ARIA attributes required by the element’s role, such as aria-checked for a checkbox or aria-valuenow for a slider, and keep them in sync with the current state.',
    'aria-valid-attr-value':
      'Give the ARIA attribute a value it allows. Make sure any ID reference points to an element on the page.',
    list: 'Make the ul or ol contain only li elements, plus any script or template elements, as direct children.',
    listitem: 'Place the li element directly inside a ul, ol or menu element.',
    'definition-list':
      'Make the dl contain only dt and dd groups, optionally wrapped in div elements, plus any script or template elements.',
    dlitem:
      'Place the dt or dd element inside a dl, directly or within a div that is a child of the dl.',
    'td-headers-attr':
      'Make each ID in the cell’s headers attribute refer to a header cell in the same table.',
    'th-has-data-cells':
      'Make sure each header cell labels data cells in the table. Use a td element for a cell that labels no data.',
    'aria-roles': 'Use a valid, non-abstract ARIA role, or remove the role attribute.',
    'aria-valid-attr':
      'Correct the ARIA attribute’s spelling, or remove it if it is not a defined ARIA attribute.',
    'aria-conditional-attr':
      'Remove the ARIA attribute where the element’s role does not support it in this context. For a native checkbox, use the checked state instead of aria-checked.',
    'aria-tab-name':
      'Give the tab visible text that names its panel, or point it to a visible label with aria-labelledby.',
    'aria-hidden-body': 'Remove aria-hidden="true" from the body element.',
    'summary-name': 'Give the summary element visible text that describes the content it reveals.',
    'aria-tooltip-name':
      'Give the tooltip text content, or an accessible name using aria-label or aria-labelledby.',
    'aria-meter-name':
      'Give the meter an accessible name that identifies what it measures, using aria-label or aria-labelledby.',
    'aria-progressbar-name':
      'Give the progress bar an accessible name that identifies the task it tracks, using aria-label or aria-labelledby.'
  };
  // Best-practice and experimental rules are listed for review, so their advice is conditional.
  const reviewFixes = {
    'meta-refresh-no-exceptions':
      'If targeting AAA, let users request the update instead of refreshing automatically.',
    'empty-heading':
      'If the element is a heading, give it text that describes its section. If it is not, remove the heading markup.',
    'aria-allowed-role':
      'If the role is needed, apply it to an element that allows it. Otherwise remove the role and rely on the element’s native semantics.',
    'scope-attr-valid':
      'If the cell needs a scope, put it on a th element with a value of row, col, rowgroup or colgroup. Otherwise remove the attribute.',
    'td-has-header':
      'If this is a data table, mark its header cells with th so each data cell has a header. If it is only for layout, give it role="presentation".'
  };
  // How a person confirms the result, grouped by what has to be observed. The
  // steps apply whether the finding failed or needs review.
  const verifyGroups = [
    [
      'In the browser’s accessibility tree, confirm the element has an accessible name that describes its purpose.',
      [
        'button-name',
        'input-button-name',
        'link-name',
        'aria-command-name',
        'area-alt',
        'aria-toggle-field-name',
        'aria-tab-name',
        'summary-name',
        'aria-tooltip-name',
        'aria-meter-name',
        'aria-progressbar-name',
        'frame-title'
      ]
    ],
    [fieldVerify, ['label', 'select-name', 'aria-input-field-name']],
    [
      'In the browser’s accessibility tree, confirm the image’s name conveys its purpose in context, or that a decorative image is ignored.',
      ['image-alt', 'input-image-alt', 'role-img-alt', 'svg-img-alt', 'object-alt']
    ],
    ['Confirm the browser tab shows a title that identifies the page.', ['document-title']],
    [
      'Confirm the lang attribute holds a valid language tag that matches the language of the text. A screen reader should pronounce the text in that language.',
      ['html-has-lang', 'html-lang-valid', 'valid-lang']
    ],
    [
      'From the top of the page, press Tab and confirm a skip link, landmark or heading lets you reach the main content without passing every repeated link.',
      ['bypass']
    ],
    [
      'Confirm the autocomplete token describes the information the field asks for, and that the browser offers matching saved details.',
      ['autocomplete-valid']
    ],
    [
      'View the page in grayscale and confirm each link in the text can be told apart from the surrounding words, including on hover and focus.',
      ['link-in-text-block']
    ],
    [
      'Press Tab until the region has focus, then confirm the arrow keys scroll all of its content.',
      ['scrollable-region-focusable']
    ],
    [
      'With device emulation or a phone, confirm the page can be pinch-zoomed to at least 200%.',
      ['meta-viewport']
    ],
    [
      'Stay on the page for a few minutes and confirm it does not refresh or redirect without your action.',
      ['meta-refresh']
    ],
    [
      'Check that the first valid refresh directive is gone and the page only updates on request.',
      ['meta-refresh-no-exceptions']
    ],
    [
      'Confirm no content blinks or moves on its own, or that a control pauses, stops or hides it.',
      ['blink', 'marquee']
    ],
    [
      'With a screen reader’s list of headings, confirm every heading has text that describes its section.',
      ['empty-heading']
    ],
    [
      'In the browser’s accessibility tree, confirm the element’s role, states and properties match how it looks and behaves.',
      [
        'aria-allowed-role',
        'aria-required-parent',
        'aria-required-children',
        'aria-allowed-attr',
        'aria-required-attr',
        'aria-valid-attr-value',
        'aria-roles',
        'aria-valid-attr',
        'aria-prohibited-attr',
        'aria-conditional-attr'
      ]
    ],
    [
      'With a screen reader, confirm the list is announced as a list with the right number of items.',
      ['list', 'listitem', 'definition-list', 'dlitem']
    ],
    [
      'With a screen reader, move through the data cells and confirm each one is announced with its row and column headers.',
      ['td-headers-attr', 'td-has-header', 'th-has-data-cells', 'scope-attr-valid']
    ],
    [
      'Press Tab through the region and confirm focus never lands on a control that the accessibility tree hides.',
      ['aria-hidden-focus']
    ],
    [
      'Press Tab through the control and confirm each action has its own focus stop and accessible name.',
      ['nested-interactive']
    ],
    [
      'In the browser’s accessibility tree, confirm the page content is exposed.',
      ['aria-hidden-body']
    ]
  ];
  const semanticVerify = Object.fromEntries(
    verifyGroups.flatMap(([verify, rules]) => rules.map(rule => [rule, verify]))
  );
  function axeGuidance(rule, status, field) {
    if (rule === 'target-size')
      return {
        fix: 'If no target-size exception applies, increase the target to at least 24 by 24 CSS pixels or provide sufficient spacing.',
        verify:
          'Check the target’s size, surrounding spacing and any equivalent control before deciding whether it needs a change.'
      };
    if (rule === 'label-content-name-mismatch') return labelNameGuidance(status);
    if (field?.fix) return { fix: field.fix, verify: fieldVerify };
    let fix = (status === 'fail' ? semanticFixes : reviewFixes)[rule];
    if (status === 'review' && !fix && rule.startsWith('aria-') && semanticFixes[rule]) {
      const direct = semanticFixes[rule];
      fix = /^If\b/.test(direct)
        ? direct
        : 'If inspection confirms this issue, ' + direct[0].toLowerCase() + direct.slice(1);
    }
    const verify = semanticVerify[rule];
    return { ...(fix ? { fix } : {}), ...(verify ? { verify } : {}) };
  }
  // Outside tree widgets, list structure is still checked by the tree check.
  const listRules = ['list', 'listitem', 'definition-list', 'dlitem'];
  // Name the success criteria an axe rule tests, preferring those the check lists.
  // Tags such as wcag1410 give the criterion and wcag21aa its level.
  function tagCriterion(tags, fallback) {
    const numbers = tags
      .filter(tag => /^wcag\d{3,4}$/.test(tag))
      .map(tag => tag[4] + '.' + tag[5] + '.' + tag.slice(6));
    if (!numbers.length) return fallback;
    const listed = fallback.split(/,\s*/).filter(item => numbers.includes(item.split(' ')[0]));
    if (listed.length) return listed.join(', ');
    if (tags.includes('wcag2aaa')) return numbers.map(number => number + ' AAA').join(', ');
    const level = tags.some(tag => /^wcag2\d?aa$/.test(tag))
      ? ' AA'
      : tags.some(tag => /^wcag2\d?a$/.test(tag))
        ? ' A'
        : '';
    return numbers.map(number => number + level).join(', ');
  }
  async function semantic(ids) {
    const checks = registry.filter(c => ids.includes(c.id) && c.rules);
    if (!checks.length) return;
    if (scanRoot && !surfaces.visible(scanRoot)) return;
    const previous = new Map();
    for (const check of session().checks.filter(c => ids.includes(c.id))) {
      previous.set(check.id, stateSamples.get(check));
    }
    // Keep element identity only in this document. The report stores plain evidence.
    function observe(id, element, role, label, value) {
      const entry = pending.find(c => c.id === id);
      if (!stateSamples.has(entry)) stateSamples.set(entry, new WeakMap());
      stateSamples.get(entry).set(element, { role, value });
      const before = previous.get(id)?.get(element);
      const evidence =
        before && before.role === role
          ? 'Before: ' + before.value + '. Now: ' + value + '.'
          : 'Observed: ' +
            value +
            '.' +
            (previous.get(id)
              ? ' No matching control from the previous scan in this page state.'
              : '');
      (entry.notes ??= []).push(label + ' — ' + evidence);
    }
    const emit = (id, element, status, rule, title, evidence, label, fix, verify) => {
      const entry = pending.find(c => c.id === id);
      entry.findings.push({
        ...where(
          element,
          label,
          language.quote(label, element),
          id === 'label-name' || id === 'focus'
        ),
        status,
        rule,
        title,
        evidence,
        ...(fix ? { fix } : {}),
        ...(verify ? { verify } : {}),
        ...(id === 'label-name' ? labelNameGuidance(status) : {}),
        criterion:
          rule === 'region-unnamed'
            ? 'Best practice'
            : ['layout-table-control', 'inspect-table-headers', 'aria-header-no-cells'].includes(
                  rule
                )
              ? '1.3.1 A'
              : rule === 'invalid-header-sort' || rule === 'verify-header-sort'
                ? '4.1.2 A'
                : rule === 'focus-not-obscured' || rule === 'focus-partially-obscured'
                  ? '2.4.11 AA'
                  : rule === 'focus-indicator-lost'
                    ? '2.1.1 A, 2.4.7 AA'
                    : rule === 'focus-indicator' ||
                        rule === 'focus-indicator-missing' ||
                        rule === 'focus-indicator-unverified'
                      ? '2.4.7 AA'
                      : entry.criterion
      });
    };
    const { treeScope, labelPairs, fieldPairs } = globalThis.wcagStructure.inspect(
      ids,
      emit,
      note,
      observe,
      scanRoot
    );
    const rules = [...new Set(checks.flatMap(c => c.rules))].filter(
      rule => !scanRoot || !pageRules.includes(rule)
    );
    const results = rules.length
      ? await axe.run(scanRoot || document, {
          runOnly: { type: 'rule', values: rules },
          iframes: false,
          elementRef: true,
          preload: false
        })
      : { violations: [], incomplete: [], passes: [] };
    // Only the first valid refresh directive takes effect. A malformed
    // directive must not hide a later timer. Match the delay syntax used by axe.
    const refresh =
      !scanRoot &&
      ids.includes('timing') &&
      Array.from(document.querySelectorAll('meta[http-equiv="refresh" i][content]')).find(meta =>
        /^\s*\d+(?:\.\d*)?(?:[;,\s]|$)/.test(meta.content)
      );
    const invalidChildren = new Map();
    for (const [kind, status] of [
      ['violations', 'fail'],
      ['incomplete', 'review'],
      ['passes', 'pass']
    ]) {
      for (const rule of results[kind]) {
        for (const node of rule.nodes) {
          const element = node.element;
          if (scanRoot && !surfaces.contains(scanRoot, element)) continue;
          // Chrome can wrap an XML document in a generated HTML tree.
          // That viewer's language is not an attribute of the source document.
          if (
            ['html-has-lang', 'html-lang-valid'].includes(rule.id) &&
            !['text/html', 'application/xhtml+xml'].includes(document.contentType)
          )
            continue;
          const longDelay = rule.id === 'meta-refresh-no-exceptions';
          if ((longDelay || rule.id === 'meta-refresh') && element !== refresh) continue;
          // The supplemental rule covers only delays beyond 20 hours.
          // Its passes would duplicate the Level A check.
          if (longDelay && status === 'pass') continue;
          const owners = checks.filter(check => {
            if (!check.rules.includes(rule.id)) return false;
            if (check.id === 'tree' && !listRules.includes(rule.id)) return treeScope.has(element);
            if (
              check.id === 'widget' &&
              treeScope.has(element) &&
              checks.some(c => c.id === 'tree' && c.rules.includes(rule.id))
            )
              return false;
            // An image button is one control. When both checks run, report it with buttons.
            if (
              rule.id === 'input-image-alt' &&
              check.id === 'image' &&
              checks.some(c => c.id === 'button')
            )
              return false;
            // The outline already records the level and name of every nonempty heading.
            if (check.id === 'heading' && status === 'pass' && rule.id === 'empty-heading')
              return false;
            // axe uses one rule for several ARIA roles. Attribute the finding to
            // the selected type so that a buttons-only scan never reports links.
            // A menu item is a command, so its name is reported with buttons.
            if (rule.id !== 'aria-command-name') return true;
            const role = element?.getAttribute('role')?.trim().split(/\s+/)[0];
            return (
              (['button', 'menuitem'].includes(role) && check.id === 'button') ||
              (role === 'link' && check.id === 'link')
            );
          });
          for (const check of owners) {
            const entry = pending.find(c => c.id === check.id);
            const pageLevel = pageRules.includes(rule.id);
            const field = check.id === 'field' && fieldPairs.get(element);
            const namedField = field || (check.id === 'label-name' && fieldPairs.get(element));
            const visibleLabel = !pageLevel && !namedField && authoredText(element, true).trim();
            const fallback = namedField
              ? namedField.name || element.id || element.localName
              : pageLevel
                ? 'Page document'
                : visibleLabel.slice(0, 90) || node.target.flat().join(' → ');
            const detail = [...node.any, ...node.all, ...node.none]
              .map(test => test.message?.trim())
              .filter(Boolean)
              .map(message => (/[.!?…]$/.test(message) ? message : message + '.'))
              .join(' ');
            const related =
              ['aria-hidden-focus', 'nested-interactive'].includes(rule.id) && status !== 'pass'
                ? [
                    ...new Set(
                      [...node.any, ...node.all, ...node.none].flatMap(test =>
                        (test.relatedNodes || []).map(child => {
                          const el = child.element;
                          const name =
                            el?.getAttribute('aria-label') ||
                            authoredText(el, true).trim().slice(0, 80);
                          return [name, child.target?.flat(Infinity).join(' → ')]
                            .filter(Boolean)
                            .join(' ');
                        })
                      )
                    )
                  ].filter(Boolean)
                : [];
            const bestPractice = rule.tags.includes('best-practice');
            const experimental = rule.tags.includes('experimental');
            const criterion = bestPractice
              ? 'Best practice'
              : rule.id === 'input-image-alt'
                ? '1.1.1 A, 4.1.2 A'
                : rule.tags.includes('wcag412') && ['tree', 'widget'].includes(check.id)
                  ? '4.1.2 A'
                  : ['tree', 'widget', 'table'].includes(check.id) && rule.tags.includes('wcag131')
                    ? '1.3.1 A'
                    : tagCriterion(rule.tags, check.criterion);
            const pair = check.id === 'label-name' ? labelPairs.get(element) : null;
            const targetReview = rule.id === 'target-size';
            const fallbackParts = visibleLabel
              ? language.quote(fallback, element, 'visible')
              : [fallback];
            if (field && status === 'pass') {
              entry.findings.push({
                ...where(element, fallback, language.quote(fallback, element), true),
                status: field.review ? 'review' : 'pass',
                rule: field.review ? 'field-caption-association' : rule.id,
                criterion: field.review ? '1.3.1 A' : criterion,
                title: field.review ? 'Check the visible caption for this field' : check.label,
                evidence: field.evidence,
                ...(field.review
                  ? {
                      fix: field.fix,
                      verify: fieldVerify
                    }
                  : {})
              });
              continue;
            }
            if (status === 'pass') {
              entry.findings.push({
                status,
                element,
                label: fallback,
                labelParts: fallbackParts,
                rule: rule.id,
                title: check.label,
                criterion,
                ...(pair ? { evidence: pair.evidence } : {})
              });
              continue;
            }
            const verdict =
              longDelay || targetReview || bestPractice || experimental ? 'review' : status;
            let ruleEvidence = detail || node.failureSummary || rule.description;
            if (
              rule.id.startsWith('aria-') &&
              element &&
              globalThis.wcagUi.dom.hasEditableValue(element)
            ) {
              const valueAttrs = ['aria-valuetext', 'aria-valuenow'].filter(
                attr => element.hasAttribute(attr) && ruleEvidence.includes(attr)
              );
              if (valueAttrs.length)
                ruleEvidence =
                  'Check ' +
                  valueAttrs.join(' and ') +
                  ' on this editable control. ' +
                  rule.help +
                  '.';
            }
            if (rule.id === 'aria-required-children' && verdict === 'fail') {
              invalidChildren.set(
                element,
                [...node.any, ...node.all, ...node.none].flatMap(test =>
                  (test.relatedNodes || []).map(child => child.element)
                )
              );
            }
            entry.findings.push({
              ...where(element, fallback, fallbackParts, Boolean(namedField)),
              status: verdict,
              rule: rule.id,
              criterion,
              title: longDelay ? 'Delayed refresh over 20 hours (AAA only)' : rule.help,
              evidence: [
                longDelay &&
                  'The 20-hour exception applies at Level A. Check interruptions and changes of context if targeting AAA.',
                field?.evidence,
                pair?.evidence,
                ruleEvidence,
                related.length && 'Affected controls: ' + related.join(', '),
                experimental && status === 'fail' && experimentalNote
              ]
                .filter(Boolean)
                .join(' '),
              ...axeGuidance(rule.id, verdict, field)
            });
          }
        }
      }
    }
    // axe matches a label anywhere in the name, even inside a word. Review
    // name-from-content controls whose label is not there as whole words.
    const labelEntry = pending.find(c => c.id === 'label-name');
    for (const [element, pair] of labelEntry ? labelPairs : []) {
      if (pair.external || globalThis.wcagControls.wordsIn(pair.label, pair.name)) continue;
      const mine = labelEntry.findings.filter(f => f.element === element);
      if (mine.some(f => f.status !== 'pass')) continue;
      labelEntry.findings = labelEntry.findings.filter(f => !mine.includes(f));
      emit(
        'label-name',
        element,
        'review',
        'label-name-words',
        'Check the visible label against the accessible name',
        pair.evidence + ' The visible label is not in the name as whole words.',
        pair.label
      );
    }
    if (surface)
      surfaces.inspect(
        scanRoot,
        surface,
        initial,
        pending.find(c => c.id === 'widget'),
        where
      );
    globalThis.wcagUi.captureAriaContext(pending, invalidChildren);
    // Moving focus runs page handlers, so focus indicators are checked last.
    if (surface && surface.kind !== 'Dialog')
      incomplete(
        ['focus'],
        'Check focus indicators manually. Moving focus could dismiss this control.',
        scanRoot
      );
    else await globalThis.wcagFocus?.inspect(ids, emit, incomplete, scanRoot);
    // A frame's title is read from this document; only its contents are out of scope.
    const inFrames = checks.filter(c => c.id !== 'frame').map(c => c.id);
    for (const frame of inFrames.length
      ? (scanRoot || document).querySelectorAll('iframe,frame')
      : []) {
      incomplete(
        inFrames,
        'Embedded document was outside this scan. Open it separately to run these checks.',
        frame
      );
    }
  }
  function show(name) {
    const state = session(name);
    const view = {
      ...state,
      ...pageTitle(),
      title: document.title || 'Untitled page',
      notTested: registry
        .filter(c => !c.optional && !state.checks.some(r => r.id === c.id))
        .map(c => c.label)
    };
    const rerun = async (ids, requestedLevel) => {
      const response = await chrome.runtime.sendMessage({
        type: 'wcag:rerun',
        surface: state.surface || null,
        ids,
        name,
        url: state.url,
        level: requestedLevel || state.level || 'AA'
      });
      if (!response?.ok) throw new Error(response?.error || 'Reopen the extension to try again.');
    };
    globalThis.pageContrast?.cleanup?.();
    globalThis.wcagPanel.open(view, state.selection.length ? rerun : null, async () => {
      const result = await chrome.runtime.sendMessage({
        type: 'wcag:saveReview',
        url: state.url,
        name
      });
      if (!result?.ok) throw new Error(result?.error || 'Review could not be saved.');
    });
  }
  function finish(ids, name, { display = true } = {}) {
    const state = session(name);
    if (scanRoot && !surfaces.visible(scanRoot))
      incomplete(ids, 'The scanned control closed during the scan. Reopen it and check again.');
    if (surface) Object.assign(state, { surface, baseState });
    for (const check of pending) {
      check.viewport = [innerWidth, innerHeight];
      check.mode = ids.includes('theme') ? 'theme' : 'standard';
      globalThis.wcagUi.report.recordRun(check);
    }
    state.comparison = globalThis.wcagUi.report.compare(state.checks, pending);
    state.checks = registry
      .map(c => pending.find(r => r.id === c.id) || state.checks.find(r => r.id === c.id))
      .filter(Boolean);
    state.selection = [...ids];
    state.level = pending[0]?.level || 'AA';
    pending = scanRoot = null;
    if (display && page().active === name) show(name);
  }
  function changeState(name) {
    globalThis.wcagPanel.close();
    page().active = name;
    return info();
  }
  function saveManual(name, draft, entries) {
    const state = session(name);
    state.draft = draft;
    state.manual = entries.map(result => ({ ...result, pageState: name }));
  }
  // A saved finding keeps its selector plus the element's tag and opening text.
  // After a reload the panel draws a box only where both still match, so a
  // selector that now points at a different element shows no box.
  function fingerprint(element) {
    if (
      element.matches('input,textarea,select,[role=textbox],[role=searchbox]') ||
      element.isContentEditable
    )
      return { tag: element.localName, field: globalThis.wcagUi.dom.fieldIdentity(element) };
    return {
      tag: element.localName,
      text: authoredText(element).replace(/\s+/g, ' ').trim().slice(0, 80)
    };
  }
  function storable(finding) {
    const { element, markerElement, ...rest } = finding;
    if (!element) return rest;
    if (!element.isConnected || !rest.selector) return { ...rest, selector: '' };
    return { ...rest, expect: fingerprint(element) };
  }
  // Plain data for chrome.storage.session. Page elements stay in the page.
  function snapshot() {
    const route = page();
    const isNode = value =>
      value && typeof value === 'object' && typeof value.nodeType === 'number';
    const plain = value =>
      JSON.parse(JSON.stringify(value, (key, item) => (isNode(item) ? undefined : item)));
    return {
      url: location.href,
      active: route.active,
      states: [...route.states.values()].map(state => {
        const { saveNote, ...kept } = state;
        return plain({
          ...kept,
          checks: state.checks.map(check => ({
            ...check,
            findings: check.findings.map(storable)
          }))
        });
      })
    };
  }
  // Results saved before unnamed regions became a best-practice review.
  const unnamedRegion = {
    rule: 'region-unnamed',
    title: 'Region has no accessible name',
    evidence: registry.find(check => check.id === 'region').unnamed
  };
  // Restore saved results into a freshly loaded document. Results already
  // recorded in this document win, so a restore never replaces newer work.
  function restore(saved) {
    const route = page();
    if (!saved || saved.url !== location.href || !Array.isArray(saved.states)) return false;
    const recorded = [...route.states.values()].some(
      state => state.checks.length || state.manual.length || state.draft
    );
    if (recorded) return false;
    route.states.clear();
    for (const state of saved.states)
      route.states.set(state.pageState, {
        ...state,
        checks: (state.checks || []).map(check => ({
          ...check,
          restored: saved.savedAt,
          findings: (check.findings || []).map(f =>
            f.rule === 'aria-allowed-role'
              ? {
                  ...f,
                  criterion: 'Best practice',
                  status: f.status === 'fail' ? 'review' : f.status
                }
              : f.rule === 'region-name' && f.status === 'fail'
                ? { ...f, ...unnamedRegion, criterion: 'Best practice', status: 'review' }
                : experimentalRules.includes(f.rule) && f.status === 'fail'
                  ? {
                      ...f,
                      status: 'review',
                      evidence: [f.evidence, experimentalNote].filter(Boolean).join(' ')
                    }
                  : f
          )
        }))
      });
    if (route.states.has(saved.active)) route.active = saved.active;
    return route.states.size > 0;
  }
  // Forget every named state for this URL, as if the page had never been checked.
  function clear() {
    surfaces?.cancel();
    globalThis.wcagGuided?.restore();
    globalThis.wcagPanel.reset();
    globalThis.pageContrast?.cleanup?.();
    pages.delete(location.href);
    return info();
  }
  function unsaved(name, message) {
    session(name).saveNote = message;
    // A save follows the scan that just opened the panel; redraw it with the note.
    if (page().active === name) show(name);
  }
  globalThis.wcagAudit = {
    begin,
    get scanRoot() {
      return scanRoot;
    },
    resolvedName(name) {
      return requestedState === name ? page().active : name;
    },
    schedule: surfaces?.schedule,
    contrast,
    theme,
    semantic,
    incomplete,
    note,
    finish,
    info,
    show,
    changeState,
    manualTool(action) {
      globalThis.wcagPanel.close(false);
      return globalThis.wcagGuided.tool(action, selectorFor);
    },
    saveManual,
    // Exposed so tests can confirm every audited axe rule has a remedy.
    axeGuidance,
    snapshot,
    restore,
    unsaved,
    clear,
    hide() {
      globalThis.wcagPanel.close();
      globalThis.pageContrast?.cleanup?.();
    }
  };
})();
void 0;
