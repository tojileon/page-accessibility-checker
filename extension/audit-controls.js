// Called while axe has its flattened tree available. Do not activate page controls.
(() => {
  const compact = value => (value || '').replace(/\s+/g, ' ').trim();
  const range = 'input[type=range],[role=slider]';
  const stateAttrs = [
    'checked',
    'pressed',
    'expanded',
    'selected',
    'valuenow',
    'valuetext',
    'valuemin',
    'valuemax'
  ];
  function inspectWidget(el, role, nameOf, observe) {
    const values = new Map();
    if (el.matches('input[type=checkbox],input[type=radio]'))
      values.set('checked', el.indeterminate && el.type === 'checkbox' ? 'mixed' : el.checked);
    if (el.matches('details > summary:first-of-type'))
      values.set('expanded', el.parentElement.open);
    if (el.matches('input[type=range]')) {
      values.set('valuenow', el.value);
      values.set('valuemin', el.min || '0');
      values.set('valuemax', el.max || '100');
    }
    if (el.matches('select'))
      values.set(
        'selected options',
        Array.from(el.selectedOptions, o => o.index + 1).join(', ') || 'none'
      );
    for (const attr of stateAttrs) {
      if (
        (attr === 'valuenow' || attr === 'valuetext') &&
        globalThis.wcagUi.dom.hasEditableValue(el)
      )
        continue;
      if (el.hasAttribute('aria-' + attr)) values.set(attr, el.getAttribute('aria-' + attr));
    }
    if (!values.size) return;
    const name = globalThis.wcagUi.dom.widgetName(el, nameOf) || role || el.localName;
    observe(
      'widget',
      el,
      role || el.localName,
      name,
      Array.from(values, ([k, v]) => k + '=' + v).join(', ')
    );
  }

  // axe checks header cells in native tables only. In an ARIA grid or table,
  // a column header needs at least one cell in its column in another row.
  function ariaHeaderCells(el, nameOf, emit) {
    const roleOf = globalThis.axe.commons.aria.getRole;
    const grid = el.closest('[role=grid],[role=table],[role=treegrid]');
    const row = el.closest('[role=row]');
    if (!grid || grid.localName === 'table' || !row || !grid.contains(row)) return;
    const cellRoles = ['gridcell', 'cell', 'rowheader', 'columnheader'];
    const cellsOf = r =>
      Array.from(r.querySelectorAll('*')).filter(
        c => cellRoles.includes(roleOf(c)) && c.closest('[role=row]') === r
      );
    const rows = Array.from(grid.querySelectorAll('[role=row]')).filter(
      r => r.closest('[role=grid],[role=table],[role=treegrid]') === grid
    );
    // Spanning cells need a full table model; leave them to the manual review.
    if (rows.some(r => cellsOf(r).some(c => c.hasAttribute('aria-colspan')))) return;
    const column = cells =>
      new Map(cells.map((c, i) => [c, Number(c.getAttribute('aria-colindex')) || i + 1]));
    const index = column(cellsOf(row)).get(el);
    const dataRows = rows.filter(
      r => r !== row && cellsOf(r).some(c => roleOf(c) !== 'columnheader')
    );
    if (!dataRows.length) return;
    const assigned = dataRows.some(r =>
      [...column(cellsOf(r))].some(([c, i]) => i === index && roleOf(c) !== 'columnheader')
    );
    if (!assigned)
      emit(
        'table',
        el,
        'fail',
        'aria-header-no-cells',
        'Column header has no cells',
        'No other row of this ' +
          roleOf(grid) +
          ' has a cell in column ' +
          index +
          '. Add the missing cells or remove the header.',
        nameOf(el) || compact(el.innerText) || 'Column header',
        'Add the missing data cells in that column, or remove the header if the column has no data.'
      );
  }

  function inspectTable(el, role, nameOf, emit, observe) {
    if (el.localName === 'table' && ['table', 'grid', 'treegrid'].includes(role)) {
      const label = nameOf(el) || 'Table';
      const slider = Array.from(el.querySelectorAll(range)).find(
        s => s.closest('table') === el && globalThis.axe.commons.dom.isVisibleToScreenReaders(s)
      );
      const hasHeader = Array.from(
        el.querySelectorAll('th,[role=columnheader],[role=rowheader],caption')
      ).some(h => h.closest('table') === el);
      if (slider && !hasHeader)
        emit(
          'table',
          el,
          'review',
          'layout-table-control',
          'Possible layout table around a slider',
          'A slider sits inside an exposed table without a caption or headers. Check whether the rows and columns convey data or only position the control.',
          label
        );
      if (!slider || hasHeader || globalThis.axe.commons.table.isDataTable(el))
        emit(
          'table',
          el,
          'pass',
          'inspect-table-headers',
          'Inspect data cell headers',
          'Choose a row and column to inspect the current cell and its associated headers.',
          label
        );
    }
    if (role === 'columnheader') ariaHeaderCells(el, nameOf, emit);
    const header = role === 'columnheader' || role === 'rowheader' || el.matches('thead td');
    if (!header && !el.hasAttribute('aria-sort')) return;
    const interactive =
      header && el.querySelector('button,a[href],[role=button],input[type=button]');
    if (!interactive && !el.hasAttribute('aria-sort') && !el.hasAttribute('tabindex')) return;
    const label = nameOf(el) || compact(el.innerText) || 'Table header';
    const sort = el.getAttribute('aria-sort');
    const evidence = sort === null ? 'aria-sort absent' : 'aria-sort=' + sort;
    observe('table', el, role || el.localName, label, evidence);
    if (sort === null)
      emit(
        'table',
        el,
        'review',
        'verify-header-sort',
        'Check whether this header changes the sort order',
        'Interactive header with no aria-sort. If it sorts, operate it, rerun and compare the visible direction with the exposed header or control name and state.',
        label,
        'If this control sorts the table, set aria-sort on the active row or column header and update it when the order changes.'
      );
    else if (
      !['columnheader', 'rowheader'].includes(role) ||
      !['ascending', 'descending', 'none', 'other'].includes(sort.toLowerCase())
    )
      emit(
        'table',
        el,
        'fail',
        'invalid-header-sort',
        'Invalid sort state or location',
        evidence +
          ' on ' +
          (role || el.localName) +
          '. Use a supported sort value on the relevant row or column header.',
        label,
        'Put aria-sort on the header that controls the current sort. Use ascending, descending, none or other to describe its actual order.'
      );
  }

  function visibleText(node) {
    const text = globalThis.axe.commons.text;
    return compact(
      text.visibleVirtual(node, false, false, {
        ignoreIconLigature: true,
        pixelThreshold: 0.1,
        occurrenceThreshold: 3
      })
    );
  }

  function visibleLabelText(label, field) {
    if (!globalThis.axe.commons.dom.isVisibleOnScreen(label)) return '';
    if (
      !label.contains(field) &&
      !label.querySelector('input,select,textarea,[contenteditable],[role=textbox]')
    )
      return visibleText(globalThis.axe.utils.getNodeFromTree(label));
    const parts = [];
    const walker = label.ownerDocument.createTreeWalker(label, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (
        !field?.contains(node) &&
        !node.parentElement.closest('input,select,textarea,[contenteditable],[role=textbox]') &&
        globalThis.axe.commons.dom.isVisibleOnScreen(node.parentElement)
      )
        parts.push(node.nodeValue);
    }
    return compact(parts.join(''));
  }

  function labelEvidence(el, v, nameOf, field) {
    const caption = el.matches('input[type=submit],input[type=button],input[type=reset]')
      ? el.value
      : '';
    const external =
      compact(Array.from(el.labels || [], label => visibleLabelText(label, el)).join(' ')) ||
      caption ||
      field?.referenceCaption;
    // Text entered into an editable field, or displayed as its selected value,
    // cannot serve as its visible caption.
    const valueControl =
      el.matches(
        'input,textarea,select,[role=textbox],[role=searchbox],[role=combobox],[role=listbox],[role=spinbutton],[role=slider]'
      ) || el.isContentEditable;
    const label = external || (!valueControl && visibleText(v));
    if (!label) return;
    const name = nameOf(el);
    return {
      label,
      name,
      external: Boolean(external),
      evidence: 'Visible label “' + label + '”. Accessible name “' + name + '”.'
    };
  }

  // A visible label must appear in the accessible name as whole words, ignoring
  // case, punctuation and symbols: “Discover It” is not in “Discover Italy”.
  function wordsIn(label, name) {
    const words = text =>
      (text || '')
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
    const visible = words(label);
    return !visible || (' ' + words(name) + ' ').includes(' ' + visible + ' ');
  }

  // Computing the associations for a cell on demand keeps large tables out of session storage.
  function cellHeaders(table, row, column) {
    if (!table?.isConnected || !globalThis.axe)
      return 'Rerun the table check to inspect this table.';
    const { axe } = globalThis;
    axe.setup(table.ownerDocument);
    try {
      const api = axe.commons.table;
      const grid = api.toGrid(table);
      const cell = grid[row - 1]?.[column - 1];
      if (!cell) return 'No cell at that row and column.';
      if (!axe.commons.dom.isVisibleToScreenReaders(cell))
        return 'This cell is hidden from screen readers.';
      const refs = cell.getAttribute('headers');
      const candidates =
        refs === null
          ? api.getHeaders(cell, grid)
          : refs
              .trim()
              .split(/\s+/)
              .filter(Boolean)
              .map(id => cell.getRootNode().getElementById(id));
      const headers = [...new Set(candidates)].filter(
        h =>
          h &&
          h !== cell &&
          h.closest('table') === table &&
          ['rowheader', 'columnheader'].includes(axe.commons.aria.getRole(h)) &&
          axe.commons.dom.isVisibleToScreenReaders(h)
      );
      const text = h => compact(axe.commons.text.accessibleText(h) || h.innerText);
      const names = headers.map(
        h =>
          (axe.commons.aria.getRole(h) === 'rowheader' ? 'Row header' : 'Column header') +
          ' “' +
          text(h) +
          '”'
      );
      return (
        'Row ' +
        row +
        ', column ' +
        column +
        ' — ' +
        text(cell) +
        '. ' +
        (names.length ? names.join('. ') + '.' : 'No associated header found.')
      );
    } finally {
      axe.teardown();
    }
  }
  globalThis.wcagControls = {
    inspectWidget,
    inspectTable,
    visibleLabelText,
    labelEvidence,
    cellHeaders,
    wordsIn
  };
})();
