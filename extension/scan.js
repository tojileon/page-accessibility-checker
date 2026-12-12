// Entry point. Every scanner module registers on globalThis.pageContrast (see color.js).
// The caller stages one scan's inputs in pageContrast.scanInput; they are consumed here:
//   options     { mode, level, reuse, saved, auditChecks } from checker.js or audit-worker.js
//               mode is scan, baseline (checker.js) or compare (audit-worker.js)
//   image       viewport capture (data URL)            from checker.js or audit-worker.js
//   backdrop    capture with text paint suppressed     from captureScanViewport
//   stableRect  layout-unchanged check for the capture from captureScanViewport
//   imageTiles  verified cross-origin image pairs      from captureImageTiles
//   tileCandidates  images that qualified for a tile    from captureImageTiles
//   tileScrolled  whether the tile screenshots scrolled  from captureImageTiles
//   captureNotes  why a capture step fell back          from captureNote in capture.js
(async () => {
  const pc = globalThis.pageContrast;
  pc.cleanup?.();
  const {
    options = { mode: 'scan' },
    image: bitmap,
    backdrop,
    imageTiles,
    tileCandidates,
    tileScrolled,
    stableRect,
    captureNotes = []
  } = pc.scanInput || {};
  const notes = [...captureNotes];
  delete pc.scanInput;
  const level = options.level === 'AAA' ? 'AAA' : 'AA';
  const reuseChecks = options.reuse === true;
  let sampleRendered;
  if (bitmap && stableRect) {
    try {
      sampleRendered = await pc.rendered(bitmap, backdrop);
    } catch (error) {
      // Fall back to source paint.
      notes.push('Viewport capture could not be read: ' + (error?.message || String(error)));
    }
  }

  const paint = pc.paint(reuseChecks);
  const targets = pc.targets(
    options.mode,
    paint.review,
    options.auditChecks && globalThis.wcagAudit?.scanRoot
  );
  if (options.mode === 'scan') await paint.prepareBackdrops(targets);
  const viewport = { stableRect, sampleRendered, imageTiles };
  const text = pc.text(level, paint, targets, viewport);
  const controlState = pc.controlState(paint, targets, text, viewport);
  const pixels = pc.imagePixels(reuseChecks, paint);
  const graphics = pc.graphics({
    level,
    paint,
    targets,
    text,
    controlState,
    pixels,
    viewport
  });
  const { controls, frames, controlSet, controlOwner } = targets;
  const items = targets.collectItems(text);
  if (options.mode === 'baseline') return items.map(pc.compare.signature);

  const controlChecks = pc.controlChecks({
    level,
    reuseChecks,
    review: paint.review,
    targets,
    text,
    controlState,
    graphics
  });
  // 1.4.3 covers visible text in a human language. Two kinds of failing text
  // become reviews: text no one can perceive (the same colour as its background
  // and aria-hidden), and a decorative run of four or more symbols with no
  // letters or numbers outside controls and labels, such as ----====. Single
  // symbols that do a job, such as … or *, still need 4.5:1.
  const letters = /[\p{L}\p{N}]/u;
  function applicability(n, checks) {
    return checks.map(check => {
      const domain = check.line.split(' · ')[0];
      // Generated content has its own text and symbol thresholds.
      if (
        check.status !== 'Fail' ||
        domain.startsWith('Generated') ||
        !(check.textEvidence || domain === 'Label')
      )
        return check;
      // Reused results keep only the evidence line, so read the measured pair from it.
      const [, fg, bg] = /\((#[0-9a-f]{6}) on (#[0-9a-f]{6})\)/i.exec(check.line) || [];
      const text = (n.innerText || n.textContent || n.shadowRoot?.textContent || '').replace(
        /\s+/g,
        ''
      );
      const reason =
        fg && fg.toLowerCase() === bg.toLowerCase() && n.closest?.('[aria-hidden="true"]')
          ? 'The text is the same colour as its background and hidden from assistive technology, so no one can perceive it. 1.4.3 does not apply if it carries no information.'
          : text.length >= 4 && !letters.test(text) && !controlOwner(n) && domain !== 'Label'
            ? 'The text is a run of symbols with no letters or numbers. 1.4.3 does not apply if it is decoration; check 1.4.11 if it is a graphical cue.'
            : '';
      return reason
        ? { ...check, status: 'Review needed', line: check.line + ' · ' + reason }
        : check;
    });
  }
  try {
    await Promise.all(
      items.map(async item => {
        const checks = applicability(
          item.n,
          item.checks ||
            (item.kind === 'Graphic'
              ? await graphics.graphicChecks(item.n)
              : await controlChecks.assessOnce(item.n))
        );
        if (options.auditChecks) {
          const ownerLabel = item.title.replace(/^\d+\. /, '');
          for (const check of checks) {
            const domain = check.line.split(' · ')[0];
            const isText =
              !domain.startsWith('Generated symbol') &&
              (check.textEvidence ||
                ['Placeholder', 'Input text', 'Displayed selection'].includes(domain));
            const domains = ['Activity state', 'Control', 'Embedded page'].includes(domain)
              ? options.auditChecks
              : [isText ? 'text' : 'graphic'];
            for (const id of domains) {
              if (options.auditChecks.includes(id))
                globalThis.wcagAudit.contrast(id, item.n, ownerLabel, check, item.nameParts);
            }
          }
        }
        item.reviewParts = [
          ...new Set(
            checks
              .filter(c => c.status === 'Review needed')
              .map(c => c.line.split(' · ')[0].split('=')[0])
          )
        ];
        item.iconChecks = checks.filter(c => c.iconKey && !c.rendered);
        item.status = ['Fail', 'Review needed', 'Pass', 'Exempt'].find(v =>
          checks.some(c => c.status === v)
        );
        item.details = [...new Set(checks.map(c => c.status + ' — ' + c.line))].join('\n');
        // Report ownership and painted geometry can differ, e.g. an icon positioned
        // outside an empty link. Only use visual descendants of this occurrence.
        item.paintAnchors = [
          ...new Set(
            checks
              .map(c => c.sourceNode)
              .filter(e => e && e !== item.n && item.n.contains(e) && !controlSet.has(e))
          )
        ];
        if (!item.paintAnchors.length && !item.kind) {
          // Reused results carry color evidence without references to the first control.
          item.paintAnchors = Array.from(item.n.querySelectorAll('img,svg,canvas')).filter(
            e => controlOwner(e) === item.n
          );
        }
        item.iconOnly =
          item.paintAnchors.length === 1 &&
          !item.n.innerText?.trim() &&
          !item.n.matches('input,textarea,select');
      })
    );
  } finally {
    controlState.removeNativeReferences();
  }
  if (options.mode === 'compare') {
    const rows = items.map(pc.compare.signature);
    const report =
      options.auditChecks &&
      ((item, kind, message) =>
        globalThis.wcagAudit.theme(
          item.n,
          item.title.replace(/^\d+\. /, ''),
          item.nameParts,
          kind,
          message
        ));
    pc.compare.compare(items, rows, options.saved, report);
  }
  const changes = pc.tileChanges?.(imageTiles, tileCandidates, tileScrolled);
  if (changes) notes.push(changes);
  if (options.auditChecks) {
    if (notes.length) globalThis.wcagAudit.note(options.auditChecks, notes);
    return true;
  }
  const lines = items.map(item => item.title + ' | ' + item.status + '\n' + item.details);
  // Standalone measurement callers only need the ordered report lines.
  pc.showResults?.({
    items,
    lines,
    frames,
    controlCount: controls.length,
    mode: options.mode,
    level,
    hasViewportCapture: Boolean(sampleRendered),
    captureNotes: notes,
    reuseChecks,
    reusedControls: controlChecks.reusedControls,
    reusedImages: pixels.reusedImages,
    reusedColorPairs: paint.reusedColorPairs
  });
  return lines;
})();
