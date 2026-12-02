// Which images get a screenshot tile, and how many changed between the tile screenshots
// and the scan. A page that adds or moves images after the screenshots, such as a list
// rendered late, leaves those images checked without them; the capture note says so.
globalThis.pageContrast ??= {};

// A compact cross-origin image whose pixels the page cannot read. Used by captureImageTiles.
globalThis.pageContrast.tileImage = e => {
  const src = e.currentSrc || e.src;
  const r = e.getBoundingClientRect();
  return (
    /^https?:/.test(src) &&
    new URL(src).origin !== location.origin &&
    r.width >= 12 &&
    r.height >= 12 &&
    r.width <= 96 &&
    r.height <= 96 &&
    r.left >= 0 &&
    r.right <= innerWidth
  );
};

// tiles: the WeakMap of captured tiles. seen: the WeakSet of images that qualified when the
// screenshots started. scrolled: whether taking them scrolled the page, which makes an
// endless feed load more items. Returns a capture note, or null when nothing changed.
globalThis.pageContrast.tileChanges = (tiles, seen, scrolled) => {
  if (!tiles || !seen) return null;
  let added = 0,
    changed = 0;
  for (const e of document.images) {
    if (!globalThis.pageContrast.tileImage(e)) continue;
    const tile = tiles.get(e);
    if (!tile) {
      if (!seen.has(e)) added++;
      continue;
    }
    const r = e.getBoundingClientRect();
    // A fixed image keeps its place in the viewport rather than in the page.
    const moved =
      (Math.abs(tile.top - r.top - scrollY) >= 1 || Math.abs(tile.left - r.left - scrollX) >= 1) &&
      (Math.abs(tile.viewTop - r.top) >= 1 || Math.abs(tile.viewLeft - r.left) >= 1);
    if (tile.src !== e.currentSrc || tile.width !== r.width || tile.height !== r.height || moved)
      changed++;
  }
  if (!added && !changed) return null;
  const count = (n, what) => n + ' image' + (n === 1 ? ' ' : 's ') + what;
  return (
    'Page changed during the scan: ' +
    [added && count(added, 'appeared'), changed && count(changed, 'moved or changed')]
      .filter(Boolean)
      .join(' and ') +
    ' after the image screenshots, so ' +
    (added + changed === 1 ? 'it was' : 'they were') +
    ' checked without them' +
    (added && scrolled
      ? '. Taking the screenshots scrolls the page, and pages that load more as you scroll add images then'
      : '')
  );
};
