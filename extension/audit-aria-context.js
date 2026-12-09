// Capture component identity and role relationships while the audited DOM is available.
(() => {
  const containers = new Set([
    'tree',
    'treegrid',
    'grid',
    'table',
    'tablist',
    'listbox',
    'menu',
    'menubar',
    'radiogroup',
    'toolbar',
    'combobox',
    'feed',
    'list',
    'dialog',
    'alertdialog'
  ]);
  const relatedRules = new Set([
    'list',
    'listitem',
    'definition-list',
    'dlitem',
    'tree-group-owner',
    'nested-interactive',
    'role-img-alt',
    'region-unnamed',
    'region-name-repeated',
    'invalid-header-sort',
    'verify-header-sort'
  ]);
  const compact = text => (text || '').replace(/\s+/g, ' ').trim();
  function descriptor(el, role) {
    const { authoredLabelParts, authoredText, locatorPaths } = globalThis.wcagUi.dom;
    const paths = locatorPaths(el);
    const locator = [
      ...(paths.framePath || []),
      ...(paths.shadowPath || [paths.frameSelector || paths.selector])
    ]
      .filter(Boolean)
      .join(' → ');
    if (!locator) return null;
    let nameParts = authoredLabelParts(el);
    const aria = globalThis.axe.commons.aria;
    if (
      !nameParts.length &&
      !containers.has(role) &&
      aria.getRoleType(role) === 'widget' &&
      aria.namedFromContents(el, { strict: true })
    ) {
      nameParts = globalThis.wcagLanguage.quote(
        compact(authoredText(el, true)).slice(0, 100),
        el,
        'visible'
      );
    }
    return { role: role || el.localName, paths, locator, nameParts };
  }

  function capture(checks, invalidChildren) {
    const findings = checks.flatMap(check =>
      check.findings.filter(
        f =>
          (f.status === 'fail' || f.status === 'review') &&
          f.element &&
          (f.rule?.startsWith('aria-') || relatedRules.has(f.rule))
      )
    );
    if (!findings.length) return;
    const { axe } = globalThis;
    const { aria } = axe.commons;
    const componentInfo = new Map();
    const ownersByRoot = new Map();
    const wrappedRows = new Map();
    const roleOf = node => node && aria.getRole(node, { fallback: true });

    // Resolve a unique aria-owns within the target's own tree scope, including portal content.
    function ownerOf(el) {
      if (!el.id) return null;
      const root = el.getRootNode();
      if (!ownersByRoot.has(root)) {
        const owners = new Map();
        for (const owner of root.querySelectorAll('[aria-owns]')) {
          for (const id of new Set(compact(owner.getAttribute('aria-owns')).split(' '))) {
            owners.set(id, owners.has(id) ? null : owner);
          }
        }
        ownersByRoot.set(root, owners);
      }
      const owner = ownersByRoot.get(root).get(el.id);
      return owner && globalThis.wcagUi.dom.uniqueMatch('#' + CSS.escape(el.id), root) === el
        ? axe.utils.getNodeFromTree(owner)
        : null;
    }

    function componentFor(node) {
      const visited = new Set();
      let fallback;
      for (let v = node; v && !visited.has(v); v = ownerOf(v.actualNode) || v.parent) {
        visited.add(v);
        const role = roleOf(v);
        if (role === 'dialog' || role === 'alertdialog') return fallback || v;
        if (containers.has(role) || v.actualNode.localName === 'dl') return v;
        if (
          !fallback &&
          (role === 'group' ||
            aria.getRoleType(role) === 'widget' ||
            role === 'region' ||
            role === 'form' ||
            ['fieldset', 'form', 'details'].includes(v.actualNode.localName) ||
            v.actualNode.localName.includes('-'))
        )
          fallback = v;
      }
      return fallback || node;
    }

    axe.setup(document);
    try {
      for (const f of findings) {
        const v = axe.utils.getNodeFromTree(f.element);
        if (!v) continue;
        const component = componentFor(v);
        if (!componentInfo.has(component)) {
          componentInfo.set(component, descriptor(component.actualNode, roleOf(component)));
        }
        const info = componentInfo.get(component);
        if (!info) continue;
        f.component = info;
        const role = roleOf(v);
        const context = { tag: f.element.localName, role };
        f.ariaContext = context;
        if (
          f.rule === 'aria-allowed-role' &&
          context.tag === 'img' &&
          compact(f.element.getAttribute('alt'))
        ) {
          const authored = aria.getExplicitRole(v);
          if (authored === 'none' || authored === 'presentation') {
            context.imageRole = authored;
            context.hidden = !axe.commons.dom.isVisibleToScreenReaders(v);
          }
        }
        if (f.rule === 'tree-group-owner') {
          const previous = f.element.previousElementSibling;
          const selector = '[role~="treeitem"]';
          const candidates = previous?.matches(selector)
            ? [previous]
            : previous?.querySelectorAll(selector);
          if (
            candidates?.length === 1 &&
            roleOf(axe.utils.getNodeFromTree(candidates[0])) === 'treeitem'
          ) {
            context.siblingBranch = true;
            const label = el =>
              globalThis.wcagLanguage.quote(
                compact(globalThis.wcagUi.dom.authoredText(el, true)).slice(0, 60),
                el,
                'visible'
              );
            const parent = label(candidates[0]);
            const child = label(f.element.querySelector(selector));
            if (parent.length && child.length)
              f.branchExampleParts = [
                'The group beside “',
                ...parent,
                '” contains “',
                ...child,
                '”.'
              ];
          }
          f.fix =
            'If these items form a branch, place the group inside the treeitem that expands it, or establish that ownership with aria-owns.';
          f.verify =
            'Expand and collapse the branch. In the accessibility tree, check which treeitem owns the group and whether its expanded state follows the visible branch.';
        }
        if (v === component && (containers.has(role) || info.nameParts.length)) {
          f.labelParts = info.nameParts.length ? info.nameParts : [info.role + ' ' + info.locator];
          f.label = globalThis.wcagLanguage.plain(f.labelParts);
        }
        if (f.rule === 'aria-required-children') context.expected = aria.requiredOwned(role);
        if (f.rule === 'aria-required-parent') {
          context.expected = aria.requiredContext(role);
          if (f.status === 'fail' && context.expected?.includes(info.role)) {
            for (let p = v.parent; p && p !== component; p = p.parent) {
              const parentRole = roleOf(p);
              if (parentRole === 'listitem' && p.actualNode.localName === 'li') {
                const earlier = wrappedRows.get(p.actualNode);
                if (!wrappedRows.has(p.actualNode)) {
                  wrappedRows.set(p.actualNode, {
                    element: f.element,
                    component: info,
                    item: { tag: context.tag, role },
                    findings: [f]
                  });
                } else if (earlier?.element === f.element) earlier.findings.push(f);
                else wrappedRows.set(p.actualNode, null); // Several items share this row.
              }
              if (parentRole && !['none', 'presentation', 'generic'].includes(parentRole)) break;
            }
          }
        }
        if (f.rule === 'listitem' && v.parent?.actualNode.matches('ul,ol,menu')) {
          context.parentRole = roleOf(v.parent);
          f.fix =
            'For a list, give the parent its list semantics. For a composite widget, give the row the item role required by that widget.';
          f.verify =
            'Inspect the parent and row together in the accessibility tree and confirm their roles match the intended control.';
        }
      }
      // Link only the rows implicated by both rules. Other malformed children retain their own diagnosis.
      for (const row of wrappedRows.values()) {
        if (row) for (const f of row.findings) f.ariaContext.wrappedItem = row.item;
      }
      for (const f of findings) {
        if (f.status !== 'fail' || !f.ariaContext) continue;
        const row = wrappedRows.get(f.element);
        if (f.rule === 'listitem' && row?.component === f.component) {
          f.ariaContext.wrappedItem = row.item;
        } else if (f.rule === 'aria-required-children') {
          const children = invalidChildren.get(f.element) || [];
          const first = wrappedRows.get(children[0]);
          if (
            first?.component === f.component &&
            children.every(el => {
              const row = wrappedRows.get(el);
              return (
                row?.component === f.component &&
                row.item.role === first.item.role &&
                row.item.tag === first.item.tag
              );
            })
          )
            f.ariaContext.wrappedItem = first.item;
        }
      }
    } finally {
      axe.teardown();
    }
  }

  globalThis.wcagUi.captureAriaContext = capture;
})();
