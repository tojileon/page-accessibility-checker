globalThis.pageContrast ??= {};
globalThis.pageContrast.controlChecks = function ({
  level,
  reuseChecks,
  review,
  targets,
  text,
  controlState,
  graphics
}) {
  const { controls, controlOwner, inactiveFinding } = targets;
  const { textRuns, labelCheck, possibleBrandLink, applicability, possibleTextLayer } = text;
  const { ownsPart, nativeChecks, unresolvedStates, stateCues, identifiesCue } = controlState;
  const { svgChecks, assetChecks, addRenderedEvidence, treeDisclosure } = graphics;

  let reusedControls = 0;
  async function assess(n) {
    if (n.matches('iframe'))
      return [
        review('Embedded page', 'depends on content', 'Open the frame in its own tab and scan it.')
      ];
    const checks = textRuns(n, 'Label', e => controlOwner(e) === n);
    for (const svg of n.matches('svg') ? [n] : n.querySelectorAll('svg')) {
      if (
        !ownsPart(n, svg) ||
        !svg.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true
        }) ||
        !svg.getBoundingClientRect().width ||
        !svg.getBoundingClientRect().height
      )
        continue;
      checks.push(...svgChecks(svg));
    }
    checks.push(...(await assetChecks(n)));
    if (n.matches('input[type=button],input[type=submit],input[type=reset]') && n.value) {
      checks.push(labelCheck(n, getComputedStyle(n), 'Button label', n.getClientRects()));
    }
    checks.push(...nativeChecks(n));
    for (const canvas of n.matches('canvas') ? [n] : n.querySelectorAll('canvas')) {
      if (ownsPart(n, canvas))
        checks.push({
          ...review(
            'Canvas',
            '3:1 for meaningful graphics',
            'Inspect the indicator drawn on the canvas.'
          ),
          sourceNode: canvas
        });
    }
    if (!checks.length)
      checks.push({
        ...review(
          'Control',
          '3:1 for icons; ' + (level === 'AAA' ? 7 : 4.5) + ':1 for normal text',
          'Use the manual picker to measure the visible control.'
        ),
        sourceNode: n
      });
    addRenderedEvidence(checks);
    if (
      checks.some(c => c.status === 'Fail' && c.sourceNode?.matches('img')) &&
      possibleBrandLink(n)
    ) {
      for (const [i, c] of checks.entries()) {
        if (c.status === 'Fail' && c.sourceNode === n.firstElementChild)
          checks[i] = applicability(
            c,
            'Review needed',
            '3:1 if the image identifies an action',
            'This home-page image sits beside a separately linked site name. Confirm whether it is purely a brand mark or also conveys a required action or state.'
          );
      }
    }
    const disclosure = await treeDisclosure(n, checks);
    if (disclosure) checks.push(disclosure);
    checks.push(...unresolvedStates(n, checks));
    return checks;
  }
  // A cheap grouping only selects candidates. Full paint and state equality
  // is required before any completed measurement is used for a second control.
  const counts = new Map(),
    groups = new WeakMap(),
    cache = new Map();
  if (reuseChecks && globalThis.pageContrast?.reuseKey) {
    for (const n of controls) {
      const group =
        n.localName + '|' + n.childElementCount + '|' + (n.firstElementChild?.localName || '');
      groups.set(n, group);
      counts.set(group, (counts.get(group) || 0) + 1);
    }
  }
  function controlReuseKey(n) {
    // Identical paint can represent either a text label or a named symbol.
    if (n.matches('button,[role="button"]') && /^[xX×✕✖]$/u.test(n.textContent.trim())) return null;
    if (possibleTextLayer(n, n.getClientRects())) return null;
    const cues = Object.entries(stateCues).filter(([attr]) => n.hasAttribute(attr));
    return globalThis.pageContrast?.reuseKey(n, e =>
      cues.map(([, cue]) => identifiesCue(n, e, cue))
    );
  }
  async function assessOnce(n) {
    const inactive = inactiveFinding(n);
    if (inactive) return inactive;
    const group = groups.get(n);
    if (
      !group ||
      counts.get(group) < 2 ||
      (n.hasAttribute('aria-expanded') && n.closest('li,[role=treeitem]')) ||
      n.matches('img') ||
      n.querySelector('img')
    )
      return assess(n);
    const key = controlReuseKey(n);
    if (!key) return assess(n);
    const first = cache.get(key);
    if (first) {
      const { checks, shareable } = await first;
      if (shareable && key === controlReuseKey(n)) {
        reusedControls++;
        return checks;
      }
      return assess(n);
    }
    const pending = assess(n).then(result => {
      const shareable =
        result.every(
          c =>
            !c.rendered && c.status !== 'Review needed' && !c.line.includes('Rendered icon pixels')
        ) && key === controlReuseKey(n);
      return {
        checks: result.map(({ status, line, textEvidence }) => ({
          status,
          line,
          textEvidence
        })),
        shareable
      };
    });
    cache.set(key, pending);
    return (await pending).checks;
  }

  return {
    assessOnce,
    get reusedControls() {
      return reusedControls;
    }
  };
};
