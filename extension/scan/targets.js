globalThis.pageContrast ??= {};
globalThis.pageContrast.targets = function (mode, review, scope) {
  const selector =
    'a[href],button,input:not([type=hidden]),select,textarea,summary,iframe,[role],[tabindex],[onclick],[contenteditable=true],th[aria-sort],audio[controls],video[controls]';
  const roles = new Set(
    'button link checkbox radio switch textbox searchbox combobox slider spinbutton tab menuitem menuitemcheckbox menuitemradio option treeitem scrollbar'.split(
      ' '
    )
  );
  const contentKinds = new Map();
  const plainTextParents = [];
  const possibleFieldIcons = [];
  const labelTargets = new Map();
  const graphicSelector =
    'img,svg,canvas,[role="img"],[role="graphics-symbol"],[role="graphics-document"]';
  const textSelector =
    'h1,h2,h3,h4,h5,h6,[role="heading"],p,[role="paragraph"],label,legend,figcaption';
  const contentSelector = textSelector + ',' + graphicSelector;
  // Never use editable text as the caption of a contrast finding.
  const authored = globalThis.wcagUi?.dom?.authoredText;
  const captionText = (el, visible = true) =>
    authored ? authored(el, visible) : (visible ? el?.innerText : el?.textContent) || '';
  function graphicName(n) {
    const references = (n.getAttribute('aria-labelledby') || '').trim().split(/\s+/);
    return (
      references
        .map(id => id && captionText(n.getRootNode().getElementById(id), false).trim())
        .filter(Boolean)
        .join(' ') ||
      n.getAttribute('aria-label')?.trim() ||
      n.getAttribute('alt')?.trim() ||
      n.querySelector(':scope > title')?.textContent.trim() ||
      n.getAttribute('title')?.trim()
    );
  }
  function contentKind(n) {
    if (n.matches(graphicSelector)) {
      if (
        n.closest('[aria-hidden="true"],[role="none"],[role="presentation"]') ||
        (n.matches('img[alt=""]') && !graphicName(n) && n.role !== 'img')
      )
        return;
      return 'Graphic';
    }
    if (n.matches('p,[role="paragraph"]')) return 'Paragraph';
    if (n.matches('label,legend')) return 'Label';
    if (n.matches('figcaption')) return 'Caption';
    return 'Heading';
  }
  const controls = [];
  const frames = [];
  function discover(root) {
    const children = root.querySelectorAll('*');
    for (const n of root === scope ? [root, ...children] : children) {
      if (
        n.matches('iframe') &&
        n.contentDocument &&
        n.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      ) {
        frames.push(n.contentWindow);
        discover(n.contentDocument);
        continue;
      }
      if (
        n.matches(selector) &&
        (n.matches(selector.replace('[role],', '')) ||
          roles.has(n.role || n.getAttribute('role'))) &&
        n.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        n.getClientRects().length
      )
        controls.push(n);
      if (
        mode === 'scan' &&
        n.matches(contentSelector) &&
        n.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        n.getClientRects().length
      ) {
        const kind = contentKind(n);
        if (kind) contentKinds.set(n, kind);
      }
      if (
        mode === 'scan' &&
        n.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
        !n.closest('script,style,title,noscript,select,textarea,svg,canvas') &&
        [...n.childNodes, ...(n.shadowRoot?.childNodes || [])].some(
          t => t.nodeType === 3 && t.textContent.trim()
        )
      )
        plainTextParents.push(n);
      if (
        mode === 'scan' &&
        (n.matches('svg') ||
          (n.matches('i,span,div') &&
            !n.childElementCount &&
            !n.textContent.trim() &&
            getComputedStyle(n).backgroundImage.includes('url(')))
      )
        possibleFieldIcons.push(n);
      if (n.shadowRoot) discover(n.shadowRoot);
    }
  }
  discover(scope || document);
  const controlSet = new WeakSet(controls);
  const ownerCache = new WeakMap();
  function controlOwner(node) {
    if (!node) return null;
    if (controlSet.has(node)) return node;
    if (!ownerCache.has(node)) ownerCache.set(node, controlOwner(node.parentElement));
    return ownerCache.get(node);
  }
  // Accessibility-tree visibility does not describe a painted field or metric
  // icon. Look for a compact glyph in the same local layout as its value.
  const contextualIcons = new Map();
  if (mode === 'scan') {
    function near(a, b) {
      return (
        b.width > 0 &&
        b.height > 0 &&
        a.top < b.bottom &&
        a.bottom > b.top &&
        b.left - a.right <= Math.max(16, a.width) &&
        a.left - b.right <= Math.max(16, a.width)
      );
    }
    function inspectContext(n) {
      if (
        controlOwner(n) ||
        n.parentElement?.closest(graphicSelector) ||
        n.parentElement?.closest('[aria-hidden="true"],[role="presentation"],[role="none"]')
      )
        return;
      const r = n.getBoundingClientRect();
      if (
        r.width < 4 ||
        r.height < 4 ||
        r.width > 64 ||
        r.height > 64 ||
        !n.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      )
        return;
      let branch = n;
      for (
        let depth = 0;
        depth < 2 && branch.parentElement;
        depth++, branch = branch.parentElement
      ) {
        for (const sibling of [branch.previousElementSibling, branch.nextElementSibling]) {
          if (!sibling || !near(r, sibling.getBoundingClientRect())) continue;
          const fields =
            'input:not([type=hidden]),textarea,select,[role=combobox],[role=searchbox],[role=textbox]';
          const field = sibling.matches(fields) ? sibling : sibling.querySelector(fields);
          const value = captionText(sibling, false).trim();
          let description;
          if (
            field &&
            field.checkVisibility({ checkVisibilityCSS: true }) &&
            near(r, field.getBoundingClientRect())
          )
            description =
              'Icon beside ' +
              (field.getAttribute('aria-label') ||
                captionText(field.labels?.[0]) ||
                field.placeholder ||
                field.localName);
          else if (
            !sibling.childElementCount &&
            /^[+−-]?\p{Nd}[\p{Nd}.,\s]*(?:%)?$/u.test(value) &&
            sibling.checkVisibility({
              checkOpacity: true,
              checkVisibilityCSS: true
            })
          )
            description = 'Icon beside ' + value;
          if (description) {
            contextualIcons.set(n, { description, field });
            contentKinds.set(n, 'Graphic');
            return;
          }
        }
        // Pass through a compact wrapper, never search an unrelated row.
        const box = branch.parentElement.getBoundingClientRect();
        if (box.width > r.width + 32 || box.height > r.height + 32) break;
      }
    }
    for (const icon of possibleFieldIcons) {
      if (!contentKinds.has(icon) || !graphicName(icon)) inspectContext(icon);
    }
  }
  function contentOwner(e) {
    for (let node = e; node; node = node.parentElement) if (contentKinds.has(node)) return node;
    return null;
  }
  const language = globalThis.wcagLanguage;
  function quotation(text, element, nested = false) {
    return language ? language.quote(text, element, nested) : text ? [text] : [];
  }
  function describe(n, i) {
    const visibleName =
      n.isContentEditable || n.matches('input,textarea,select') ? '' : captionText(n);
    const img = n.querySelector('img');
    let assetName = '';
    if (img) {
      try {
        const url = new URL(img.currentSrc || img.src);
        if (['http:', 'https:', 'file:'].includes(url.protocol)) {
          const file = url.searchParams.get('name') || url.pathname.split('/').pop();
          assetName = decodeURIComponent(file)
            .replace(/\.(?:svg|png|gif|webp|jpe?g)(?:\.\w+)?$/i, '')
            .replace(/[_-]+/g, ' ');
        }
      } catch {
        /* No usable asset name. */
      }
    }
    const label = n.labels?.[0];
    const candidates = [
      [n.getAttribute('aria-label'), n],
      [captionText(label), label, 'visible'],
      [n.title, n],
      [visibleName, n, 'visible'],
      [img?.alt, img],
      [n.matches('input[type=button],input[type=submit],input[type=reset]') ? n.value : '', n],
      [assetName],
      [n.getAttribute('role')],
      [n.localName]
    ];
    const [value, source, nested] = candidates.find(([text]) => text?.trim());
    const name = value.trim().replace(/\s+/g, ' ').slice(0, 85);
    const nameParts = source ? quotation(name, source, nested) : [name];
    return { n, title: i + 1 + '. ' + name, nameParts };
  }
  const supportsCustomState = CSS.supports('selector(:state(disabled))');
  // Evaluate applicability for each occurrence, before consulting paint caches.
  // Native :disabled already implements fieldset/first-legend semantics.
  function inactiveFinding(n) {
    const exempt = why => [
      {
        status: 'Exempt',
        line: 'Disabled control · ' + why + ' Recheck when enabled.'
      }
    ];
    if (n.matches(':disabled')) return exempt('Native disabled state.');
    let ariaSeen = false,
      modal = false,
      hint = '';
    for (let e = n; e; e = e.assignedSlot || e.parentElement || e.getRootNode().host) {
      if (!modal && e.hasAttribute('inert')) return exempt('Inside an inert subtree.');
      if (e.matches(':modal')) modal = true;
      const aria = e.getAttribute('aria-disabled')?.trim().toLowerCase();
      if (!ariaSeen && (aria === 'true' || aria === 'false')) {
        if (aria === 'true')
          return exempt(
            e === n ? 'aria-disabled is true.' : 'The containing component declares aria-disabled.'
          );
        ariaSeen = true;
      }
      // Framework flags are evidence of intent, not proof that keyboard and
      // pointer activation are blocked. Limit wrapper hints to one control.
      if (!hint && !ariaSeen) {
        const flag =
          (!e.matches('fieldset') && e.hasAttribute('disabled')) ||
          e.matches('[data-disabled=""],[data-disabled="true" i],[data-state="disabled" i]') ||
          (supportsCustomState && e.matches(':state(disabled)')) ||
          [...e.classList].some(c => {
            const tokens = c
              .replace(/([a-z])([A-Z])/g, '$1-$2')
              .toLowerCase()
              .split(/[-_]+/);
            return (
              tokens.includes('disabled') && !tokens.some(t => ['not', 'un', 'enabled'].includes(t))
            );
          });
        if (
          flag &&
          (e === n ||
            (!controlSet.has(e) &&
              [...e.querySelectorAll(selector)].filter(c => controlSet.has(c)).length === 1))
        )
          hint = 'A custom disabled marker is present';
      }
    }
    if (
      !hint &&
      !ariaSeen &&
      (getComputedStyle(n).cursor === 'not-allowed' ||
        (getComputedStyle(n).pointerEvents === 'none' && n.tabIndex < 0))
    )
      hint = 'Pointer interaction appears restricted';
    if (hint)
      return [
        review(
          'Activity state',
          'contrast applies when active',
          hint +
            '. Confirm whether the control can be activated with the keyboard or pointer. If inactive, it is exempt; recheck when enabled.'
        )
      ];
  }

  function collectItems({ contentChecks, textRuns }) {
    if (mode === 'scan') {
      for (const control of controls) {
        for (const id of (control.getAttribute('aria-labelledby') || '')
          .split(/\s+/)
          .filter(Boolean)) {
          const label = control.getRootNode().getElementById(id);
          if (
            !label ||
            (scope && !globalThis.wcagUi.surfaces.contains(scope, label)) ||
            !label.checkVisibility({
              checkOpacity: true,
              checkVisibilityCSS: true
            }) ||
            !label.getClientRects().length
          )
            continue;
          if (!contentKinds.has(label)) contentKinds.set(label, 'Label');
          if (!labelTargets.has(label)) labelTargets.set(label, new Set());
          labelTargets.get(label).add(control);
        }
      }
    }
    const items = controls.map(describe);
    for (const [n, kind] of contentKinds) {
      if (controlOwner(n) || n.parentElement?.closest(graphicSelector)) continue;
      const checks = kind === 'Graphic' ? null : contentChecks(n, kind);
      if (checks && !checks.length) continue;
      const name =
        kind === 'Graphic' ? graphicName(n) || contextualIcons.get(n)?.description : captionText(n);
      const caption = (name || '').trim().replace(/\s+/g, ' ').slice(0, 85);
      let quoted = quotation(caption, n, kind === 'Graphic' ? false : 'visible');
      if (kind === 'Graphic' && caption && language) {
        const referenced = (n.getAttribute('aria-labelledby') || '')
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .map(id => n.getRootNode().getElementById(id))
          .filter(el => captionText(el, false).trim());
        const nearby = contextualIcons.get(n);
        if (referenced.length) {
          quoted = language.limit(
            referenced.flatMap((el, i) => [
              ...(i ? [' '] : []),
              ...quotation(captionText(el, false).trim().replace(/\s+/g, ' '), el, true)
            ]),
            85
          );
        } else if (nearby && !graphicName(n)) {
          const label = nearby.field?.labels?.[0];
          const source = nearby.field?.getAttribute('aria-label')
            ? nearby.field
            : label || nearby.field || n;
          quoted = [
            'Icon beside ',
            ...quotation(
              caption.slice('Icon beside '.length),
              source,
              source === label ? 'visible' : false
            )
          ];
        } else if (
          !n.hasAttribute('aria-label') &&
          !n.getAttribute('alt') &&
          n.querySelector(':scope > title')
        ) {
          quoted = quotation(caption, n.querySelector(':scope > title'), true);
        }
      }
      const nameParts = [kind, ...(caption ? [' · ', ...quoted] : [])];
      items.push({
        n,
        kind,
        checks,
        title: items.length + 1 + '. ' + kind + (caption ? ' · ' + caption : ''),
        nameParts
      });
    }
    // Text outside a semantic block still conveys information. Attribute only
    // immediate text nodes here; controls and existing content owners keep theirs.
    for (const n of plainTextParents) {
      if (
        controlOwner(n) ||
        contentOwner(n) ||
        !n.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      )
        continue;
      const nodes = [...n.childNodes, ...(n.shadowRoot?.childNodes || [])].filter(
        t => t.nodeType === 3 && t.textContent.trim()
      );
      const kind =
        {
          caption: 'Caption',
          th: 'Table header',
          td: 'Table cell',
          dt: 'Term',
          dd: 'Description'
        }[n.localName] || 'Text';
      const checks = textRuns(n, kind, () => true, nodes);
      if (!checks.length) continue;
      const caption = (authored && !authored(n, true) ? [] : nodes)
        .map(t => t.textContent.trim())
        .join(' ')
        .replace(/\s+/g, ' ')
        .slice(0, 85);
      items.push({
        n,
        kind,
        checks,
        textNodes: nodes,
        title: items.length + 1 + '. ' + kind + ' · ' + caption,
        nameParts: [kind + ' · ', ...quotation(caption, n)]
      });
    }
    return items;
  }

  function backdropOwners() {
    const owners = new Set();
    for (const node of [...plainTextParents, ...controls]) {
      for (
        let el = node;
        el && !owners.has(el) && el.ownerDocument === document;
        el = el.parentElement
      )
        owners.add(el);
    }
    return owners;
  }
  return {
    backdropOwners,
    controls,
    frames,
    controlSet,
    controlOwner,
    contextualIcons,
    graphicName,
    labelTargets,
    contentOwner,
    inactiveFinding,
    collectItems
  };
};
