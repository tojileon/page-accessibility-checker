// Whether the viewport captures at one scroll position show the same page. Chrome can
// return a frame painted before the last scroll, and parts of a page can move on their own.
//
// `first` and `shown` are two captures with the images shown, `hidden` is one with the
// listed image boxes hidden. Pixels that differ between the two shown captures are moving,
// and are left out of the comparison along with a little room for them to keep moving.
// Everywhere else, the shown and hidden captures must match: under 2% of the compared
// pixels, at 200 px wide, may differ by more than 24 in any channel.
//
// Returns { same, moving }, where moving[i] is true when something changed between the two
// shown captures inside image box i or its 8 px of padding.
globalThis.pageContrast ??= {};
globalThis.pageContrast.compareFrames = async function compareFrames(
  firstUrl,
  shownUrl,
  hiddenUrl,
  hiddenBoxes
) {
  const notSame = { same: false, moving: hiddenBoxes.map(() => false) };
  const images = await Promise.all(
    [firstUrl, shownUrl, hiddenUrl].map(async url => {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    })
  );
  const [, shown] = images;
  if (
    images.some(
      image =>
        image.naturalWidth !== shown.naturalWidth || image.naturalHeight !== shown.naturalHeight
    )
  )
    return notSame;
  const width = 200,
    height = Math.max(1, Math.round((width * shown.naturalHeight) / shown.naturalWidth));
  const [first, a, b] = images.map(image => {
    const context = new OffscreenCanvas(width, height).getContext('2d', {
      willReadFrequently: true
    });
    context.drawImage(image, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  });
  const differs = (p, q, i) =>
    Math.abs(p[i] - q[i]) > 24 ||
    Math.abs(p[i + 1] - q[i + 1]) > 24 ||
    Math.abs(p[i + 2] - q[i + 2]) > 24;

  // Moving pixels, widened by 2 cells (about 8 CSS px on an 800 px viewport).
  const moved = new Uint8Array(width * height);
  let movedCount = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (differs(first, a, (y * width + x) * 4)) {
        movedCount++;
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx,
              ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < width && ny < height) moved[ny * width + nx] = 1;
          }
      }
  // Half the viewport changing is a different frame, not motion.
  if (movedCount > (width * height) / 2) return notSame;

  const sx = width / innerWidth,
    sy = height / innerHeight;
  const boxes = hiddenBoxes.map(({ x, y, w, h }) => [
    Math.floor((x - 8) * sx) - 1,
    Math.floor((y - 8) * sy) - 1,
    Math.ceil((x + w + 8) * sx) + 1,
    Math.ceil((y + h + 8) * sy) + 1
  ]);
  const moving = boxes.map(() => false);
  let compared = 0,
    changed = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const cell = y * width + x;
      let inBox = false;
      boxes.forEach(([left, top, right, bottom], i) => {
        if (x >= left && x <= right && y >= top && y <= bottom) {
          inBox = true;
          if (moved[cell]) moving[i] = true;
        }
      });
      if (inBox || moved[cell]) continue;
      compared++;
      if (differs(a, b, cell * 4)) changed++;
    }
  return { same: compared > 0 && changed / compared < 0.02, moving };
};
