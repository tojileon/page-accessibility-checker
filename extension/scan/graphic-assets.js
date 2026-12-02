// Contrast of image and CSS-background assets: decoded source pixels, declared SVG
// ink, generated glyphs and state cues inside one control.
globalThis.pageContrast ??= {};
globalThis.pageContrast.graphicAssets = function (scan) {
  const {
    review,
    background,
    measure,
    rgb,
    gradientBounds,
    measuredPair,
    generatedCheck,
    possibleTextLayer,
    ownsPart,
    stateCues,
    loadSource,
    inspectImage,
    stableRect,
    sampleRendered
  } = scan;
  const readSvgInk = globalThis.pageContrast?.svgInkReader?.();
  async function assetChecks(n, isolated = false) {
    const checks = [];
    for (const e of [n, ...n.querySelectorAll('*')]) {
      if (!(isolated && e === n) && !ownsPart(n, e)) continue;
      if (
        !e.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) ||
        !e.getClientRects().length
      )
        continue;
      const start = checks.length;
      const css = getComputedStyle(e);
      const imageBox = e.matches('img,input[type=image]') ? e.getBoundingClientRect() : null;
      if (imageBox && imageBox.width > 0 && imageBox.height > 0) {
        const image = e.localName === 'img' ? e : await loadSource(e.src, e.ownerDocument);
        if (
          ['cover', 'none'].includes(css.objectFit) &&
          image &&
          (image.naturalWidth > e.clientWidth || image.naturalHeight > e.clientHeight)
        ) {
          checks.push(
            review(
              'Image icon',
              '3:1',
              'Source image may be cropped by object-fit. Inspect its displayed region.'
            )
          );
        } else {
          const palette = await readSvgInk?.palette(image);
          const declared = palette?.length === 1 ? palette[0] : null;
          const surface = background(e);
          const display =
            css.objectFit === 'fill' &&
            ![
              'paddingLeft',
              'paddingRight',
              'paddingTop',
              'paddingBottom',
              'borderLeftWidth',
              'borderRightWidth',
              'borderTopWidth',
              'borderBottomWidth'
            ].some(k => parseFloat(css[k]))
              ? [
                  Math.round(imageBox.width * devicePixelRatio),
                  Math.round(imageBox.height * devicePixelRatio)
                ]
              : null;
          let check = inspectImage(image, surface, 'Image icon', null, declared, palette, display);
          if (!surface && declared) {
            // Prove the image paints this declared ink on transparency first.
            // A CSS gradient may lack a single background, yet every shade can
            // give the same verdict against that ink.
            const proof = inspectImage(
              image,
              [255, 255, 255],
              'Image icon',
              null,
              declared,
              palette
            );
            if (proof.line.includes('(declared SVG ink)')) {
              const bounds = measure(
                e,
                'rgb(' + declared.join(', ') + ')',
                3,
                'Image icon (declared SVG ink)'
              );
              if (bounds.status !== 'Review needed' || bounds.line.includes('Contrast bounds'))
                check = {
                  ...bounds,
                  gradientEvidence: bounds.line.includes('Contrast bounds')
                };
            }
          }
          checks.push({ ...check, image, declared, palette });
          if (check.imageId && e.localName === 'img') {
            const ownerState = [
              n.matches(':disabled,:hover,:active,:focus-within'),
              ...Object.keys(stateCues).map(k => n.getAttribute(k))
            ];
            const effects = [];
            for (
              let a = e;
              a;
              a =
                a.assignedSlot ||
                a.parentElement ||
                a.getRootNode().host ||
                a.ownerDocument.defaultView.frameElement
            ) {
              const style = getComputedStyle(a);
              if (
                style.opacity !== '1' ||
                style.filter !== 'none' ||
                style.transform !== 'none' ||
                style.rotate !== 'none' ||
                style.scale !== 'none' ||
                style.mixBlendMode !== 'normal' ||
                style.clipPath !== 'none' ||
                style.maskImage !== 'none'
              ) {
                effects.push([
                  style.opacity,
                  style.filter,
                  style.transform,
                  style.rotate,
                  style.scale,
                  style.mixBlendMode,
                  style.clipPath,
                  style.maskImage
                ]);
              }
            }
            const rect = e.getBoundingClientRect();
            checks.at(-1).iconKey = JSON.stringify([
              check.imageId,
              rect.width,
              rect.height,
              css.objectFit,
              css.objectPosition,
              ownerState,
              effects
            ]);
          }
        }
      }
      for (const pseudo of ['', '::before', '::after']) {
        const s = pseudo ? getComputedStyle(e, pseudo) : css;
        if (
          pseudo &&
          (['none', 'normal'].includes(s.content) ||
            s.display === 'none' ||
            s.visibility !== 'visible' ||
            s.opacity === '0')
        )
          continue;
        if (pseudo) {
          const generated = generatedCheck(e, s, pseudo);
          if (generated) {
            checks.push({ ...generated, sourceNode: e });
            continue;
          }
        }
        if (pseudo && (s.opacity !== '1' || s.filter !== 'none' || s.maskImage !== 'none')) {
          checks.push(review('CSS indicator', '3:1', 'Inspect the filtered or masked indicator.'));
          continue;
        }
        const base = background(e, !pseudo);
        const bg =
          pseudo && s.backgroundColor !== 'rgba(0, 0, 0, 0)' ? rgb(s.backgroundColor) : base;
        // A fully transparent gradient below a URL contributes no paint.
        // Keep other multilayer images and blending under review.
        const url = /^url\("([^"]+)"\)(?:, (linear-gradient\(.*\)))?$/.exec(s.backgroundImage);
        const clearUnderlay = url?.[2] && gradientBounds(url[2])?.every(stop => stop[3] === 0);
        // CSS lists paint front to back. A clear gradient above a sprite is
        // common too. Use the URL layer's own geometry, including its offset.
        const front = /^(linear-gradient\(.*\)), url\("([^"]+)"\)$/.exec(s.backgroundImage);
        const clearFront =
          !pseudo &&
          front &&
          gradientBounds(front[1])?.every(stop => stop[3] === 0) &&
          s.backgroundBlendMode.split(',').every(mode => mode.trim() === 'normal');
        const singleImage =
          url &&
          (!url[2] ||
            (clearUnderlay &&
              !pseudo &&
              !possibleTextLayer(e, e.getClientRects()) &&
              s.backgroundBlendMode.split(',').every(mode => mode.trim() === 'normal')));

        if (singleImage || clearFront) {
          const image = await loadSource(clearFront ? front[2] : url[1], e.ownerDocument);
          const layer = value => {
            const parts = value.split(',');
            return (parts[clearFront ? 1 : 0] ?? parts[0]).trim();
          };
          const w = pseudo ? parseFloat(s.width) : e.clientWidth,
            h = pseudo ? parseFloat(s.height) : e.clientHeight;
          const firstSize = layer(s.backgroundSize);
          if (
            clearFront &&
            (firstSize !== 'auto' ||
              layer(s.backgroundOrigin) !== 'padding-box' ||
              layer(s.backgroundClip) !== 'border-box' ||
              layer(s.backgroundAttachment) !== 'scroll' ||
              layer(s.backgroundRepeat) !== 'no-repeat')
          ) {
            checks.push(
              review(
                'CSS sprite',
                '3:1',
                'Inspect the size, clipping and position of the image layer.'
              )
            );
            checks.at(-1).sourceNode = e;
            continue;
          }
          if (
            clearUnderlay &&
            firstSize !== 'auto' &&
            firstSize !== 'contain' &&
            firstSize !== w + 'px ' + h + 'px' &&
            !(
              image &&
              image.naturalWidth === image.naturalHeight &&
              w === h &&
              [w + 'px', w + 'px auto'].includes(firstSize)
            )
          ) {
            checks.push(
              review('CSS image', '3:1', 'Inspect the size and crop of the displayed icon.')
            );
            checks.at(-1).sourceNode = e;
            continue;
          }
          if (
            image &&
            firstSize === 'auto' &&
            (clearFront || image.naturalWidth > w || image.naturalHeight > h)
          ) {
            const offset = (value, space) =>
              value.endsWith('px')
                ? parseFloat(value)
                : value.endsWith('%')
                  ? (space * parseFloat(value)) / 100
                  : NaN;
            const x = -offset(layer(s.backgroundPositionX), w - image.naturalWidth);
            const y = -offset(layer(s.backgroundPositionY), h - image.naturalHeight);
            if (
              [x, y, w, h].every(Number.isInteger) &&
              w > 0 &&
              h > 0 &&
              x >= 0 &&
              y >= 0 &&
              x + w <= image.naturalWidth &&
              y + h <= image.naturalHeight &&
              layer(s.backgroundOrigin) === 'padding-box'
            ) {
              let proof = inspectImage(image, bg, 'CSS sprite region', [x, y, w, h]);
              if (clearFront && possibleTextLayer(e, e.getClientRects())) {
                if (
                  proof.foreground &&
                  stableRect?.(e) &&
                  sampleRendered?.matchesIcon(e, proof.foreground, proof.background)
                ) {
                  proof = { ...proof, rendered: true };
                } else
                  proof = review(
                    'CSS sprite region',
                    '3:1',
                    'Another layer may cover the cropped icon. Inspect it in the unobstructed state.'
                  );
              }
              checks.push(proof);
            } else
              checks.push(
                review(
                  'CSS sprite',
                  '3:1',
                  'Could not isolate the displayed region. Use the manual picker.'
                )
              );
          } else if (clearFront) {
            checks.push(
              review(
                'CSS sprite region',
                '3:1',
                'The displayed sprite could not be decoded. Inspect its visible ink and surrounding color.'
              )
            );
          } else {
            const palette = await readSvgInk?.palette(image);
            const declared = palette?.length === 1 ? palette[0] : null;
            checks.push({
              ...inspectImage(image, bg, 'CSS image', null, declared, palette),
              image,
              declared,
              palette
            });
          }
        } else if (s.backgroundImage !== 'none') {
          // Label measurements already incorporate their painted background.
          // A gradient-only graphic has no separate label measurement.
          const labelSurface =
            !pseudo &&
            Boolean(
              e.textContent.trim() ||
                e.matches('input[type=button],input[type=submit],input[type=reset],select')
            );
          if (!labelSurface)
            checks.push(
              review(
                'CSS background',
                'depends on content',
                'Inspect the layered or gradient graphic.'
              )
            );
        }
        if (
          pseudo &&
          s.backgroundImage === 'none' &&
          s.content === '""' &&
          !(parseFloat(s.width) === 0 && parseFloat(s.height) === 0)
        ) {
          const foreground = rgb(s.backgroundColor);
          if (foreground && base) checks.push(measuredPair(foreground, base, 3, 'Generated shape'));
          else {
            const borders = ['Top', 'Bottom', 'Left', 'Right'].filter(
              side =>
                parseFloat(s['border' + side + 'Width']) > 0 &&
                ['solid', 'dashed', 'dotted', 'double'].includes(s['border' + side + 'Style'])
            );
            for (const side of borders) {
              const color = s['border' + side + 'Color'];
              if (color === 'rgba(0, 0, 0, 0)') continue;
              if (s.backgroundColor === 'rgba(0, 0, 0, 0)')
                checks.push(measure(e, color, 3, 'Generated border'));
              else
                checks.push(
                  review('Generated border', '3:1', 'Inspect its adjacent fill and background.')
                );
            }
          }
        }
        if (parseFloat(s.width) === 0 && parseFloat(s.height) === 0 && bg) {
          for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
            const fg = rgb(s['border' + side + 'Color']);
            if (fg && parseFloat(s['border' + side + 'Width']) > 0)
              checks.push(measuredPair(fg, bg, 3, 'CSS triangle'));
          }
        }
      }
      for (let i = start; i < checks.length; i++) checks[i].sourceNode = e;
    }
    return checks;
  }

  return { assetChecks };
};
