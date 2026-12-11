// Build the same component explanations for the panel, clipboard and structured report.
(() => {
  const structureRules = new Set([
    'aria-required-parent',
    'aria-required-children',
    'tree-group-owner',
    'list',
    'listitem',
    'definition-list',
    'dlitem'
  ]);
  const structureImpact = {
    tree: 'Screen reader users navigating the tree may lose track of which branch an item belongs to.',
    listbox: 'Screen reader users choosing an option may miss which choices belong to the listbox.',
    tablist: 'Screen reader users switching tabs may miss which tabs belong to the same set.',
    menu: 'Screen reader users navigating the menu may miss which commands belong to it.',
    grid: 'Screen reader users moving through the grid may lose the row or column context of a cell.',
    list: 'Screen reader users may miss list boundaries or hear an incorrect item count.'
  };
  function headingParts(component) {
    const parts = component.nameParts;
    return [...(parts.length ? [...parts, ' · '] : []), component.role, ' · ', component.locator];
  }

  function guidance(f) {
    const { component, ariaContext: ctx } = f;
    const role = component.role;
    const impact =
      (Object.hasOwn(structureImpact, role) && structureImpact[role]) ||
      'Screen reader users may miss how items are grouped or how one item relates to another.';
    if (ctx.wrappedItem) {
      const item = ctx.wrappedItem;
      const tree = role === 'tree' && item.role === 'treeitem';
      return {
        problem: `The affected <li> rows have the listitem role. The required role, "${item.role}", is on an inner <${item.tag}>. The intervening list item breaks the relationship with the ${role}.`,
        impact,
        fix:
          `Move role="${item.role}" from the inner <${item.tag}> to each affected <li>. Transfer the item’s ARIA state and update the widget’s focus handling to target that row.` +
          (tree
            ? ' Place each branch’s children in a role="group" inside their parent treeitem. Keep aria-expanded in sync with the visible branch.'
            : ''),
        verify: tree
          ? 'Inspect a nested item’s parent and level in the accessibility tree. Use a screen reader and the arrow keys to navigate, expand and collapse a branch.'
          : 'Inspect the item roles under the ' +
            role +
            ' in the accessibility tree. Use a screen reader to move between items and check how their state is announced.'
      };
    }
    if (ctx.imageRole)
      return {
        problem:
          `The image has alt text and role="${ctx.imageRole}", which marks it as decorative.` +
          (ctx.hidden
            ? ' Check its meaning when it becomes visible.'
            : ' Check whether its alt text conveys information users need.'),
        impact:
          'Screen reader users may miss the meaning of the icon if the surrounding control does not communicate it.',
        fix: 'If the image conveys information, use its native image role and descriptive alt text. If it repeats a control’s name or state, use alt="" and expose that information on the control.',
        verify:
          'Inspect the image and its control in the accessibility tree when visible. Confirm that a screen reader announces the intended information once.'
      };
    const subject = 'The <' + ctx.tag + '>' + (ctx.role ? ' with role "' + ctx.role + '"' : '');
    const expected = ctx.expected?.join(' or ');
    let problem = f.evidence || f.title;
    let fix = f.fix;
    const attrs = [...new Set(problem.match(/\baria-[a-z]+(?:-[a-z]+)*\b/g) || [])].join(', ');
    if (f.rule === 'aria-required-parent' && expected) {
      problem = subject + ' lacks the parent relationship its role requires (' + expected + ').';
      fix =
        'Place the ' +
        ctx.role +
        ' within its intended ' +
        expected +
        ' container, or correct the roles to match the control.';
    } else if (f.rule === 'aria-required-children' && expected) {
      problem = subject + ' expects child roles of ' + expected + '. ' + problem;
      fix =
        'Give the intended children their matching roles (' +
        expected +
        ') and check that wrappers preserve their relationship to the ' +
        ctx.role +
        '.';
    } else if (f.rule === 'listitem' && ctx.parentRole) {
      problem =
        'The <li> is inside a list element whose role is "' +
        ctx.parentRole +
        '". Its listitem role requires a list parent.';
    } else if (f.rule === 'tree-group-owner') {
      problem = ctx.siblingBranch
        ? 'The child group sits beside the treeitem in the markup. The checker could not identify a treeitem that owns this branch.'
        : 'The checker could not identify a parent treeitem for this group of child items.';
    } else if (attrs && (f.rule === 'aria-allowed-attr' || f.rule === 'aria-prohibited-attr')) {
      problem =
        f.status === 'review'
          ? `Check whether assistive technology can use ${attrs} on this <${ctx.tag}>.`
          : `${subject} cannot communicate ${attrs} to assistive technology with its current role.`;
    } else if (attrs && f.rule === 'aria-required-attr' && f.status === 'fail') {
      problem = `${subject} is missing required ARIA information (${attrs}).`;
    } else if (f.rule === 'region-unnamed') {
      fix =
        'If users should find this region by name, point aria-labelledby to its heading or give it a descriptive aria-label.';
    } else if (f.rule === 'region-name-repeated') {
      fix =
        'If the peer regions serve different purposes, give each one a descriptive name that distinguishes its content.';
    }
    let who = impact;
    let verify = f.verify;
    if (f.rule === 'invalid-header-sort' || f.rule === 'verify-header-sort') {
      who =
        'Screen reader users comparing rows may miss which column or row is sorted and in which direction.';
      verify =
        'Check what the header does. If it sorts, change the order and compare the visible order with the direction announced by a screen reader.';
    } else if (f.rule === 'aria-header-no-cells') {
      who =
        'Screen reader users moving through the table may hear a header that has no corresponding data cells.';
      verify =
        'Navigate the column in the accessibility tree and check that the intended data cells and their header line up.';
    } else if (!structureRules.has(f.rule)) {
      if (f.rule === 'nested-interactive' || f.rule === 'aria-hidden-focus')
        who =
          'Keyboard and screen reader users may reach a control whose purpose or focus position is unclear.';
      else if (f.rule.includes('name') || f.rule === 'role-img-alt')
        who =
          'Screen reader users may have difficulty identifying this element when navigating by name.';
      else
        who =
          'Screen reader users may hear an incorrect role or miss information about this element’s purpose or state.';
    }
    if (f.status === 'review' && fix && !/^if\b/i.test(fix))
      fix = 'If inspection confirms this issue, ' + fix[0].toLowerCase() + fix.slice(1);
    return {
      problem,
      impact: who,
      fix:
        fix ||
        'Inspect the reported condition. If confirmed, adjust the element’s markup to match its intended role and behavior.',
      verify:
        verify ||
        'Inspect the reported element in the browser’s accessibility tree and confirm how a screen reader presents it.'
    };
  }

  // The legacy rule groups and their IDs stay intact in results@1. A rule may cover
  // different components, so partition its locations before building component guidance.
  function sections(groups) {
    const result = [];
    const components = new Map();
    for (const group of groups) {
      if (!group.locations.some(f => f.component)) {
        result.push({ groups: [group] });
        continue;
      }
      const parts = new Map();
      for (const loc of group.locations) {
        const info = loc.component;
        const key = info && JSON.stringify([info.paths, info.role, info.nameParts]);
        const partKey = JSON.stringify([key, loc.ariaContext?.wrappedItem || loc.ariaContext]);
        let part = parts.get(partKey);
        if (!part) {
          let section = key && components.get(key);
          if (!section) {
            section = { component: info, groups: [] };
            if (key) components.set(key, section);
            result.push(section);
          }
          part = {
            rank: group.rank,
            check: group.check,
            finding: { ...loc, fix: group.finding.fix },
            locations: []
          };
          section.groups.push(part);
          parts.set(partKey, part);
        }
        part.locations.push(loc);
      }
    }
    return result;
  }

  function issues(groups) {
    const byGuidance = new Map();
    for (const group of groups) {
      const detail = guidance(group.finding);
      const status = group.finding.status;
      const key = JSON.stringify([status, detail]);
      if (!byGuidance.has(key)) byGuidance.set(key, { status, ...detail, groups: [] });
      const issue = byGuidance.get(key);
      issue.groups.push(group);
      const example = group.locations.find(f => f.branchExampleParts)?.branchExampleParts;
      if (!issue.example && example) issue.example = example;
    }
    return [...byGuidance.values()].sort(
      (a, b) => Number(b.status === 'fail') - Number(a.status === 'fail')
    );
  }

  function ruleLine(issue) {
    const counts = new Map();
    for (const group of issue.groups) {
      const rule = group.finding.rule;
      counts.set(rule, (counts.get(rule) || 0) + group.locations.length);
    }
    return (
      (issue.status === 'fail' ? 'Confirmed failure' : 'Needs review') +
      ' · ' +
      [...counts].map(([rule, count]) => rule + ' (' + count + ')').join(', ')
    );
  }
  function lines(issue, keepLanguage = false) {
    return [
      [issue.status === 'review' ? 'What to check' : 'What’s wrong', issue.problem],
      ...(issue.example
        ? [['Example', keepLanguage ? issue.example : globalThis.wcagLanguage.plain(issue.example)]]
        : []),
      ['Who it affects', issue.impact],
      ['Fix', issue.fix],
      ['Verify', issue.verify]
    ];
  }
  globalThis.wcagUi.components = {
    sections,
    issues,
    ruleLine,
    lines,
    headingParts,
    heading: component => globalThis.wcagLanguage.plain(headingParts(component))
  };
})();
