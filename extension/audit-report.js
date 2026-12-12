// Plain-text developer report for one page state. No DOM state beyond locator checks.
(() => {
  const { uniqueMatch, target, markerTarget, locatorPaths, openingTag, viewportRect } =
    globalThis.wcagUi.dom;
  const components = globalThis.wcagUi.components;
  const statusNames = {
    fail: 'Confirmed failures',
    review: 'Needs review',
    untested: 'Not tested'
  };
  const extraStatusNames = {
    pass: 'Passing observations',
    exempt: 'Exempt observations'
  };

  // WCAG 2.2 Level A and AA success criteria (4.1.1 was removed in 2.2).
  const criteria = (
    '1.1.1 1.2.1 1.2.2 1.2.3 1.2.4 1.2.5 1.3.1 1.3.2 1.3.3 1.3.4 1.3.5 1.4.1 1.4.2 1.4.3 ' +
    '1.4.4 1.4.5 1.4.10 1.4.11 1.4.12 1.4.13 2.1.1 2.1.2 2.1.4 2.2.1 2.2.2 2.3.1 2.4.1 2.4.2 ' +
    '2.4.3 2.4.4 2.4.5 2.4.6 2.4.7 2.4.11 2.5.1 2.5.2 2.5.3 2.5.4 2.5.7 2.5.8 3.1.1 3.1.2 ' +
    '3.2.1 3.2.2 3.2.3 3.2.4 3.2.6 3.3.1 3.3.2 3.3.3 3.3.4 3.3.7 3.3.8 4.1.2 4.1.3'
  ).split(' ');
  // AAA text contrast uses stricter thresholds, so it also tests the AA criterion.
  const implied = { '1.4.6': '1.4.3' };
  const numbers = text =>
    (String(text || '').match(/\d\.\d\.\d+/g) || []).flatMap(n =>
      implied[n] ? [n, implied[n]] : [n]
    );
  // WCAG 2.2 Understanding pages for every criterion the checks can name.
  const referencePages = {
    '1.1.1': 'non-text-content',
    '1.2.1': 'audio-only-and-video-only-prerecorded',
    '1.2.2': 'captions-prerecorded',
    '1.2.3': 'audio-description-or-media-alternative-prerecorded',
    '1.2.4': 'captions-live',
    '1.2.5': 'audio-description-prerecorded',
    '1.3.1': 'info-and-relationships',
    '1.3.2': 'meaningful-sequence',
    '1.3.3': 'sensory-characteristics',
    '1.3.4': 'orientation',
    '1.3.5': 'identify-input-purpose',
    '1.4.1': 'use-of-color',
    '1.4.2': 'audio-control',
    '1.4.3': 'contrast-minimum',
    '1.4.4': 'resize-text',
    '1.4.5': 'images-of-text',
    '1.4.6': 'contrast-enhanced',
    '1.4.10': 'reflow',
    '1.4.11': 'non-text-contrast',
    '1.4.12': 'text-spacing',
    '1.4.13': 'content-on-hover-or-focus',
    '2.1.1': 'keyboard',
    '2.1.2': 'no-keyboard-trap',
    '2.1.4': 'character-key-shortcuts',
    '2.2.1': 'timing-adjustable',
    '2.2.2': 'pause-stop-hide',
    '2.2.4': 'interruptions',
    '2.3.1': 'three-flashes-or-below-threshold',
    '2.4.1': 'bypass-blocks',
    '2.4.2': 'page-titled',
    '2.4.3': 'focus-order',
    '2.4.4': 'link-purpose-in-context',
    '2.4.5': 'multiple-ways',
    '2.4.6': 'headings-and-labels',
    '2.4.7': 'focus-visible',
    '2.4.11': 'focus-not-obscured-minimum',
    '2.5.1': 'pointer-gestures',
    '2.5.2': 'pointer-cancellation',
    '2.5.3': 'label-in-name',
    '2.5.4': 'motion-actuation',
    '2.5.7': 'dragging-movements',
    '2.5.8': 'target-size-minimum',
    '3.1.1': 'language-of-page',
    '3.1.2': 'language-of-parts',
    '3.2.1': 'on-focus',
    '3.2.2': 'on-input',
    '3.2.3': 'consistent-navigation',
    '3.2.4': 'consistent-identification',
    '3.2.5': 'change-on-request',
    '3.2.6': 'consistent-help',
    '3.3.1': 'error-identification',
    '3.3.2': 'labels-or-instructions',
    '3.3.3': 'error-suggestion',
    '3.3.4': 'error-prevention-legal-financial-data',
    '3.3.7': 'redundant-entry',
    '3.3.8': 'accessible-authentication-minimum',
    '4.1.1': 'parsing',
    '4.1.2': 'name-role-value',
    '4.1.3': 'status-messages'
  };
  function references(finding) {
    if (!finding.fix && !finding.verify) return [];
    return (finding.criterion?.match(/\d\.\d\.\d+/g) || [])
      .filter(criterion => referencePages[criterion])
      .map(criterion => ({
        criterion,
        url: 'https://www.w3.org/WAI/WCAG22/Understanding/' + referencePages[criterion] + '.html'
      }));
  }
  function verification(check, finding) {
    return (
      finding.verify || `Run ${check.label} again in the same page state and inspect each location.`
    );
  }

  // Which criteria this report's evidence touches. A check counts as run only
  // when it finished: one with only Not tested findings gives no evidence, and
  // one with some (such as a skipped frame) is listed as partly run. A
  // criterion counts as manual only when the tester recorded a verdict for it.
  // How completely an automatic check ran: a check with only Not tested
  // findings failed, and one with some (such as a skipped frame) ran partly.
  function runStatus(check) {
    if (check.originalRun) return check.originalRun;
    const findings = check.findings || [];
    const untested = findings.filter(f => f.status === 'untested').length;
    return !untested ? 'complete' : untested === findings.length ? 'failed' : 'partial';
  }
  function coverageSets(state) {
    if (state.scanCoverage) return state.scanCoverage;
    const complete = new Set();
    const partial = new Set();
    for (const check of state.checks || []) {
      const status = runStatus(check);
      if (status === 'failed') continue;
      for (const n of numbers(check.criterion)) (status === 'partial' ? partial : complete).add(n);
    }
    const manual = new Set(
      (state.manual || [])
        .filter(result => ['pass', 'fail', 'na', 'not applicable'].includes(manualStatus(result)))
        .flatMap(result => numbers(result.criterion))
    );
    return {
      automatic: criteria.filter(c => complete.has(c)),
      partial: criteria.filter(c => partial.has(c) && !complete.has(c)),
      manual: criteria.filter(c => manual.has(c)),
      noEvidence: criteria.filter(c => !complete.has(c) && !partial.has(c) && !manual.has(c))
    };
  }
  function coverage(state) {
    const sets = coverageSets(state);
    const list = items => (items.length ? items.join(', ') : 'none');
    const count = items => `${items.length} of ${criteria.length}`;
    return [
      `Automatic checks run (${count(sets.automatic)}): ${list(sets.automatic)}`,
      ...(sets.partial.length
        ? [
            `Automatic checks partly run (${count(sets.partial)}): ${list(sets.partial)}. See the Not tested findings.`
          ]
        : []),
      `Manual verdicts recorded (${count(sets.manual)}): ${list(sets.manual)}`,
      `No evidence in this report (${count(sets.noEvidence)}): ${list(sets.noEvidence)}`,
      conformanceNote
    ];
  }
  const conformanceNote =
    'Automatic checks find some failures of a criterion; a criterion without a failure still needs human review. This report is not a conformance statement.';

  function verifiedSelector(finding) {
    const original = finding.element;
    const scope = original?.getRootNode() || document;
    const match = uniqueMatch(finding.selector, scope, finding.expect);
    if (!match || (original && original !== match)) return '';
    // Frame/shadow selectors are local to a particular root. Print the selector
    // only if it can be resolved in the same document context a developer sees.
    return scope === document ? finding.selector : '';
  }

  function manualStatus(result) {
    return String(result.status || 'Not tested')
      .toLowerCase()
      .replace(/[_-]/g, ' ');
  }

  // Group the work to verify, never infer one location's verdict from another.
  // Evidence includes the type of paint, threshold and reason for review.
  function contrastReview(check, finding) {
    if (
      finding.status !== 'review' ||
      !['text', 'graphic'].includes(check.id) ||
      !finding.evidence?.includes(' · Expected: ') ||
      finding.contrast?.foreground
    )
      return;
    const [part, expected, reason] = finding.evidence.split(' · ');
    if (!reason) return;
    const threshold = expected.match(/\d+(?:\.\d+)?:1/)?.[0];
    const action = reason.startsWith('Another painted layer')
      ? 'check overlapping layers'
      : reason.startsWith('Unresolved foreground') || reason.startsWith('The adjacent background')
        ? 'sample the background'
        : 'verify contrast';
    const text =
      check.id === 'text' &&
      ['Paragraph', 'Label', 'Heading', 'Caption', 'Text', 'Generated text'].includes(part) &&
      (reason.startsWith('Another painted layer') || reason.startsWith('Unresolved foreground'));
    const mixedImage =
      check.id === 'graphic' &&
      ['Image icon', 'CSS image'].includes(part) &&
      reason.startsWith('Current decoded range against ') &&
      threshold;
    const type = text ? 'Text' : part;
    const title = type + ' — ' + action + (threshold ? ' (' + threshold + ')' : '');
    // An image's pixel range includes antialiased edges. It is evidence for
    // that occurrence, never a shared measurement or a pass/fail verdict.
    const summary = mixedImage
      ? type +
        ' · ' +
        expected +
        ' · Check which adjacent colours define each meaningful shape. Pixel ranges include softened edges and are listed by location.'
      : text
        ? type + finding.evidence.slice(part.length)
        : finding.evidence;
    return { title, summary };
  }

  function collect(state, includePass = false) {
    const groups = new Map();
    for (const check of state.checks || []) {
      for (const finding of check.findings || []) {
        // The panel also lists passes and exemptions; the report counts them in scan details.
        const listedOnlyInPanel = finding.status === 'pass' || finding.status === 'exempt';
        const allowPanelStatus =
          includePass === true
            ? listedOnlyInPanel
            : includePass instanceof Set
              ? includePass.has(finding.status)
              : false;
        if (!statusNames[finding.status] && !allowPanelStatus) continue;
        // A saved result may contain the issue title in place of a remedy.
        const fix = finding.fix === finding.title ? undefined : finding.fix;
        const review = contrastReview(check, finding);
        const key = JSON.stringify([
          check.id,
          finding.status,
          finding.rule,
          review?.title || (finding.iconKey ? ['icon', finding.iconKey] : finding.title),
          review?.summary || finding.evidence,
          fix,
          finding.verify,
          finding.criterion
        ]);
        if (!groups.has(key))
          groups.set(key, {
            check,
            finding: fix === finding.fix ? finding : { ...finding, fix },
            locations: []
          });
        groups.get(key).locations.push(finding);
      }
    }
    // Name a repeated icon by its image rather than by its first occurrence.
    for (const group of groups.values()) {
      const { finding, locations } = group;
      if (locations.length < 2) continue;
      const review = contrastReview(group.check, finding);
      if (review) {
        group.finding = {
          ...finding,
          title: review.title,
          evidence: locations.some(f => f.evidence !== finding.evidence)
            ? review.summary
            : finding.evidence,
          titleParts: undefined,
          iconKey: undefined
        };
        continue;
      }
      if (!finding.iconKey) continue;
      const verdict = finding.title.slice(finding.title.lastIndexOf(' — '));
      const title = `${finding.iconName || 'Icon'} icon ×${locations.length}${verdict}`;
      group.finding = { ...finding, title, titleParts: undefined };
    }
    return [...groups.values()];
  }

  function locationName(finding, index) {
    return finding.label || finding.selector || `Occurrence ${index + 1}`;
  }

  function manualLine(result) {
    const names = { pass: 'Pass', fail: 'Fail', na: 'Not applicable', untested: 'Not tested' };
    return [
      result.label,
      result.criterion,
      names[manualStatus(result)] || result.status || 'Not tested',
      result.steps && `Steps: ${result.steps}`,
      result.note && `Observed: ${result.note}`,
      result.evidence,
      result.time
    ]
      .filter(Boolean)
      .join(' · ');
  }

  function reproduction(state, check) {
    return `Open ${state.title || 'the page'} (${state.url}). ${check.pageState || state.pageState || 'Use the recorded page state'}. ${state.surface ? 'Open the ' + state.surface.kind.toLowerCase() + ' “' + state.surface.title + '”. ' : ''}Run ${check.label}.`;
  }

  function lastRun(state) {
    const selected = (state.checks || []).filter(check => state.selection?.includes(check.id));
    if (!selected.length) return '';
    return (
      'Most recent run: ' +
      (selected.length > 3
        ? selected.length + ' automatic checks'
        : selected.map(check => check.label).join(', '))
    );
  }

  function scanLines(state) {
    const lines = (state.checks || []).map(check => {
      const findings = check.findings || [];
      const passed = check.passed ?? findings.filter(f => f.status === 'pass').length;
      const partial = runStatus(check) !== 'complete';
      const exempt = findings.filter(f => f.status === 'exempt').length;
      return [
        check.label,
        check.time,
        check.pageState,
        partial ? 'Coverage incomplete' : '',
        passed ? `${passed} passing observations` : '',
        exempt ? `${exempt} exempt` : '',
        check.restored ? 'Saved before the page reloaded' : ''
      ]
        .filter(Boolean)
        .join(' · ')
        .concat(
          ...(check.id === 'field'
            ? findings
                .filter(f => f.status === 'pass' && f.evidence)
                .map(f => {
                  const selector = state.url === location.href ? verifiedSelector(f) : '';
                  return (
                    '\n  Pass · ' +
                    [f.label, selector].filter(Boolean).join(' ') +
                    ' — ' +
                    f.evidence
                  );
                })
            : []),
          ...(check.notes || []).map(note =>
            ['heading', 'table', 'widget'].includes(check.id)
              ? '\n  ' + note
              : `\n  Capture note: ${note}`
          )
        );
    });
    if (!lines.length) lines.push('Automatic checks: none run');
    if (state.notTested?.length) lines.push(`Not tested: ${state.notTested.join(', ')}`);
    const last = lastRun(state);
    if (last) lines.unshift(last);
    return lines;
  }

  // Deterministic 64-bit FNV-1a hex digest (12 chars) for stable finding/location IDs.
  function hashHex(input) {
    let hash = 0xcbf29ce484222325n;
    const prime = 0x100000001b3n;
    const mask = 0xffffffffffffffffn;
    for (let i = 0; i < input.length; i++) {
      hash ^= BigInt(input.charCodeAt(i));
      hash = (hash * prime) & mask;
    }
    return hash.toString(16).padStart(16, '0').slice(0, 12);
  }

  function uniqueId(seen, prefix, parts) {
    const base = `${prefix}-${hashHex(JSON.stringify(parts))}`;
    const count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base}-${count}`;
  }

  function surfaceLabel({ surface }) {
    return (
      surface.kind +
      ' only · ' +
      surface.title +
      ' (' +
      surface.selector +
      '). Background page excluded.'
    );
  }
  function scope(state) {
    const sets = coverageSets(state);
    const limits =
      state.scanLimits || (state.checks || []).filter(c => runStatus(c) !== 'complete').length;
    return [
      state.surface && surfaceLabel(state),
      state.filter && 'Filtered findings. Coverage describes the original scan.',
      'WCAG 2.2 A/AA · ' +
        sets.automatic.length +
        ' of ' +
        criteria.length +
        ' criteria touched automatically · ' +
        sets.partial.length +
        ' partial · ' +
        sets.manual.length +
        ' with manual verdicts · ' +
        sets.noEvidence.length +
        ' without evidence.',
      limits &&
        limits +
          (limits === 1 ? ' incomplete check.' : ' incomplete checks.') +
          ' Inspect skipped content separately.',
      state.notTested?.length && state.notTested.length + ' checks not run.',
      'Manual testing of complete tasks is required. This scan cannot establish conformance.'
    ]
      .filter(Boolean)
      .join(' ');
  }

  // Only match explicit, unique page IDs. Positional selectors can silently
  // change owners after an edit. Never infer a fix from absence.
  function recordRun(check) {
    const keys = new Map();
    for (const f of check.findings) {
      const el = f.element;
      if (!el?.id || !el.isConnected || el.getRootNode() !== document) continue;
      const selector = '#' + CSS.escape(el.id);
      if (uniqueMatch(selector) !== el) continue;
      const rule = f.rule?.startsWith('focus-indicator') ? 'focus-indicator' : f.rule;
      const key = hashHex(
        JSON.stringify([
          check.id,
          rule,
          selector,
          el.localName,
          check.criterion,
          check.mode,
          check.viewport
        ])
      );
      if (keys.has(key)) {
        delete keys.get(key).retestKey;
        continue;
      }
      f.retestKey = key;
      keys.set(key, f);
    }
  }
  // A still-connected node is also usable on an in-place rescan, even without
  // a stable ID. Never persist or export this DOM-only identity.
  function liveMatches(check) {
    const map = new Map();
    for (const item of check?.findings || []) {
      if (!item.element?.isConnected) continue;
      if (!map.has(item.element)) map.set(item.element, new Map());
      const rules = map.get(item.element);
      rules.set(item.rule, rules.has(item.rule) ? null : item);
    }
    return map;
  }
  function compare(previous, updates) {
    const rows = [];
    const measure = f => f?.evidence?.match(/Current: ([\d.]+:1)/)?.[1] || f?.status;
    for (const old of previous) {
      const next = updates.find(c => c.id === old.id);
      const map = new Map(next?.findings.filter(f => f.retestKey).map(f => [f.retestKey, f]));
      const live = liveMatches(next);
      const prior = liveMatches(old);
      const sameSettings =
        next &&
        old.criterion === next.criterion &&
        old.mode === next.mode &&
        String(old.viewport) === String(next.viewport);
      const used = new Set();
      for (const f of old.findings) {
        if (!['fail', 'review'].includes(f.status)) continue;
        const byNode =
          sameSettings && prior.get(f.element)?.get(f.rule) === f
            ? live.get(f.element)?.get(f.rule)
            : null;
        const match = byNode || map.get(f.retestKey);
        if (match) used.add(match);
        const outcome = !next
          ? 'Not retested'
          : !match || (match.status === 'pass' && runStatus(next) !== 'complete')
            ? 'Could not verify'
            : match.status === 'pass'
              ? 'Verified pass'
              : match.status === 'fail'
                ? f.status === 'fail'
                  ? 'Still failing'
                  : 'New failure'
                : match.status === 'review'
                  ? 'Needs review'
                  : 'Could not verify';
        rows.push({
          check: old.id,
          title: f.title,
          label: f.label,
          outcome,
          before: f.review ? 'Tester ' + f.review.status + ' ' + f.review.note : measure(f),
          after: measure(match)
        });
      }
      for (const f of next?.findings || [])
        if (f.status === 'fail' && !used.has(f) && f.retestKey)
          rows.push({
            check: old.id,
            title: f.title,
            label: f.label,
            outcome: 'Unmatched failure',
            after: measure(f)
          });
    }
    return rows;
  }
  function fixConfidence(finding) {
    if (!finding.fix) return undefined;
    return finding.status === 'review' || /^If\b/.test(finding.fix) ? 'conditional' : 'direct';
  }

  function locationEntry(f, index, check, sameDocument, seen) {
    const label = locationName(f, index);
    const selector = sameDocument ? verifiedSelector(f) : '';
    const el = sameDocument ? target(f) : null;
    const paths = el ? locatorPaths(el) : {};
    const shadowPath = paths.shadowPath;
    const framePath = paths.framePath;
    const frameSelector = paths.frameSelector;
    const targetKey =
      selector ||
      (framePath && frameSelector && `${framePath.join(' >> ')} >> ${frameSelector}`) ||
      (framePath && shadowPath && `${framePath.join(' >> ')} >> ${shadowPath.join(' >>> ')}`) ||
      (shadowPath && shadowPath.join(' >>> ')) ||
      label;
    const id = uniqueId(seen, 'loc', [check.id, f.rule || '', targetKey]);
    const tag = el?.localName || f.expect?.tag || undefined;
    const role = el?.getAttribute?.('role')?.trim() || undefined;
    const html = el ? openingTag(el) || undefined : undefined;
    const rect = el ? viewportRect(markerTarget(f) || el) || undefined : undefined;
    return {
      id,
      label,
      ...(f.retestKey ? { retestKey: f.retestKey } : {}),
      ...(f.review ? { review: f.review } : {}),
      ...(selector ? { selector } : {}),
      ...(tag ? { tag } : {}),
      ...(role ? { role } : {}),
      ...(html ? { html } : {}),
      ...(framePath ? { framePath } : {}),
      ...(frameSelector ? { frameSelector } : {}),
      ...(shadowPath ? { shadowPath } : {}),
      ...(rect ? { rect } : {})
    };
  }

  // The same findings as format, as plain data for scripts and CI. Locations
  // carry a selector only when it resolves to the same element in this document.
  function data(state) {
    const extraStatuses = new Set(state.filter?.includeStatuses || []);
    const groups = collect(state, extraStatuses.size ? extraStatuses : false);
    const manual = state.manual || [];
    const manualFailures = manual.filter(r => manualStatus(r) === 'fail').length;
    const count = status => groups.filter(g => g.finding.status === status).length;
    const text = value => value || undefined;
    const sameDocument = state.url === location.href;
    const seenFindings = new Map();
    const seenLocations = new Map();
    const evidenceIds = new Map();
    const findings = groups.map(({ check, finding, locations }) => {
      const id = uniqueId(seenFindings, check.id, [
        check.id,
        finding.rule || '',
        finding.criterion || '',
        finding.iconKey ? ['icon', finding.iconKey] : finding.title,
        finding.evidence || ''
      ]);
      const confidence = fixConfidence(finding);
      return {
        id,
        status: finding.status,
        check: check.id,
        checkLabel: check.label,
        criterion: finding.criterion,
        rule: text(finding.rule),
        title: finding.title,
        evidence: text(finding.evidence),
        ...(finding.contrast ? { contrast: finding.contrast } : {}),
        fix: text(finding.fix),
        ...(confidence ? { fixConfidence: confidence } : {}),
        verify: finding.fix ? verification(check, finding) : text(finding.verify),
        references: references(finding),
        locations: locations.map((f, i) => {
          const entry = locationEntry(f, i, check, sameDocument, seenLocations);
          if (f.evidence && f.evidence !== finding.evidence) entry.evidence = f.evidence;
          if (f.component) evidenceIds.set(f, { finding: id, location: entry.id });
          return entry;
        })
      };
    });
    const ariaComponents = components
      .sections(groups)
      .filter(s => s.component)
      .map(({ component, groups }) => ({
        role: component.role,
        name: globalThis.wcagLanguage.plain(component.nameParts),
        // Identifies the component at scan time, including frame and shadow boundaries.
        locatorAtScan: component.paths,
        issues: components.issues(groups).map(({ groups, example, ...issue }) => ({
          ...issue,
          ...(example ? { example: globalThis.wcagLanguage.plain(example) } : {}),
          rules: groups.map(({ finding, locations }) => ({
            rule: finding.rule,
            findingId: evidenceIds.get(locations[0]).finding,
            locationIds: locations.map(f => evidenceIds.get(f).location)
          }))
        }))
      }));
    return {
      schema: 'page-accessibility-checker/results@1',
      title: state.title || '',
      url: state.url,
      pageState: state.pageState,
      ...(state.filter?.meta ? { filter: state.filter.meta } : {}),
      ...(state.surface ? { surface: state.surface } : {}),
      scope: scope(state),
      ...(state.filter ? { scanSummary: state.scanSummary } : {}),
      ...(state.comparison?.length && !state.filter ? { comparison: state.comparison } : {}),
      summary: {
        fail: count('fail') + manualFailures,
        review: count('review'),
        untested: count('untested'),
        ...(extraStatuses.has('pass') ? { pass: count('pass') } : {}),
        ...(extraStatuses.has('exempt') ? { exempt: count('exempt') } : {})
      },
      findings,
      ...(ariaComponents.length ? { components: ariaComponents } : {}),
      checks: (state.checks || []).map(check => ({
        id: check.id,
        label: check.label,
        criterion: check.criterion,
        time: check.time,
        run: runStatus(check),
        ...(state.filter ? { originalPassed: check.originalPassed } : {}),
        ...(!state.filter && !check.restored && runStatus(check) === 'complete'
          ? {
              verifiedPasses: (check.findings || [])
                .filter(f => f.status === 'pass' && f.retestKey)
                .map(f => f.retestKey)
            }
          : {}),
        passed: check.passed ?? (check.findings || []).filter(f => f.status === 'pass').length,
        ...(check.restored ? { restored: true } : {}),
        ...(check.notes?.length ? { notes: check.notes } : {})
      })),
      notTested: state.notTested || [],
      manual: manual.map(result => ({
        label: result.label,
        ...(manualStatus(result) === 'fail'
          ? {
              ...globalThis.wcagUi.tickets.manualAdvice(result),
              references: references({ ...result, verify: true })
            }
          : {}),
        criterion: result.criterion,
        status: manualStatus(result),
        steps: text(result.steps),
        note: text(result.note),
        evidence: text(result.evidence),
        time: text(result.time)
      })),
      coverage: { ...coverageSets(state), note: conformanceNote }
    };
  }

  function format(state) {
    const extraStatuses = new Set(state.filter?.includeStatuses || []);
    const groups = collect(state, extraStatuses.size ? extraStatuses : false);
    const manual = state.manual || [];
    const lines = [state.title || 'Accessibility report', state.url, state.pageState];
    if (state.filter?.description) lines.push(`Filtered view: ${state.filter.description}`);
    lines.push(scope(state), '');
    const byComponent = components.sections(groups);
    const withComponent = byComponent.filter(section => section.component);
    if (withComponent.length) {
      lines.push(`ARIA COMPONENTS (${withComponent.length})`);
      for (const section of withComponent) {
        lines.push('', components.heading(section.component));
        for (const issue of components.issues(section.groups)) {
          lines.push(components.ruleLine(issue));
          for (const [label, value] of components.lines(issue)) lines.push(label + ': ' + value);
        }
      }
      lines.push('', 'DETAILED FINDINGS');
      if (byComponent.reduce((count, section) => count + section.groups.length, 0) > groups.length)
        lines.push(
          'Section totals count findings across the page. Locations for each finding are listed under their component.'
        );
      lines.push('');
    }
    const sections = Object.entries({
      ...statusNames,
      ...(extraStatuses.has('pass') ? { pass: extraStatusNames.pass } : {}),
      ...(extraStatuses.has('exempt') ? { exempt: extraStatusNames.exempt } : {})
    });
    let printedSection = false;
    for (const [status, heading] of sections) {
      const matches = groups.filter(group => group.finding.status === status);
      const manualFailures =
        status === 'fail' ? manual.filter(r => manualStatus(r) === 'fail') : [];
      const keepEmptyFail =
        status === 'fail' &&
        (!state.filter ||
          (!state.filter.meta?.search &&
            ['all', 'action', 'fail'].includes(state.filter.meta?.status)));
      if (!matches.length && !manualFailures.length && !keepEmptyFail) continue;
      printedSection = true;
      lines.push(`${heading.toUpperCase()} (${matches.length + manualFailures.length})`);
      for (const section of byComponent) {
        const scoped = section.groups.filter(group => group.finding.status === status);
        if (scoped.length && section.component)
          lines.push('', components.heading(section.component));
        for (const { check, finding, locations } of scoped) {
          lines.push(
            '',
            finding.title,
            [check.label, finding.criterion, finding.rule].filter(Boolean).join(' · ')
          );
          if (finding.evidence) lines.push(finding.evidence);
          lines.push(`Where (${locations.length})`);
          locations.forEach((f, i) => {
            const selector = state.url === location.href ? verifiedSelector(f) : '';
            if (f.review)
              lines.push(
                'Tester verdict: ' + f.review.status + ' · ' + f.review.note + ' · ' + f.review.time
              );
            lines.push(`  ${f.label || `Occurrence ${i + 1}`}${selector ? `  ${selector}` : ''}`);
            if (f.evidence && f.evidence !== finding.evidence) lines.push('    ' + f.evidence);
          });
          lines.push(`Reproduce: ${reproduction(state, check)}`);
          if (!section.component) {
            if (finding.fix) lines.push(`Fix: ${finding.fix}`);
            lines.push(`Verify: ${verification(check, finding)}`);
          }
          for (const { criterion, url } of references(finding))
            lines.push(`Reference: WCAG ${criterion} ${url}`);
        }
      }
      for (const result of manualFailures) {
        lines.push(
          '',
          `Manual check: ${result.label}`,
          result.criterion || '',
          `Tester note: ${result.note || 'No note recorded.'}`
        );
        if (result.steps) lines.push(`Reproduce: ${result.steps}`);
        if (result.pageState) lines.push(`Page state: ${result.pageState}`);
        const guidance = globalThis.wcagUi.tickets.manualAdvice(result);
        lines.push(
          'Impact: ' + guidance.impact,
          'Fix: ' + guidance.fix,
          'Verify: ' + guidance.verify
        );
        for (const ref of references({ ...result, verify: true }))
          lines.push('Reference: ' + ref.url);
      }
      lines.push('');
    }
    if (state.filter && !printedSection) lines.push('No findings match this filter.', '');
    lines.push(
      'SCAN DETAILS',
      ...scanLines(state),
      ...(!state.filter && state.comparison?.length
        ? ['', 'RETEST', ...globalThis.wcagUi.tickets.comparisonLines(state.comparison)]
        : []),
      '',
      'MANUAL CHECKS',
      ...(manual.length ? manual.map(manualLine) : ['Not tested']),
      '',
      'WCAG 2.2 A/AA COVERAGE',
      ...coverage(state)
    );
    return lines.filter(line => line != null).join('\n');
  }
  globalThis.wcagUi ??= {};
  globalThis.wcagUi.report = {
    surfaceLabel,
    runStatus,
    coverageSets,
    scope,
    recordRun,
    compare,
    statusNames,
    verifiedSelector,
    manualStatus,
    collect,
    locationName,
    manualLine,
    scanLines,
    coverage,
    references,
    verification,
    data,
    format
  };
})();
