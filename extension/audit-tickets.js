// Shared, DOM-free guidance for the Chrome panel, exports and CLI.
(() => {
  const checkMeta = {
    text: {
      priority: 'high',
      who: 'Low-vision users and anyone reading on bright or low-contrast screens',
      why: 'Low contrast makes text hard or impossible to read.'
    },
    graphic: {
      priority: 'high',
      who: 'Low-vision users and people viewing screens in bright light',
      why: 'Icons, borders or state indicators blend into the background, making controls hard to spot.'
    },
    button: {
      priority: 'high',
      who: 'Screen reader and voice-control users',
      why: 'Without an accessible name, users hear only "button" and cannot tell what activating it will do.'
    },
    link: {
      priority: 'high',
      who: 'Screen reader and voice-control users',
      why: 'Without clear link text, users cannot tell where the link goes or why they should follow it.'
    },
    field: {
      priority: 'high',
      who: 'Screen reader users, voice-control users and people clicking labels',
      why: 'Users cannot tell what information this form field asks for, or the visible caption is not programmatically linked to the input.'
    },
    image: {
      priority: 'high',
      who: 'Screen reader users and users when images fail to load',
      why: 'Meaningful images need alt text to convey their purpose; purely decorative images should use alt="" so they are skipped.'
    },
    keyboard: {
      priority: 'high',
      who: 'Keyboard-only and switch-device users',
      why: 'Scrollable content cannot be reached or scrolled using the keyboard alone.'
    },
    focus: {
      priority: 'high',
      who: 'Keyboard-only and low-vision users',
      why: 'When Tab moves to this control, there is no visible focus indicator showing where the user is on the page.'
    },
    zoom: {
      priority: 'high',
      who: 'Low-vision and mobile users',
      why: 'The viewport setting prevents users from pinching or zooming to enlarge text.'
    },
    timing: {
      priority: 'high',
      who: 'Screen reader users, people with cognitive disabilities and anyone reading slowly',
      why: 'Automatic page refreshes or moving/blinking text interrupt reading and disorient users.'
    },
    frame: {
      priority: 'high',
      who: 'Screen reader users',
      why: 'Without a descriptive frame title, users navigating embedded content cannot tell what is inside the frame.'
    },
    table: {
      priority: 'high',
      who: 'Screen reader users reading structured data',
      why: 'Data cells are not clearly associated with their row/column headers, or sorting state is not exposed accurately.'
    },
    widget: {
      priority: 'high',
      who: 'Screen reader and keyboard users',
      why: 'Invalid ARIA roles/attributes, hidden focusable controls, or nested interactive elements break assistive technology and keyboard interaction.'
    },
    'label-name': {
      priority: 'medium',
      who: 'Voice-control users',
      why: 'Saying the visible label aloud may fail to activate this control because its programmatic accessible name does not include those words.'
    },
    title: {
      priority: 'medium',
      who: 'Screen reader users and people switching between browser tabs',
      why: 'Without a descriptive page title, users cannot quickly identify which page is open.'
    },
    bypass: {
      priority: 'medium',
      who: 'Keyboard-only and screen reader users',
      why: 'Without a skip link, main landmark or starting heading, keyboard users must Tab past repeated navigation on every page.'
    },
    language: {
      priority: 'medium',
      who: 'Screen reader users',
      why: 'Without a valid language tag, screen readers may pronounce the page or passage with the wrong voice and pronunciation rules.'
    },
    'input-purpose': {
      priority: 'medium',
      who: 'Users with cognitive or motor disabilities and autofill users',
      why: 'An invalid autocomplete token prevents browsers and password managers from filling common personal details automatically.'
    },
    'link-colour': {
      priority: 'medium',
      who: 'Color-blind and low-vision users',
      why: 'Links inside body text rely on color alone to stand out, making them hard to spot without an underline or other non-color cue.'
    },
    target: {
      priority: 'medium',
      who: 'Motor-impaired users and touch-screen users',
      why: 'Small or tightly packed clickable targets are easy to miss or tap by mistake.'
    },
    heading: {
      priority: 'medium',
      who: 'Screen reader users navigating by headings',
      why: 'Empty headings or visual text styled like a heading without heading markup weaken page navigation.'
    },
    tree: {
      priority: 'medium',
      who: 'Screen reader users navigating lists and tree views',
      why: 'Broken list or tree parent/child structure prevents assistive technology from announcing hierarchy and item counts.'
    },
    region: {
      priority: 'medium',
      who: 'Screen reader users jumping between page landmarks',
      why: 'Unnamed or duplicate region landmarks make it harder to tell sections apart.'
    },
    theme: {
      priority: 'medium',
      who: 'Windows High Contrast / forced-colors users',
      why: 'Visual boundaries, icons or states may disappear when the operating system overrides page colors.'
    }
  };

  const headings = {
    high: 'Fix first',
    medium: 'Fix next',
    review: 'Review manually',
    untested: 'Could not test'
  };
  const problems = {
    'button-name': 'Button has no accessible name',
    'link-name': 'Link has no accessible name',
    label: 'Field has no accessible name',
    'select-name': 'Selection control has no accessible name',
    'image-alt': 'Image has no text alternative',
    'document-title': 'Page title is missing or empty',
    'html-has-lang': 'Page language is missing',
    'aria-hidden-focus': 'Keyboard focus can enter hidden content',
    'nested-interactive': 'One interactive control is inside another',
    'frame-title': 'Embedded page has no descriptive title'
  };
  const examples = {
    'button-name': '<button>Describe the action</button>',
    'link-name': '<a href="/destination">Destination name</a>',
    label: '<label for="field-id">Field name</label> <input id="field-id">',
    'select-name':
      '<label for="field-id">Choose an option</label> <select id="field-id">…</select>',
    'image-alt': '<img src="…" alt="Describe the information"> or alt="" for decoration',
    'document-title': '<title>Page purpose | Site name</title>',
    'html-has-lang': '<html lang="en"> (for English content)',
    'frame-title': '<iframe title="Describe the embedded content" src="…"></iframe>',
    'visual-heading': '<h2>Section name</h2> (choose the level that fits the outline)',
    'aria-header-no-cells': '<tr><th scope="col">Quantity</th></tr> <tr><td>2</td></tr>',
    'verify-header-sort':
      '<th aria-sort="ascending"><button>Quantity</button></th> (only while sorted ascending)',
    'field-caption-association': '<label for="field-id">Field name</label> <input id="field-id">',
    'tree-group-owner':
      '<li role="treeitem" aria-expanded="true">Branch <ul role="group">…</ul></li>',
    'region-unnamed':
      '<section aria-labelledby="section-id"><h2 id="section-id">Section name</h2>…</section>',
    'empty-heading': '<h2>Section name</h2>',
    'focus-indicator-missing':
      ':focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }',
    'scrollable-region-focusable':
      '<div tabindex="0" role="region" aria-label="Section name">…</div>',
    'target-size': 'button { min-inline-size: 24px; min-block-size: 24px; }',
    'nested-interactive': '<button>First action</button> <button>Second action</button>',
    'link-in-text-block': 'a { text-decoration: underline; }',
    'autocomplete-valid': '<input type="email" autocomplete="email"> (for your email address)',
    'scope-attr-valid': '<th scope="col">Column name</th>',
    'td-has-header': '<th scope="row">Row name</th>',
    'aria-tab-name':
      '<button role="tab" aria-selected="true" aria-controls="panel-id">Tab name</button>',
    'label-content-name-mismatch': '<button>Visible action name</button>'
  };
  function priority(f, count = 1) {
    if (f.status !== 'fail') return f.status;
    if (f.check === 'manual') return 'high';
    return count >= 3 ? 'high' : checkMeta[f.check]?.priority || 'medium';
  }
  const dialogGuides = {
    'dialog-name': [
      'Does the announced name identify the task?',
      'The title identifies the dialog.',
      'The name is absent or misleading.'
    ],
    'dialog-modal': [
      'Does the announced role and modality match the interaction?',
      'The semantics match the available actions.',
      'The role or modal state misrepresents what is available.'
    ],
    'dialog-entry': [
      'Open with the keyboard. Where does focus land?',
      'Focus enters at a logical starting point.',
      'Focus is lost or stays behind the modal.'
    ],
    'dialog-containment': [
      'In a modal, Tab and Shift+Tab across both ends.',
      'Background controls stay out of the sequence.',
      'Focus moves to the inactive background.'
    ],
    'dialog-escape': [
      'Try Escape and the keyboard close action without saving.',
      'There is a keyboard exit, even if Escape is unavailable.',
      'There is no keyboard exit.'
    ],
    'dialog-return': [
      'Close the dialog with the keyboard. Where is focus?',
      'Focus returns to the opener or the next logical step.',
      'Focus is lost or the task cannot be resumed.'
    ]
  };
  function guided(f) {
    if (Object.hasOwn(dialogGuides, f.rule)) return dialogGuides[f.rule];
    if (f.rule === 'focus-indicator-lost')
      return [
        'Reach the control with Tab and Shift+Tab. Can you keep focus and operate it?',
        'Focus stays visible on the control or moves to an intended destination.',
        'Focus drops back to the page before you can operate the control.'
      ];
    if (f.rule?.includes('obscured'))
      return [
        'With the overlay open, use Tab and Shift+Tab. Can you see any part of the focused control?',
        'At least part remains visible.',
        'Page content hides the entire focused control.'
      ];
    if (f.check === 'focus')
      return [
        'Use Tab and Shift+Tab. Can you see where keyboard focus is?',
        'The focused control is identifiable.',
        'The focus indicator disappears.'
      ];
    if (f.rule === 'meta-refresh-no-exceptions')
      return [
        'For AAA, can users control the update or postpone the interruption?',
        'The page changes on request or the user can prevent the interruption.',
        'An automatic refresh interrupts the user without a way to control it.'
      ];
    if (f.check === 'target')
      return [
        'Measure each target and its spacing in CSS pixels. Does a size, spacing or exception provision apply?',
        'The target meets 24 × 24 CSS pixels, the spacing rule or an applicable exception.',
        'It misses both size and spacing requirements without an exception.'
      ];
    if (f.check === 'text' || f.check === 'graphic')
      return [
        'Identify the required visible text or cue and measure it against adjacent colours. Does it meet the applicable minimum?',
        'All required pairs meet the threshold.',
        'A required pair falls below the threshold.'
      ];
    if (f.check === 'field')
      return [
        'Inspect the accessible name and activate the visible label. Does it identify the right field?',
        'The name and label describe and identify this field.',
        'The label is missing, misleading or associated with another field.'
      ];
    if (f.check === 'table')
      return [
        'Navigate the table with a screen reader. Are the relevant headers and any sort direction announced?',
        'The announced relationships match the data.',
        'Required context is missing or incorrect.'
      ];
    return [
      f.verify ||
        'Inspect the reported element in its original state. Can you reproduce the suspected problem?',
      'The reported behaviour works for the affected users.',
      'You can reproduce the described barrier.'
    ];
  }
  function advice(f) {
    const c = f.contrast;
    const meta = checkMeta[f.check];
    const visual = f.rule?.includes('obscured');
    let example = examples[f.rule];
    if (f.rule === 'dialog-name')
      example =
        '<dialog aria-labelledby="dialog-title"><h2 id="dialog-title">Edit details</h2>…</dialog>';
    if (c?.suggestedForeground && f.check === 'text')
      example =
        'color: ' +
        c.foreground +
        ' → color: ' +
        c.suggestedForeground.color +
        ' on ' +
        c.background +
        ' (' +
        c.suggestedForeground.ratio +
        ':1)';
    if (f.check === 'tree' && f.fix?.includes('role="treeitem"'))
      example = '<li role="treeitem" aria-expanded="true">Branch <ul role="group">…</ul></li>';
    if (f.fix?.includes('role="option"'))
      example = '<li role="option" aria-selected="false">Choice</li>';
    const problem = (f.status === 'fail' && problems[f.rule]) || f.title || f.checkLabel;
    return {
      problem,
      example,
      impact:
        f.status === 'untested'
          ? 'This area still needs testing.'
          : f.rule?.startsWith('dialog-')
            ? ['dialog-name', 'dialog-modal'].includes(f.rule)
              ? 'Screen reader users may miss which task opened or whether the page behind it is available.'
              : 'Keyboard users may lose their place or be unable to leave the dialog.'
            : f.rule === 'focus-indicator-lost'
              ? 'Keyboard users can lose their place and may be unable to activate the control.'
              : visual
                ? 'Keyboard users may lose sight of the focused control.'
                : f.status === 'review'
                  ? (meta?.who || 'Users of assistive technology') +
                    ' may encounter a barrier. Confirm it before changing code.'
                  : meta?.why ||
                    'This can prevent people using assistive technology from operating the page.',
      ...(f.status === 'review' ? { guide: guided(f) } : {})
    };
  }
  const remedies = {
    '1.1.1':
      'Provide a meaningful equivalent for informative content. For charts, provide the same values or trends in text or a table. Hide decoration from assistive technology.',
    '1.2.1':
      'Supply a transcript for prerecorded audio or equivalent text or audio for silent video.',
    '1.2.2': 'Provide synchronised captions including meaningful sounds and speaker changes.',
    '1.2.3': 'Add a descriptive transcript or audio description for important visual information.',
    '1.2.4': 'Supply synchronised captions for the live programme.',
    '1.2.5': 'Add audio description for important visuals missing from the soundtrack.',
    '1.3.2': 'Put content in a meaningful reading order in the DOM.',
    '1.3.3': 'Identify the control by name in the instructions, alongside sensory cues.',
    '1.3.4': 'Support both portrait and landscape unless one orientation is essential.',
    '1.3.5': 'Use the correct autocomplete token on eligible personal information fields.',
    '1.4.1':
      'Add text, patterns or distinct shapes that communicate the same information without colour.',
    '1.4.2': 'Stop autoplay or provide a way to pause, stop or independently control the audio.',
    '1.4.4': 'Allow zoom and let text containers expand without clipping at 200%.',
    '1.4.5': 'Replace images of text with live styled text where possible.',
    '1.4.12': 'Remove fixed heights and clipping that hide text when spacing increases.',
    '1.4.13': 'Make additional content dismissible, hoverable and persistent while needed.',
    '2.1.4': 'Allow single-character shortcuts to be disabled, remapped or active only on focus.',
    '2.2.1': 'Remove the time limit or provide an accessible way to adjust or extend it.',
    '2.2.2': 'Provide controls to pause, stop or hide moving and auto-updating content.',
    '2.3.1': 'Remove the flashing effect or use a static alternative.',
    '2.4.1': 'Add a keyboard-accessible skip link to the main content.',
    '2.4.2': 'Set a title that identifies this page and its purpose.',
    '2.4.3': 'Align DOM order with the task and manage focus when opening and closing panels.',
    '2.4.4': 'Describe the destination in link text or its programmatically associated context.',
    '2.4.5': 'Provide another way to locate pages, such as search or a site map.',
    '2.4.6': 'Rewrite headings and labels to describe their topic or purpose.',
    '2.5.1': 'Provide a single-pointer alternative to multi-point or path-based gestures.',
    '2.5.2': 'Complete the action on release and allow the user to cancel or undo it.',
    '2.5.4': 'Offer an equivalent control and a way to disable motion activation.',
    '2.5.7': 'Provide a click or tap alternative such as Move up and Move down buttons.',
    '3.1.2': 'Mark passages that change language with the correct lang attribute.',
    '3.2.1': 'Keep focus changes from unexpectedly submitting forms or opening new contexts.',
    '3.2.2': 'Provide an explicit action or warn users before input changes the context.',
    '3.2.3': 'Keep repeated navigation in the same relative order.',
    '3.2.4': 'Identify components with the same function consistently across pages.',
    '3.2.6': 'Place repeated help options in a consistent relative order.',
    '3.3.1': 'Identify the affected field and explain its error in text.',
    '3.3.2': 'Provide visible labels and any required format or input instructions.',
    '3.3.3': 'Describe how to correct known errors where safe to do so.',
    '3.3.4': 'Allow the user to review, correct or reverse the submission.',
    '3.3.7':
      'Reuse previously entered information or make it available for selection where permitted.',
    '3.3.8':
      'Support password managers and paste, or supply an accessible authentication alternative.',
    '4.1.2':
      'Prefer native controls. Keep the accessible name, role and state in sync with the interface.'
  };
  function manualAdvice(m) {
    const [fix, verify, impact] = {
      '2.1.2': [
        'Provide a keyboard exit from the widget or dialog and return focus to a logical control.',
        'Enter with Tab, exit using the keyboard and continue to the next control.',
        'Keyboard users can get stuck.'
      ],
      '2.1.1': [
        'Use native controls or support the equivalent keyboard actions.',
        'Complete the recorded task using only the keyboard.',
        'People using a keyboard may be unable to finish.'
      ],
      '1.4.10': [
        'Allow containers to wrap and remove fixed widths that clip content.',
        'At 320 CSS pixels, complete the task without two-dimensional scrolling except where essential.',
        'People using zoom may lose content.'
      ],
      '2.4.11': [
        'Adjust sticky content or scroll padding so focus stays in view.',
        guided({ rule: 'obscured' })[0],
        'Keyboard users can lose their place.'
      ],
      '2.4.7': [
        'Provide a visible focus indicator for each keyboard control.',
        guided({ check: 'focus' })[0],
        'Keyboard users can lose their place.'
      ],
      '4.1.3': [
        'Expose the update in a suitable live region, such as role="status".',
        'Trigger the update with a screen reader. Confirm it is announced without moving focus.',
        'Screen reader users may miss the update.'
      ]
    }[m.criterion?.split(' ')[0]] || [
      m.fix ||
        remedies[m.criterion?.split(' ')[0]] ||
        'Correct the recorded barrier and check the linked success criterion.',
      m.verify || m.prompt || 'Repeat the recorded steps and confirm the observed barrier is gone.',
      'The tester encountered a barrier during ' + m.label + '.'
    ];
    return { fix, verify, impact };
  }
  function target(l) {
    return [
      l.label?.endsWith(l.selector) && l.selector
        ? l.label.slice(0, -l.selector.length).replace(/ → $/, '')
        : l.label,
      [...(l.framePath || []), ...(l.shadowPath || [l.frameSelector || l.selector])]
        .filter(Boolean)
        .join(' → ')
    ]
      .filter((v, i, a) => v && a.indexOf(v) === i)
      .join(' · ')
      .replace(/\s+/g, ' ');
  }
  // Keep all evidence IDs. Equal measurements suggest a common change, not a shared CSS source.
  function tickets(report) {
    const result = [],
      used = new Set(),
      groups = new Map();
    const byId = new Map(report.findings.map(f => [f.id, f]));
    function add(f, locations, detail) {
      const a = { ...advice(f), ...detail };
      const t = { ...f, ...a, locations, priority: priority(f, locations.length) };
      result.push(t);
      return t;
    }
    for (const component of report.components || [])
      for (const issue of component.issues) {
        const sources = issue.rules.map(r => byId.get(r.findingId)).filter(Boolean);
        if (!sources.length) continue;
        const ids = new Set(issue.rules.flatMap(r => r.locationIds));
        const locations = sources.flatMap(f =>
          f.locations.filter(l => {
            if (!ids.has(l.id) || used.has(l.id)) return false;
            used.add(l.id);
            return true;
          })
        );
        if (!locations.length) continue;
        const f = {
          ...sources[0],
          ...issue,
          criterion: [...new Set(sources.map(s => s.criterion))].join(', '),
          references: [
            ...new Map(sources.flatMap(s => s.references || []).map(r => [r.url, r])).values()
          ]
        };
        add(f, locations, {
          problem: [component.name, component.role, issue.problem].filter(Boolean).join(' · '),
          impact: issue.impact
        });
      }
    for (const f of report.findings) {
      if (!['fail', 'review', 'untested'].includes(f.status)) continue;
      const locations = (f.locations || []).filter(l => !used.has(l.id));
      if (!locations.length && f.locations?.length) continue;
      if (f.status === 'untested') {
        const key = JSON.stringify(['untested', f.title, locations.map(target)]);
        const same = groups.get(key);
        if (same) {
          same.checks.push(f.checkLabel);
          same.criterion = [...new Set([...same.criterion.split(', '), f.criterion])].join(', ');
        } else groups.set(key, add(f, locations, { checks: [f.checkLabel] }));
        continue;
      }
      const c = f.contrast;
      const sharedReview =
        f.status === 'review' && ['text', 'graphic'].includes(f.check) && f.evidence;
      const key = JSON.stringify([
        f.check,
        f.rule,
        f.status,
        f.criterion,
        f.fix,
        f.verify,
        c?.foreground && c.background
          ? [c.foreground, c.background, c.required]
          : [sharedReview ? '' : f.title, f.evidence]
      ]);
      const t = groups.get(key);
      if (t) {
        t.locations.push(...locations);
        t.priority = priority(t, t.locations.length);
        if (t.title !== f.title)
          t.problem =
            f.checkLabel +
            (c?.foreground && c.background
              ? ' · ' + c.foreground + ' on ' + c.background
              : ' · check repeated controls');
      } else groups.set(key, add(f, locations));
    }
    for (const m of report.manual || [])
      if (m.status === 'fail')
        add({ ...m, check: 'manual', title: m.label }, [], {
          ...manualAdvice(m),
          problem: m.label
        });
    return result.sort(
      (a, b) =>
        Object.keys(headings).indexOf(a.priority) - Object.keys(headings).indexOf(b.priority) ||
        b.locations.length - a.locations.length
    );
  }
  function describe(t, all = false) {
    const c = t.contrast,
      loc = t.locations[0];
    const lines = [headings[t.priority] + ' · ' + t.problem, t.criterion, t.impact];
    if (t.status === 'untested')
      return [
        t.problem,
        ...t.locations.map(target),
        'Checks affected (' + t.checks.length + '): ' + t.checks.join(', ')
      ].join('\n');
    if (t.check === 'field' && t.evidence) lines.push(t.evidence.split(' Element does not')[0]);
    if (t.check === 'label-name' && t.evidence) lines.push(t.evidence);
    if (t.note) lines.push('Observed: ' + t.note);
    if (t.steps) lines.push('Reproduce: ' + t.steps);
    if (t.locations.length) {
      lines.push(
        'Where (' + t.locations.length + ' evidence locations)',
        ...t.locations
          .slice(0, all ? undefined : 2)
          .map(l => (l.evidence ? target(l) + '\n  ' + l.evidence : target(l)))
      );
      if (!all && t.locations.length > 2)
        lines.push('And ' + (t.locations.length - 2) + ' more in the detailed report.');
      if (t.locations.length > 1 && !t.rules)
        lines.push('Check for a shared style or template before editing individual elements.');
    }
    if (c?.ratio !== undefined && c.required)
      lines.push('Measured ' + c.ratio + ':1. Required ' + c.required + ':1.');
    if (loc?.html) lines.push('Observed opening tag: ' + loc.html);
    if (t.status === 'review' && t.evidence && ['text', 'graphic'].includes(t.check))
      lines.push(t.evidence);
    if (t.guide) lines.push(t.guide[0], 'Pass if: ' + t.guide[1], 'Fail if: ' + t.guide[2]);
    if (t.fix)
      lines.push(
        (t.status === 'review' && !/^If /i.test(t.fix) ? 'If confirmed: ' : 'Fix: ') + t.fix
      );
    if (t.example) lines.push('Example only, adapt to the intended behaviour: ' + t.example);
    if (t.verify && !t.guide?.includes(t.verify)) lines.push('Verify: ' + t.verify);
    for (const l of t.locations)
      if (l.review)
        lines.push('Tester · ' + target(l) + ' · ' + l.review.status + ' · ' + l.review.note);
    if (all) for (const ref of t.references || []) lines.push(ref.url);
    return lines.filter(Boolean).join('\n');
  }
  function developer(report, all = false, jira = false) {
    const items = tickets(report);
    const lines = [
      report.title,
      report.url,
      report.pageState,
      report.filter?.description,
      report.scope,
      report.checks?.some(c => c.restored) &&
        'Includes earlier evidence saved before the page reloaded. Rerun these checks before relying on them.',
      all &&
        report.checks?.length &&
        'Reproduce: Open the URL above, restore the recorded page state and run ' +
          [...new Set(report.checks.map(c => c.label))].join(', ') +
          '.',
      items.length +
        ' developer tasks · ' +
        items.filter(t => t.status === 'fail').length +
        ' to fix · ' +
        items.filter(t => t.status === 'review').length +
        ' to review · ' +
        items.filter(t => t.status === 'untested').length +
        ' untested'
    ];
    if (jira && items.length) lines.unshift('Summary: ' + items[0].problem, 'Description');
    if (report.comparison?.length) {
      const counts = new Map();
      for (const r of report.comparison) counts.set(r.outcome, 1 + (counts.get(r.outcome) || 0));
      lines.push('Retest · ' + [...counts].map(([label, n]) => label + ' ' + n).join(' · '));
    }
    const body = [lines.filter(Boolean).join('\n'), ...items.map(t => describe(t, all))];
    const references = new Map(
      items.flatMap(t => (t.references || []).map(r => [r.criterion, r.url]))
    );
    if (!all && references.size)
      body.push(
        'WCAG guidance\n' + [...references].map(([key, url]) => key + ' ' + url).join('\n')
      );
    return body.join('\n\n');
  }
  function comparisonLines(rows) {
    return rows.map(r =>
      [r.outcome, r.title, r.label, r.before && 'Before ' + r.before, r.after && 'Now ' + r.after]
        .filter(Boolean)
        .join(' · ')
    );
  }
  const api = { checkMeta, advice, priority, manualAdvice, tickets, developer, comparisonLines };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.wcagUi.tickets = api;
})();
