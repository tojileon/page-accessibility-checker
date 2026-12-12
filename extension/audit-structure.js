// Inspect the same flattened document and accessible names as the bundled axe engine.
(() => {
  const compact = value => (value || '').replace(/\s+/g, ' ').trim();
  const headingSelector = 'div,p,span,strong,b,header';
  const control = 'a,button,input,select,textarea,label,legend,summary,[contenteditable=true]';
  const interactiveRoles = [
    'button',
    'link',
    'tree',
    'treeitem',
    'tab',
    'tablist',
    'menu',
    'menuitem',
    'listbox',
    'option',
    'checkbox',
    'radio',
    'switch',
    'slider',
    'textbox',
    'combobox',
    'heading',
    'navigation'
  ];
  function titleCandidate(el, pageTitles) {
    if (!el.matches(headingSelector) || !el.childNodes.length) return '';
    // Consider the element that actually contains the title. Avoid prose fragments,
    // form labels and text inside controls or real headings.
    if (!Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim())) return '';
    if (el.closest(control + ',th,td,li,nav,h1,h2,h3,h4,h5,h6')) return '';
    for (let ancestor = el; ancestor; ancestor = ancestor.parentElement) {
      if (interactiveRoles.includes(ancestor.getAttribute('role'))) return '';
    }
    if (el.querySelector('input,select,button,a,p,div,section') || !el.getClientRects().length)
      return '';
    const title = compact(el.innerText);
    if (!title || title.length > 100) return '';
    const style = getComputedStyle(el);
    const base = parseFloat(getComputedStyle(document.body || document.documentElement).fontSize);
    const size = parseFloat(style.fontSize);
    // Typography is one signal. A page-title match or an author's generic
    // title class can identify a quieter heading at the start of a section.
    const classWords = el.className
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z]+/);
    const startsSection = !el.previousElementSibling && !el.previousSibling?.textContent?.trim();
    const titleHint =
      startsSection &&
      (pageTitles.has(title.toLowerCase()) ||
        classWords.some(word => word === 'title' || word === 'heading'));
    const emphasized = size >= base * 1.25 || parseFloat(style.fontWeight) >= 600;
    if (!emphasized) {
      if (!titleHint) return '';
      // A title-styled caption and a single field (including a custom slider)
      // often share one wrapper. Min/max labels can also give the field visible text.
      const fields = el.parentElement?.querySelectorAll(
        'input:not([type=hidden]),select,textarea,[role=slider],[role=combobox],[role=textbox]'
      );
      if (
        fields?.length === 1 &&
        el.compareDocumentPosition(fields[0]) & Node.DOCUMENT_POSITION_FOLLOWING
      )
        return '';
    }
    const next = el.nextElementSibling;
    if (
      next &&
      (next.matches(control) || next.querySelector('input,select,textarea')) &&
      !next.textContent.trim()
    )
      return '';
    let block = el;
    while (block.parentElement && getComputedStyle(block).display.startsWith('inline'))
      block = block.parentElement;
    // An inline title may share a block with the content below it. It needs its
    // own line, with no preceding or following prose on that line.
    if (
      block !== el &&
      compact(block.innerText) !== title &&
      !block.innerText.split(/\r?\n/).some(line => compact(line) === title)
    )
      return '';
    if (
      !block.nextElementSibling &&
      !el.nextElementSibling &&
      block === el &&
      !block.parentElement?.nextElementSibling &&
      !el.closest('header')
    )
      return '';
    return title;
  }

  function inspect(ids, emit, note, observe, scanRoot) {
    const { axe } = globalThis;
    const headings = ids.includes('heading');
    const trees = ids.includes('tree');
    const regions = ids.includes('region');
    const treeScope = new Set();
    const widgets = ids.includes('widget');
    const tables = ids.includes('table');
    const labels = ids.includes('label-name');
    const labelPairs = new Map();
    const fields = ids.includes('field');
    const fieldPairs = new Map();
    if (!headings && !trees && !regions && !widgets && !tables && !labels && !fields)
      return { treeScope, labelPairs, fieldPairs };
    const names = new Map();
    const outline = [];
    const pageTitles = new Set(
      compact(document.title)
        .toLowerCase()
        .split(/\s*[|–—›»]\s*|\s+-\s+/)
    );
    const groups = [];
    const owned = new Map();
    const roles = axe.commons.aria.getRole;
    const nameOf = el => compact(axe.commons.text.accessibleText(el));
    function visit(v, inTree, branch, scope) {
      const el = v.actualNode;
      if (el?.nodeType !== 1) return;
      const role = roles(el);
      if (role === 'tree') {
        inTree = true;
        branch = '';
      }
      if (trees && (inTree || role === 'treeitem')) treeScope.add(el);
      if (role === 'treeitem') {
        branch = 'treeitem';
        for (const id of (el.getAttribute('aria-owns') || '').split(/\s+/).filter(Boolean)) {
          const child = el.getRootNode().getElementById(id);
          if (child) owned.set(child, el);
        }
      }
      const visible = axe.commons.dom.isVisibleToScreenReaders(v);
      if (visible && trees && inTree && role === 'group' && branch !== 'treeitem') groups.push(el);
      if (role === 'group') branch = 'group';
      const ariaName = el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby');
      if (visible && (fields || (labels && ariaName)) && el.matches(globalThis.wcagFields.fields))
        fieldPairs.set(el, globalThis.wcagFields.inspect(el, v));
      if (visible && tables) globalThis.wcagControls.inspectTable(el, role, nameOf, emit, observe);
      if (visible && widgets) globalThis.wcagControls.inspectWidget(el, role, nameOf, observe);
      if (visible && labels && ariaName && !fieldPairs.get(el)?.privateName) {
        const widget = axe.commons.aria.getRoleType(role) === 'widget';
        if (widget) {
          const field = fieldPairs.get(el);
          const pair = globalThis.wcagControls.labelEvidence(el, v, nameOf, field);
          if (pair) {
            labelPairs.set(el, pair);
            // axe checks name-from-content widgets. Also compare associated visible
            // HTML labels and input button captions, which its matcher does not cover.
            if (pair.external && !globalThis.wcagControls.wordsIn(pair.label, pair.name)) {
              // A single, plain linked caption and a wholly different ARIA name
              // give a definite mismatch. Leave partial or complex captions for review.
              const native = el.labels?.length === 1 && el.labels[0];
              const caption = native?.control === el ? native : field?.singleReference;
              const plain = /^[\p{L}\p{N} ]+$/u;
              const definite =
                caption &&
                !caption.querySelector('img,svg,[aria-hidden]') &&
                axe.commons.text.isHumanInterpretable(pair.label) > 0 &&
                plain.test(pair.label) &&
                plain.test(pair.name) &&
                !pair.label
                  .toLowerCase()
                  .split(' ')
                  .some(word => pair.name.toLowerCase().includes(word));
              emit(
                'label-name',
                el,
                definite ? 'fail' : 'review',
                'associated-label-name',
                definite
                  ? 'Accessible name omits the visible label'
                  : 'Check the visible label against the accessible name',
                field ? field.evidence : pair.evidence,
                pair.label
              );
            }
          }
        }
      }
      if (visible && headings) {
        if (role === 'heading') {
          const name = nameOf(el);
          const level =
            Number(el.getAttribute('aria-level')) ||
            Number(el.localName.match(/^h([1-6])$/)?.[1]) ||
            2;
          outline.push('H' + level + ' ' + (name || '(unnamed)'));
          if (name)
            emit(
              'heading',
              el,
              'pass',
              'semantic-heading',
              'Semantic heading',
              'Level ' + level + ' — ' + name,
              name
            );
        } else {
          const title = titleCandidate(el, pageTitles);
          if (title)
            emit(
              'heading',
              el,
              'review',
              'visual-heading',
              'Possible heading without heading semantics',
              'This prominent, standalone text reads “' +
                title +
                '”. Verify whether it introduces the content that follows.',
              title
            );
        }
      }
      if (visible && regions && role === 'region') {
        const name = nameOf(el);
        if (!name)
          emit(
            'region',
            el,
            'review',
            'region-unnamed',
            'Region has no accessible name',
            globalThis.wcagChecks.find(check => check.id === 'region').unnamed,
            'Unnamed region'
          );
        else {
          if (!names.has(scope)) names.set(scope, new Map());
          const peers = names.get(scope);
          if (!peers.has(name)) peers.set(name, []);
          peers.get(name).push(el);
        }
      }
      if (
        el.localName === 'svg' ||
        ['main', 'region', 'complementary', 'dialog', 'article', 'figure'].includes(role)
      )
        scope = el;
      for (const child of v.children) visit(child, inTree, branch, scope);
    }
    const root = axe.setup(document);
    try {
      visit(scanRoot ? axe.utils.getNodeFromTree(scanRoot) : root, false, '', scanRoot || document);
      if (headings)
        note(
          ['heading'],
          [
            outline.length
              ? 'Heading outline: ' + outline.join(' → ')
              : 'No exposed headings found.'
          ]
        );
      for (const group of groups) {
        if (owned.has(group) || !group.querySelector('[role~="treeitem"]')) continue;
        emit(
          'tree',
          group,
          'review',
          'tree-group-owner',
          'Check the parent of this tree branch',
          'This group contains tree items but has no containing or owning tree item. Verify which item expands this branch.',
          'Tree branch'
        );
      }
      for (const peers of names.values())
        for (const [name, items] of peers) {
          const repeated = items.length > 1;
          for (const el of items)
            emit(
              'region',
              el,
              repeated ? 'review' : 'pass',
              repeated ? 'region-name-repeated' : 'region-name',
              repeated ? 'Peer regions share an accessible name' : 'Named region',
              repeated
                ? items.length +
                    ' peer regions are named “' +
                    name +
                    '”. Verify that users can distinguish their contents.'
                : 'Accessible name: ' + name,
              name
            );
        }
    } finally {
      axe.teardown();
    }
    return { treeScope, labelPairs, fieldPairs };
  }
  globalThis.wcagStructure = { inspect };
})();
