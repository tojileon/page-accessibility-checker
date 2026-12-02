// Rendered-pixel evidence for unresolved graphic checks: viewport samples, isolated
// image pairs and verified cross-origin image tiles.
globalThis.pageContrast ??= {};
globalThis.pageContrast.graphicEvidence = function (scan) {
  const {
    review,
    measuredPair,
    hex,
    ratio,
    possibleTextLayer,
    inspectImage,
    stableRect,
    sampleRendered,
    imageTiles
  } = scan;
  function addRenderedEvidence(checks) {
    if (!sampleRendered) return;
    for (const [i, check] of checks.entries()) {
      const origin = check.sourceNode;
      if (origin?.matches('img') && check.status === 'Review needed' && check.image) {
        const tile = imageTiles?.get(origin),
          rect = origin.getBoundingClientRect();
        // Screenshot image pairs cover images from 12 to 96 CSS px wide and tall.
        const sizeReason =
          rect.width > 96 || rect.height > 96
            ? 'The image is over 96 px wide or tall, the largest the screenshot check measures.'
            : rect.width < 12 || rect.height < 12
              ? 'The image is under 12 px wide or tall, the smallest the screenshot check measures.'
              : null;
        const verifiedTile =
          tile &&
          tile.src === origin.currentSrc &&
          tile.width === rect.width &&
          tile.height === rect.height &&
          Math.abs(tile.top - rect.top - scrollY) < 1 &&
          Math.abs(tile.left - rect.left - scrollX) < 1 &&
          tile.pair;
        let pair = verifiedTile;
        if (
          (!pair?.foreground || pair.localEdge) &&
          !sizeReason &&
          stableRect?.(origin) &&
          !possibleTextLayer(origin, [rect], '', true)
        ) {
          const visible = sampleRendered.imagePair?.(origin);
          if (visible?.foreground || !pair) pair = visible;
        }
        if (pair?.foreground) {
          const measured = measuredPair(
            pair.foreground,
            pair.background,
            3,
            pair.exposed
              ? 'Screenshot exposed image edge'
              : pair.localEdge
                ? 'Screenshot local image edge'
                : 'Screenshot image interior'
          );
          if (pair.localEdge || pair.locallyMixed || measured.status === 'Fail') {
            measured.status = 'Review needed';
            measured.line =
              measured.line.split(' · Expected:')[0] +
              ' · Expected: 3:1 if these colors identify a required graphic. ' +
              (pair.exposed
                ? 'The strongest repeatable edge in the sampled visible portion measured ' +
                  pair.companion.toFixed(3) +
                  ':1 on the neighboring scanline. Confirm whether this edge identifies the graphic.'
                : pair.localEdge
                  ? 'Measured along one visible boundary. Confirm it identifies the graphic.'
                  : pair.locallyMixed
                    ? 'Two adjoining solid colors were measured. Check whether intermediate shades convey detail.'
                    : 'Confirm the role of the image.');
          }
          checks[i] = { ...measured, sourceNode: origin, rendered: true };
          continue;
        }
        if (pair?.maximum) {
          const upper = (Math.ceil(pair.maximum * 1000) / 1000).toFixed(3);
          check.line +=
            ' Screenshot comparison: at most ' +
            upper +
            ':1 among ' +
            pair.count +
            ' changed pixels (' +
            hex(pair.dark) +
            ' to ' +
            hex(pair.bright) +
            '). This bounds the sampled colors. Inspect the identifying edge and its surroundings.';
        } else if (!check.line.includes('Screenshot')) {
          check.line +=
            ' Screenshot verification: ' +
            (sizeReason || pair?.reason || 'No stable unobstructed image crop was available.');
        }
      }
      if (
        check.textEvidence ||
        !origin ||
        (!check.image && check.status !== 'Review needed') ||
        !stableRect(origin)
      )
        continue;
      const imageCheck =
        Boolean(check.image) || /^(?:CSS image|CSS sprite region|Image icon) · /.test(check.line);
      const sample = sampleRendered(origin, imageCheck && check.status === 'Review needed');
      if (!sample) continue;
      if (sample.enclosed) {
        if (!imageCheck || check.status !== 'Review needed') continue;
        const { symbol, boundary } = sample.enclosed;
        if (
          ratio(symbol.foreground, symbol.background) < 3 ||
          ratio(boundary.foreground, boundary.background) < 3
        )
          continue;
        const glyph = measuredPair(
          symbol.foreground,
          symbol.background,
          3,
          'Rendered symbol inside icon'
        );
        const edge = measuredPair(
          boundary.foreground,
          boundary.background,
          3,
          'Rendered icon boundary'
        );
        checks[i] = {
          status: 'Pass',
          line: glyph.line + ' ' + edge.line,
          sourceNode: origin,
          rendered: true
        };
        continue;
      }
      const { foreground, background: surface } = sample;
      const differentBackdrop =
        check.image && check.sourceBackdrop && check.sourceBackdrop !== hex(surface);
      if (check.status !== 'Review needed' && !differentBackdrop && !check.gradientEvidence)
        continue;
      const value = ratio(foreground, surface);
      let method;
      if (!sample.coreColors && check.image && check.sourceBackdrop !== hex(surface)) {
        // A button gradient can prevent resolving the background from CSS.
        // Accept the captured surface only if the decoded icon independently
        // reproduces the same foreground against that immediate background.
        const source = inspectImage(
          check.image,
          surface,
          'Image icon',
          null,
          check.declared,
          check.palette
        );
        if (
          source.foreground &&
          hex(source.foreground) === hex(foreground) &&
          hex(source.background) === hex(surface)
        )
          method = 'Source icon and rendered background';
      }
      if (check.gradientEvidence && !method && check.status !== 'Review needed') continue;
      if (sample.verified) method = method || 'Rendered icon pixels';
      if (method) {
        checks[i] = {
          ...measuredPair(foreground, surface, 3, method),
          sourceNode: origin,
          rendered: true
        };
      } else if (sample.renderedFloor && value >= 3) {
        const measured = measuredPair(foreground, surface, 3, 'Rendered icon core');
        checks[i] = {
          ...measured,
          line: measured.line + ' Solid pixels identify the glyph against its adjacent background.',
          sourceNode: origin,
          rendered: true
        };
      } else {
        if (differentBackdrop) {
          checks[i] = review(
            'Image icon',
            '3:1 if meaningful',
            'The visible background differs from the source calculation. Check the identifying shape against its immediate background.'
          );
          checks[i].sourceNode = origin;
        }
        const finding = checks[i];
        finding.rendered = true;
        if (sample.coreColors) {
          finding.line +=
            ' Multiple solid colors are present. Sample the part that identifies the control.';
        } else {
          finding.line +=
            ' Current rendered sample: ' +
            value.toFixed(3) +
            ':1 (' +
            hex(foreground) +
            ' on ' +
            hex(surface) +
            '). Smoothed pixels can differ from the source ink.';
        }
      }
    }
  }

  return { addRenderedEvidence };
};
