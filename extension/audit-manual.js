(() => {
  'use strict';

  // Each entry records a verdict for one criterion. Listed in WCAG order.
  const checks = [
    [
      'alt-text',
      'Text alternatives',
      '1.1.1 A',
      'Check each informative image, icon and image button. Does its text alternative serve the same purpose? Are decorative images ignored by assistive technology?'
    ],
    [
      'chart-alternative',
      'Chart or map information without sight',
      '1.1.1 A',
      'Choose a meaningful task, such as reading a value or comparing a trend with the current filters. Use a screen reader, description or equivalent data view. Record the task, answer and source, and compare them with the graphic.'
    ],
    [
      'media-alternative',
      'Audio-only and video-only alternatives',
      '1.2.1 A',
      'For prerecorded audio-only content, is there a transcript? For prerecorded video-only content, is there a transcript or an audio track that presents the same information? Mark Not applicable if the page has neither.'
    ],
    [
      'captions',
      'Captions (prerecorded)',
      '1.2.2 A',
      'Play each prerecorded video that has audio. Do synchronised captions cover all speech and meaningful sounds?'
    ],
    [
      'description-or-alternative',
      'Audio description or media alternative',
      '1.2.3 A',
      'For prerecorded video with audio, is there audio description or a full text alternative that includes the visual information needed to follow it?'
    ],
    [
      'live-captions',
      'Captions (live)',
      '1.2.4 AA',
      'For live video or audio with video, are captions provided in real time? Mark Not applicable if there is no live media.'
    ],
    [
      'audio-description',
      'Audio description (prerecorded)',
      '1.2.5 AA',
      'For prerecorded video, is important visual information that the dialogue does not convey available through audio description?'
    ],
    [
      'sequence',
      'Meaningful sequence',
      '1.3.2 A',
      'Read the page with a screen reader, or with page styles turned off. Where the order of content affects its meaning, is the reading order correct?'
    ],
    [
      'sensory',
      'Sensory characteristics',
      '1.3.3 A',
      'Review the instructions. Record a failure if any rely only on shape, colour, size, visual location, orientation or sound, such as “select the round button” or “see the panel on the right”.'
    ],
    [
      'orientation',
      'Orientation',
      '1.3.4 AA',
      'Switch the device or viewport between portrait and landscape. Does the content work in both, unless a particular orientation is essential?'
    ],
    [
      'input-purpose',
      'Input purpose',
      '1.3.5 AA',
      'For fields that collect information about the user, such as name, email, phone or address, does each field have the matching autocomplete value?'
    ],
    [
      'colour',
      'Use of colour',
      '1.4.1 A',
      'Look for information shown by colour, such as errors, required fields, statuses, selected items or links. Record a failure if colour is the only cue and there is no text, symbol, pattern or other visual difference.'
    ],
    [
      'chart-colour',
      'Chart or map without colour alone',
      '1.4.1 A',
      'Choose two series, categories or regions. Identify each using a visible cue such as a label, symbol, pattern or labelled alternative view. Record which items you compared and the cue available for each.'
    ],
    [
      'audio-control',
      'Audio control',
      '1.4.2 A',
      'Record a failure if audio plays automatically for more than 3 seconds without a way to pause or stop it, or to set its volume separately from the system volume.'
    ],
    [
      'resize',
      'Resize text',
      '1.4.4 AA',
      'Enlarge text to 200%. Check that information and controls remain available and usable. Restore the original setting afterwards.'
    ],
    [
      'images-of-text',
      'Images of text',
      '1.4.5 AA',
      'Look for text presented as an image, including in banners and buttons. Record a failure for any image of text that could be real text, unless the presentation is essential, such as a logo.'
    ],
    [
      'reflow',
      'Reflow',
      '1.4.10 AA',
      'For vertically scrolling content, test at a width of 320 CSS pixels. For horizontally scrolling content, test at a height of 256 CSS pixels. Can you read and operate the page without scrolling in both directions, except for content that needs a two-dimensional layout?'
    ],
    [
      'spacing',
      'Text spacing',
      '1.4.12 AA',
      'Apply the four WCAG spacing settings, hide the panel and read and operate the page. Inspect newly clipped text or overlapping controls. Record any lost words or action. Reopen the extension and restore the original spacing.'
    ],
    [
      'hover-content',
      'Content on hover or focus',
      '1.4.13 AA',
      'Hover over and focus controls that show tooltips, menus or popups. Can you dismiss the extra content without moving the pointer or focus, such as with Escape? Can you move the pointer over it without it disappearing? Does it stay until you dismiss it or move away?'
    ],
    [
      'keyboard',
      'Keyboard operation',
      '2.1.1 A',
      'Set the mouse aside. Use the keyboard to reach and operate each control and finish the task. Can you perform every action?'
    ],
    [
      'trap',
      'Keyboard trap',
      '2.1.2 A',
      'Enter each widget or dialog using the keyboard. Can you leave it, closing the dialog if necessary, and continue using the page?'
    ],
    [
      'shortcuts',
      'Character key shortcuts',
      '2.1.4 A',
      'With focus outside text fields, press single letter, number and punctuation keys. Record a failure if one triggers an action and the shortcut cannot be turned off or remapped, and does not work only while its control has focus.'
    ],
    [
      'time-limits',
      'Timing adjustable',
      '2.2.1 A',
      'Look for time limits, such as session timeouts or timed steps. Unless the limit is real-time or essential, can the user turn it off or adjust it, or are they warned before it expires and given at least 20 seconds to extend it with a simple action?'
    ],
    [
      'pause',
      'Pause, stop, hide',
      '2.2.2 A',
      'Look for content that moves, blinks, scrolls or updates automatically, such as carousels, animations or live feeds. If it starts automatically, lasts more than 5 seconds and appears alongside other content, can the user pause, stop or hide it?'
    ],
    [
      'flashes',
      'Three flashes',
      '2.3.1 A',
      'Record a failure if anything flashes more than three times in any one-second period, unless the flashes are below the general and red flash thresholds.'
    ],
    [
      'bypass',
      'Bypass blocks',
      '2.4.1 A',
      'From the top of the page, can a keyboard user skip repeated blocks such as navigation? Check that any skip link moves focus to the main content.'
    ],
    [
      'page-title',
      'Page title',
      '2.4.2 A',
      'Read the page title. Does it describe the topic or purpose of this page?'
    ],
    [
      'order',
      'Focus order',
      '2.4.3 A',
      'Follow the task using Tab and Shift+Tab, including opening and closing dialogs. Does focus move in an order that preserves meaning and operation?'
    ],
    [
      'link-purpose',
      'Link purpose in context',
      '2.4.4 A',
      'Read each link’s text together with its sentence, paragraph, list item or table cell. Can you tell where the link goes or what it does?'
    ],
    [
      'multiple-ways',
      'Multiple ways',
      '2.4.5 AA',
      'Is there more than one way to reach this page within the site, such as navigation, search, a site map or related links? Mark Not applicable if the page is a step in a process.'
    ],
    [
      'headings-labels',
      'Headings and labels',
      '2.4.6 AA',
      'Read the headings and form labels. Does each describe its topic or purpose?'
    ],
    [
      'visible',
      'Focus visibility',
      '2.4.7 AA',
      'Navigate through the page with the keyboard. Can you see which control has focus at every step?'
    ],
    [
      'obscured',
      'Focus obscured',
      '2.4.11 AA',
      'Tab through the page with banners, headers and footers in place. Does any focused control become completely hidden by page content? Record a failure if it does.'
    ],
    [
      'gestures',
      'Pointer gestures',
      '2.5.1 A',
      'Find actions that use multipoint or path-based gestures, such as pinching or swiping. Can each also be done with a single pointer without a path, such as a tap or click?'
    ],
    [
      'pointer-cancel',
      'Pointer cancellation',
      '2.5.2 A',
      'Press each control and move the pointer away before releasing. Record a failure if an action completes on press and cannot be aborted or undone.'
    ],
    [
      'motion',
      'Motion actuation',
      '2.5.4 A',
      'Look for actions triggered by shaking or tilting the device. Can each also be done through a control, and can the response to motion be turned off? Mark Not applicable if there are none.'
    ],
    [
      'dragging',
      'Dragging movements',
      '2.5.7 AA',
      'Find actions that use dragging, such as sliders, sortable lists or maps. Can each also be done with a single pointer without dragging, such as by tapping or clicking?'
    ],
    [
      'parts-language',
      'Language of parts',
      '3.1.2 AA',
      'Find passages in another language. Is each marked with the correct lang attribute? Proper names, technical terms and words absorbed into the surrounding language are exempt.'
    ],
    [
      'on-focus',
      'On focus',
      '3.2.1 A',
      'Tab through each control. Record a failure if moving focus alone changes the context, such as opening a window, submitting a form or moving focus elsewhere.'
    ],
    [
      'on-input',
      'On input',
      '3.2.2 A',
      'Change each field, checkbox and selection without pressing a submit button. Record a failure if a change of context follows without the user being told beforehand.'
    ],
    [
      'consistent-navigation',
      'Consistent navigation',
      '3.2.3 AA',
      'Compare this page with other pages in the same set. Does repeated navigation appear in the same relative order?'
    ],
    [
      'consistent-identification',
      'Consistent identification',
      '3.2.4 AA',
      'Compare components that have the same function across pages, such as search or download. Are they identified consistently?'
    ],
    [
      'consistent-help',
      'Consistent help',
      '3.2.6 A',
      'If the page offers help, such as contact details, a contact form or chat, does it appear in the same relative order as on other pages in the set?'
    ],
    [
      'error-identification',
      'Error identification',
      '3.3.1 A',
      'Submit missing or invalid information in a test form. Is each field in error identified, and the error described in text?'
    ],
    [
      'instructions',
      'Labels or instructions',
      '3.3.2 A',
      'Review each field. Does it have a visible label or instructions, including any required format and whether it is required?'
    ],
    [
      'error-suggestion',
      'Error suggestion',
      '3.3.3 AA',
      'Submit invalid information whose correction is known, such as a date in the wrong format. Does the page suggest the correction in text, unless that would compromise security or purpose?'
    ],
    [
      'error-prevention',
      'Error prevention',
      '3.3.4 AA',
      'For submissions that make legal commitments or financial transactions, change or delete user data, or submit test answers: can the user reverse the submission, correct errors after a check, or review and confirm before it is final?'
    ],
    [
      'redundant-entry',
      'Redundant entry',
      '3.3.7 A',
      'Go through a multi-step process. Is information you already entered in this process filled in for you or available to select, unless re-entry is essential, needed for security or no longer valid?'
    ],
    [
      'authentication',
      'Accessible authentication',
      '3.3.8 AA',
      'Sign in and complete any verification. Record a failure if a step requires remembering, transcribing or solving something, such as a puzzle, without an alternative or help. Password fields should accept paste and password managers.'
    ],
    [
      'custom-controls',
      'Custom controls with a screen reader',
      '4.1.2 A',
      'With a screen reader, reach each custom control. Are its name, role and current state announced, and is a change of state announced?'
    ],
    [
      'status',
      'Screen reader status messages',
      '4.1.3 AA',
      'With a screen reader running, trigger an update such as search results or a save confirmation. When focus stays in place, does the screen reader announce the status?'
    ]
  ].map(([id, label, criterion, prompt]) => ({ id, label, criterion, prompt }));

  const principles = { 1: 'Perceivable', 2: 'Operable', 3: 'Understandable', 4: 'Robust' };
  const verdicts = { pass: 'Pass', fail: 'Fail', na: 'Not applicable', untested: 'Not tested' };
  const sessions = new WeakMap();

  function entries(state) {
    if (!state) return [];
    return checks.map(({ id, label, criterion, prompt }) => {
      const answer = state.answers?.[id] || {};
      return {
        id,
        label,
        criterion,
        ...(answer.status === 'fail' ? { prompt } : {}),
        status: Object.hasOwn(verdicts, answer.status) ? answer.status : 'untested',
        note: answer.note || '',
        steps: answer.steps || '',
        evidence: answer.evidence || '',
        time: answer.time || ''
      };
    });
  }

  function node(tag, text, parent) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (parent) parent.append(element);
    return element;
  }

  async function mount(container, { load, save, hide, tool }) {
    const previous = sessions.get(container);
    const session = { pending: previous?.pending || Promise.resolve() };
    sessions.set(container, session);
    const current = () => sessions.get(container) === session;
    // A failed earlier save already showed its own alert; only wait for it to settle.
    await session.pending.catch(() => {});
    if (!current()) return;
    let stored;
    try {
      stored = await load();
    } catch {
      if (current())
        container.textContent =
          'Manual checks could not be loaded. Reopen the extension on the page to try again.';
      return;
    }
    if (!current()) return;

    const state = {
      selected: checks.filter(check => stored?.selected?.includes(check.id)).map(check => check.id),
      open: Array.isArray(stored?.open) ? stored.open : [],
      cursor: stored?.cursor || '',
      view: stored?.view || 'choose',
      answers: stored?.answers || {},
      drafts: stored?.drafts || {}
    };
    if (!state.selected.includes(state.cursor)) state.cursor = state.selected[0] || '';
    if (!state.cursor || !['check', 'summary'].includes(state.view)) state.view = 'choose';

    const content = node('div');
    content.className = 'manual-content';
    const alert = node('p');
    alert.setAttribute('role', 'alert');
    container.replaceChildren(content, alert);

    function persist() {
      const snapshot = structuredClone(state);
      session.pending = session.pending.catch(() => {}).then(() => save(snapshot));
      session.pending.then(
        () => {
          if (current()) alert.textContent = '';
        },
        () => {
          if (current())
            alert.textContent =
              'Your changes could not be saved. Check that the original page is still open and try again.';
        }
      );
      return session.pending;
    }

    function button(parent, label, action, primary = false) {
      const control = node('button', label, parent);
      control.type = 'button';
      control.className = primary ? 'manual-control primary' : 'manual-control';
      control.addEventListener('click', action);
      return control;
    }

    function go(view, cursor) {
      state.view = view;
      if (cursor) state.cursor = cursor;
      persist();
      render(true);
    }

    function heading(title, focus) {
      const h = node('h2', title, content);
      h.tabIndex = -1;
      if (focus) h.focus();
    }

    // The checklist is long, so each principle is a collapsible group that shows
    // how many of its checks are selected and can be selected or cleared at once.
    function choose(focus) {
      heading('Select manual checks', focus);
      const boxes = new Map();
      const counts = [];
      const bulk = node('div', '', content);
      bulk.className = 'manual-actions';
      const everything = button(bulk, '', () => {
        const all = state.selected.length < checks.length;
        state.selected = all ? checks.map(check => check.id) : [];
        sync();
        persist();
      });
      const list = node('fieldset', '', content);
      list.className = 'manual-choices';
      node('legend', 'Checks to run', list);
      for (const principle of Object.values(principles)) {
        const members = checks.filter(check => principles[check.criterion[0]] === principle);
        const group = node('details', '', list);
        group.open = state.open.includes(principle);
        group.addEventListener('toggle', () => {
          state.open = state.open.filter(name => name !== principle);
          if (group.open) state.open.push(principle);
          persist();
        });
        const summary = node('summary', '', group);
        const fieldset = node('fieldset', '', group);
        node('legend', principle, fieldset);
        const toggle = button(fieldset, '', () => {
          const ids = members.map(check => check.id);
          const all = !ids.every(id => state.selected.includes(id));
          state.selected = state.selected.filter(id => !ids.includes(id));
          if (all) state.selected.push(...ids);
          sync();
          persist();
        });
        counts.push(() => {
          const chosen = members.filter(check => state.selected.includes(check.id)).length;
          summary.textContent = principle + ' · ' + chosen + ' of ' + members.length + ' selected';
          toggle.textContent =
            chosen === members.length ? 'Clear ' + principle : 'Select all ' + principle;
        });
        for (const check of members) {
          const row = node('div', '', fieldset);
          const label = node('label', '', row);
          const box = node('input', '', label);
          box.type = 'checkbox';
          boxes.set(check.id, box);
          label.append(' ' + check.label + ' · ' + check.criterion);
          box.addEventListener('change', () => {
            if (box.checked) state.selected.push(check.id);
            else state.selected = state.selected.filter(id => id !== check.id);
            sync();
            persist();
          });
        }
      }
      // Kept in view at the bottom of the popup while the list scrolls.
      const footer = node('div', '', content);
      footer.className = 'manual-start';
      const start = button(
        footer,
        '',
        () => {
          const first = checks.find(check => state.selected.includes(check.id));
          if (first) go('check', first.id);
        },
        true
      );
      function sync() {
        // Keep the selection in checklist order, so the questions follow WCAG order.
        state.selected = checks.map(c => c.id).filter(id => state.selected.includes(id));
        for (const [id, box] of boxes) box.checked = state.selected.includes(id);
        for (const update of counts) update();
        everything.textContent =
          state.selected.length < checks.length
            ? 'Select all ' + checks.length + ' checks'
            : 'Clear selection';
        start.textContent = 'Start selected (' + state.selected.length + ')';
        start.disabled = !state.selected.length;
      }
      sync();
    }

    function question(focus) {
      const selected = checks.filter(check => state.selected.includes(check.id));
      const index = selected.findIndex(check => check.id === state.cursor);
      const check = selected[index];
      heading(index + 1 + ' of ' + selected.length + ' · ' + check.label, focus);
      node('p', 'WCAG ' + check.criterion, content);
      node('p', check.prompt, content);
      node('p', 'Reopen the extension on this page to resume.', content);
      const hideControl = button(content, 'Hide panel to test', async () => {
        hideControl.disabled = true;
        try {
          await persist();
          if (current()) await hide();
        } catch {
          if (current() && !alert.textContent)
            alert.textContent =
              'Could not hide the panel. You can reopen the extension on this page to resume.';
        } finally {
          hideControl.disabled = false;
        }
      });

      const draft = (state.drafts[check.id] ||= { ...state.answers[check.id] });
      const guidedTools = {
        spacing: ['Apply WCAG text spacing', 'spacing'],
        reflow: ['Check horizontal overflow', 'reflow'],
        'chart-alternative': ['Find possible alternatives', 'alternatives'],
        'chart-colour': ['Find possible alternatives', 'alternatives']
      };
      if (tool && Object.hasOwn(guidedTools, check.id)) {
        const [buttonLabel, action] = guidedTools[check.id];
        const control = button(content, buttonLabel, async () => {
          control.disabled = true;
          try {
            const evidence = await tool(action);
            if (!current()) return;
            draft.evidence = evidence;
            output.textContent = evidence;
            await persist();
          } catch {
            if (current())
              output.textContent =
                'Could not inspect this document. Reopen the extension and try again.';
          } finally {
            control.disabled = false;
          }
        });
        const output = node('p', draft.evidence || '', content);
        output.style.whiteSpace = 'pre-line';
        output.setAttribute('role', 'status');
      }
      const group = node('fieldset', '', content);
      node('legend', 'Test result', group);
      for (const value of ['pass', 'fail', 'na']) {
        const label = node('label', '', group);
        const radio = node('input', '', label);
        radio.type = 'radio';
        radio.name = 'manual-test-result';
        radio.value = value;
        radio.checked = draft.status === value;
        label.append(' ' + verdicts[value]);
        radio.addEventListener('change', () => {
          draft.status = value;
          next.disabled = false;
          persist();
        });
      }
      function textField(title, key) {
        const label = node('label', title, content);
        label.className = 'manual-field';
        const field = node('textarea', '', label);
        field.rows = 2;
        field.value = draft[key] || '';
        field.addEventListener('input', () => {
          draft[key] = field.value;
          persist();
        });
      }
      textField('Page state and steps to reproduce (optional)', 'steps');
      textField('Observed result or notes (optional)', 'note');

      const actions = node('div', '', content);
      actions.className = 'manual-actions';
      const advance = () => {
        const nextCheck = selected[index + 1];
        go(nextCheck ? 'check' : 'summary', nextCheck?.id);
      };
      const next = button(
        actions,
        index === selected.length - 1 ? 'Save and finish' : 'Save and next',
        () => {
          if (!draft.status) return;
          state.answers[check.id] = { ...draft, time: new Date().toISOString() };
          delete state.drafts[check.id];
          advance();
        },
        true
      );
      next.disabled = !draft.status;
      button(actions, 'Skip for now', advance);
      button(actions, 'Change selection', () => go('choose'));
    }

    function summary(focus) {
      heading('Manual check results', focus);
      const list = node('ul', '', content);
      for (const item of entries(state).filter(item => state.selected.includes(item.id))) {
        const row = node('li', '', list);
        button(row, item.label + ' · ' + verdicts[item.status], () => go('check', item.id));
      }
      button(content, 'Choose manual checks', () => go('choose'));
    }

    function render(focus) {
      content.replaceChildren();
      if (state.view === 'check') question(focus);
      else if (state.view === 'summary') summary(focus);
      else choose(focus);
    }
    render(false);
  }

  // Resolves once every queued save for this checklist has finished, so a caller
  // such as Open results reads the page state after the last answer was recorded.
  function settled(container) {
    return (sessions.get(container)?.pending || Promise.resolve()).catch(() => {});
  }

  globalThis.wcagManual = { mount, entries, settled };
})();
