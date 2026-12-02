globalThis.pageContrast ??= {};
globalThis.pageContrast.graphics = function ({
  level,
  paint,
  targets,
  text,
  controlState,
  pixels,
  viewport
}) {
  const {
    review,
    background,
    measure,
    rgb,
    gradientBounds,
    measuredPair,
    hex,
    ratio,
    unscaledBox
  } = paint;
  const { controlOwner, contextualIcons, inactiveFinding, graphicName } = targets;
  const { generatedCheck, possibleTextLayer } = text;
  const { ownsPart, stateCues, stateImageName } = controlState;
  const { loadSource, inspectImage } = pixels;
  const { stableRect, sampleRendered, imageTiles } = viewport;

  // Parts of the graphic checker, in dependency order. Each reads what it needs from scan.
  const scan = {
    level,
    paint,
    targets,
    text,
    controlState,
    pixels,
    viewport,
    review,
    background,
    measure,
    rgb,
    gradientBounds,
    measuredPair,
    hex,
    ratio,
    unscaledBox,
    controlOwner,
    contextualIcons,
    inactiveFinding,
    graphicName,
    generatedCheck,
    possibleTextLayer,
    ownsPart,
    stateCues,
    stateImageName,
    loadSource,
    inspectImage,
    stableRect,
    sampleRendered,
    imageTiles
  };
  for (const part of ['graphicAssets', 'graphicEvidence', 'graphicSvg'])
    Object.assign(scan, globalThis.pageContrast[part](scan));
  const { assetChecks, addRenderedEvidence, svgChecks } = scan;

  async function treeDisclosure(n, checks) {
    const state = n.getAttribute('aria-expanded');
    if (state !== 'true' && state !== 'false') return;
    const row = n.closest('li') || n.closest('[role=treeitem]');
    if (!row || !row.closest('ul,ol,[role=tree]') || n.hasAttribute('aria-haspopup')) return;
    function inRow(e) {
      const treeItem = e.closest('[role=treeitem]');
      if (row.localName !== 'li') return treeItem === row;
      return (
        e.closest('li') === row &&
        (!treeItem || treeItem === n || treeItem === row || !row.contains(treeItem))
      );
    }
    const peers = [row, ...row.querySelectorAll('[aria-expanded]')].filter(
      e => e.hasAttribute('aria-expanded') && !e.hasAttribute('aria-haspopup') && inRow(e)
    );
    if (peers.length !== 1 || peers[0] !== n) return;
    const wanted = state === 'true' ? 'expanded' : 'collapsed';
    const box = n.getBoundingClientRect();
    // Find a unique disclosure within the logical row before testing proximity.
    // An additional state image farther across the row makes ownership ambiguous.
    const candidates = Array.from(row.querySelectorAll('img')).filter(img => {
      const owner = controlOwner(img);
      if (owner && owner !== n && owner !== row && row.contains(owner) && !owner.contains(n))
        return false;
      return (
        inRow(img) &&
        stateImageName(img) &&
        img.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      );
    });
    if (candidates.length !== 1) return;
    const img = candidates[0],
      r = img.getBoundingClientRect();
    if (
      stateImageName(img) !== wanted ||
      !r.width ||
      !r.height ||
      r.width > 48 ||
      r.height > 48 ||
      Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top) <
        Math.min(r.height, box.height) * 0.5 ||
      r.right < box.left - 64 ||
      r.left > box.right + 8 ||
      (n === row && r.top >= box.top + 48)
    )
      return;
    if (checks.some(c => c.sourceNode === img)) return;
    const proof = (await assetChecks(img, true)).find(c => c.image && c.sourceNode === img);
    if (!proof) return;
    const measured = [proof];
    addRenderedEvidence(measured);
    const check = measured[0];
    const iconKey =
      check.iconKey &&
      JSON.stringify([
        check.iconKey,
        'tree-disclosure',
        state,
        ...Object.keys(stateCues).map(k => n.getAttribute(k)),
        n.matches(':disabled,:hover,:active,:focus-within')
      ]);
    return {
      ...check,
      iconKey,
      line: 'Tree disclosure (' + wanted + ') · ' + measured[0].line,
      stateAttribute: 'aria-expanded'
    };
  }
  async function graphicChecks(n) {
    if (n.matches('img') && n.complete && n.naturalWidth) {
      const r = n.getBoundingClientRect(),
        s = getComputedStyle(n);
      if (
        (!r.width || !r.height) &&
        s.boxShadow === 'none' &&
        s.outlineStyle === 'none' &&
        s.filter === 'none' &&
        ['::before', '::after'].every(p =>
          ['none', 'normal'].includes(getComputedStyle(n, p).content)
        )
      )
        return [
          {
            status: 'Exempt',
            line: 'Graphic · No painted image area at the current layout size.'
          }
        ];
    }
    const uncertain = why => [review('Graphic', '3:1 for the parts needed to understand it', why)];
    const context = contextualIcons.get(n);
    if (context?.field?.matches(':disabled,[aria-disabled="true"]'))
      return inactiveFinding(context.field);
    if (context && !n.matches('svg')) {
      const checks = await assetChecks(n, true);
      return checks.length ? checks : uncertain('Inspect the visible field or value icon.');
    }
    if (!context && !graphicName(n) && !n.matches('[role="img"],[role^="graphics-"]'))
      return uncertain(
        'Confirm whether this unlabelled graphic conveys information, then measure the identifying parts.'
      );
    const media = n.matches('svg,img,canvas')
      ? [n]
      : Array.from(n.querySelectorAll('svg,img,canvas')).filter(
          e =>
            !controlOwner(e) && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        );
    if (
      !media.length &&
      !n.childElementCount &&
      /^url\(/.test(getComputedStyle(n).backgroundImage) &&
      !possibleTextLayer(n, n.getClientRects())
    ) {
      const checks = await assetChecks(n, true);
      addRenderedEvidence(checks);
      if (checks.length) return checks;
    }
    if (media.length !== 1)
      return uncertain('Identify the meaningful parts and their adjacent colors in this graphic.');
    const asset = media[0];
    if (asset.matches('canvas'))
      return uncertain(
        'Inspect the meaningful marks drawn on the canvas against the colors touching them.'
      );
    if (possibleTextLayer(asset, asset.getClientRects(), '', true)) {
      if (context && asset.matches('svg') && stableRect?.(asset)) {
        const checks = svgChecks(asset);
        if (
          checks.every(
            c => c.foreground && sampleRendered?.matchesIcon(asset, c.foreground, c.background)
          )
        )
          return checks.map(c => ({ ...c, rendered: true }));
      }
      return uncertain(
        'Another painted layer may overlap the graphic. Inspect its visible marks and background.'
      );
    }
    if (asset.matches('svg')) return svgChecks(asset);
    const checks = await assetChecks(asset, true);
    addRenderedEvidence(checks);
    return checks.length
      ? checks
      : uncertain('Select the meaningful shape and its adjacent background.');
  }

  return {
    svgChecks,
    assetChecks,
    addRenderedEvidence,
    treeDisclosure,
    graphicChecks
  };
};
