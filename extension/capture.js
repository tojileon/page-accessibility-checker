// The bitmap is ephemeral. Only contrast measurements go into reports or storage.
async function withCaptureWindow(tab, capture) {
  // Chrome allows two captures per second across extension popups. Reserve
  // a fresh window before masking any text, including on consecutive scans.
  return navigator.locks.request('page-contrast-viewport', async () => {
    const { lastViewportCapture = 0 } = await chrome.storage.session.get('lastViewportCapture');
    const delay = Math.min(1100, lastViewportCapture + 1100 - Date.now());
    if (delay > 0) await new Promise(done => setTimeout(done, delay));
    if (!(await chrome.tabs.get(tab.id)).active) throw new Error('The active tab changed.');
    await chrome.storage.session.set({ lastViewportCapture: Date.now() });
    try {
      return await capture();
    } finally {
      await chrome.storage.session.set({ lastViewportCapture: Date.now() });
    }
  });
}
// A failed capture degrades the scan to source analysis. Keep the reason so the
// contrast summary and the developer report say why, and log it for the worker console.
// Also called by checker.js and audit-worker.js.
function captureNote(stage, error) {
  const note = stage + ': ' + (error?.message || String(error));
  console.warn('Page Accessibility Checker · ' + note);
  return note;
}
// Throws when no capture is possible. Callers record the reason with captureNote.
// biome-ignore lint/correctness/noUnusedVariables: Called by checker.js and audit-worker.js.
async function captureScanViewport(tab, target, verifyText) {
  const [prepared] = await chrome.scripting.executeScript({
    target,
    func: async () => {
      globalThis.pageContrast?.cleanup?.();
      if (document.visibilityState !== 'visible') return false;
      // Let the previous overlay disappear before capturing the viewport.
      const tick = await new Promise(done => {
        const timer = setTimeout(() => done(false), 250);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            clearTimeout(timer);
            done(true);
          })
        );
      });
      if (!tick) return false;
      const rectangles = new WeakMap();
      function remember(root) {
        for (const e of root.querySelectorAll('*')) {
          const r = e.getBoundingClientRect();
          if (
            r.width > 0 &&
            r.height > 0 &&
            r.bottom > 0 &&
            r.right > 0 &&
            r.top < innerHeight &&
            r.left < innerWidth
          )
            rectangles.set(e, [r.x, r.y, r.width, r.height, e.currentSrc]);
          if (e.shadowRoot) remember(e.shadowRoot);
        }
      }
      remember(document);
      const pose = [
        innerWidth,
        innerHeight,
        scrollX,
        scrollY,
        devicePixelRatio,
        visualViewport?.scale
      ];
      globalThis.pageContrast ??= {};
      globalThis.pageContrast.scanInput ??= {};
      globalThis.pageContrast.scanInput.stableRect = e => {
        if (
          !pose.every(
            (v, i) =>
              v ===
              [innerWidth, innerHeight, scrollX, scrollY, devicePixelRatio, visualViewport?.scale][
                i
              ]
          )
        )
          return false;
        const r = e.getBoundingClientRect();
        return rectangles
          .get(e)
          ?.every((v, i) => v === [r.x, r.y, r.width, r.height, e.currentSrc][i]);
      };
      return document.visibilityState === 'visible' && visualViewport?.scale === 1;
    }
  });
  if (!prepared?.result)
    throw new Error('the page was hidden or zoomed, or the previous results did not close');
  if (!(await chrome.tabs.get(tab.id)).active) throw new Error('the tab became inactive');
  const data = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  if (!(await chrome.tabs.get(tab.id)).active) throw new Error('the tab became inactive');
  // A custom highlight changes glyph paint without reflow or DOM text edits.
  // The second image can reveal the actual background beneath an uncertain run.
  // An independent in-page timeout restores paint even if the popup closes.
  if (!verifyText) return { data, documentId: prepared.documentId, notes: [] };
  const notes = [];
  const docTarget = { ...target, documentIds: [prepared.documentId] };
  let backdrop;
  try {
    const [mask] = await chrome.scripting.executeScript({
      target: docTarget,
      func: async () => {
        if (
          !globalThis.Highlight ||
          !document.body ||
          document.hidden ||
          matchMedia('(forced-colors: active)').matches ||
          getSelection()?.type === 'Range'
        )
          return false;
        globalThis.pageContrast?.restoreInk?.();
        const name = 'contrast-sample-' + crypto.getRandomValues(new Uint32Array(2)).join('-'),
          sheet = new CSSStyleSheet();
        sheet.replaceSync(
          '::highlight(' + name + '){color:transparent!important;text-shadow:none!important}'
        );
        const range = document.createRange();
        range.selectNodeContents(document.body);
        const highlight = new Highlight(range);
        highlight.priority = 2147483647;
        const restore = () => {
          clearTimeout(timer);
          document.removeEventListener('visibilitychange', restore);
          removeEventListener('pagehide', restore);
          CSS.highlights.delete(name);
          document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet);
          delete globalThis.pageContrast?.restoreInk;
        };
        const timer = setTimeout(restore, 500);
        document.addEventListener('visibilitychange', restore, { once: true });
        addEventListener('pagehide', restore, { once: true });
        globalThis.pageContrast ??= {};
        globalThis.pageContrast.restoreInk = restore;
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        CSS.highlights.set(name, highlight);
        await Promise.race([
          new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))),
          new Promise(done => setTimeout(done, 100))
        ]);
        return CSS.highlights.has(name) && !document.hidden;
      }
    });
    if (mask?.result && (await chrome.tabs.get(tab.id)).active) {
      const second = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      if ((await chrome.tabs.get(tab.id)).active) backdrop = second;
    }
  } catch (error) {
    // The first capture still supports individual icon checks.
    notes.push(captureNote('Text-paint capture failed', error));
  } finally {
    const [restored] = await chrome.scripting
      .executeScript({
        target: docTarget,
        func: () => {
          const active = Boolean(globalThis.pageContrast?.restoreInk);
          globalThis.pageContrast?.restoreInk?.();
          return active;
        }
      })
      .catch(error => {
        notes.push(captureNote('Text paint restore could not be confirmed', error));
        return [];
      });
    if (!restored?.result) backdrop = undefined;
  }
  return { data, backdrop, documentId: prepared.documentId, notes };
}
// Bring compact, cross-origin images into the actual viewport in small batches.
// Keep only verified color pairs and return capture notes. The in-page timer also
// restores the scroll position if Chrome closes the popup during a capture.
// biome-ignore lint/correctness/noUnusedVariables: Called by checker.js and audit-worker.js.
async function captureImageTiles(tab, target) {
  const [start] = await chrome.scripting.executeScript({
    target,
    func: () => {
      globalThis.pageContrast?.endTiles?.();
      const pairs = new WeakMap();
      globalThis.pageContrast ??= {};
      globalThis.pageContrast.scanInput ??= {};
      globalThis.pageContrast.scanInput.imageTiles = pairs;
      if (document.hidden || visualViewport?.scale !== 1 || !document.scrollingElement) return [];
      const ox = scrollX,
        oy = scrollY;
      const images = Array.from(document.images).filter(globalThis.pageContrast.tileImage);
      // The scan compares these with the images it finds, for the page-change note.
      globalThis.pageContrast.scanInput.tileCandidates = new WeakSet(images);
      const positions = images.some(e => {
        const r = e.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= innerHeight;
      })
        ? [oy]
        : [];
      for (const top of images.map(e => e.getBoundingClientRect().top + oy).sort((a, b) => a - b)) {
        if (positions.length >= 6) break;
        if (positions.some(p => top >= p && top + 96 <= p + innerHeight)) continue;
        // An image the page cannot scroll to clamps to a position already listed.
        const position = Math.max(
          0,
          Math.min(top - 48, document.scrollingElement.scrollHeight - innerHeight)
        );
        if (!positions.includes(position)) positions.push(position);
      }
      // Scrolling can make a page load more content, which the page-change note explains.
      globalThis.pageContrast.scanInput.tileScrolled = positions.some(p => p !== oy);
      if (!positions.length) return [];
      let timer;
      let masks = [];
      const reveal = () => {
        for (const mask of masks) mask.cancel();
        masks = [];
      };
      const end = event => {
        reveal();
        clearTimeout(timer);
        for (const name of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'pagehide'])
          removeEventListener(name, end, true);
        if (!event) scrollTo({ left: ox, top: oy, behavior: 'instant' });
        delete globalThis.pageContrast?.tilePose;
        delete globalThis.pageContrast?.tileStep;
        delete globalThis.pageContrast?.endTiles;
      };
      globalThis.pageContrast ??= {};
      globalThis.pageContrast.endTiles = end;
      for (const name of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'pagehide'])
        addEventListener(name, end, true);
      timer = setTimeout(end, 4000);
      globalThis.pageContrast ??= {};
      globalThis.pageContrast.tileStep = async (
        top,
        bitmap,
        under,
        group = -1,
        restored,
        first,
        lastTry
      ) => {
        if (document.hidden) {
          end();
          return false;
        }
        clearTimeout(timer);
        timer = setTimeout(end, 4000);
        if (bitmap === null) {
          scrollTo({ top, behavior: 'instant' });
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
          if (!globalThis.pageContrast?.tileStep) return false;
          if (!globalThis.pageContrast?.tileStep || document.hidden) return false;
          globalThis.pageContrast ??= {};
          globalThis.pageContrast.tilePose = {
            x: scrollX,
            y: scrollY,
            w: innerWidth,
            h: innerHeight,
            nodes: images.flatMap(e => {
              const r = e.getBoundingClientRect();
              return r.top >= 0 && r.bottom <= innerHeight && e.complete && e.naturalWidth
                ? [{ e, src: e.currentSrc, x: r.x, y: r.y, w: r.width, h: r.height }]
                : [];
            })
          };
          return true;
        }
        const pose = globalThis.pageContrast?.tilePose;
        const selected = group < 0 ? pose.nodes : pose.groups?.[group];
        if (!selected?.length && group >= 0) return false;
        if (bitmap === 'reveal') {
          reveal();
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
          return !!globalThis.pageContrast?.tileStep;
        }
        if (!under) {
          masks = selected.map(({ e }) =>
            e.animate([{ visibility: 'hidden' }, { visibility: 'hidden' }], { duration: 3500 })
          );
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
          return (
            !!globalThis.pageContrast?.tileStep &&
            selected.every(({ e }) => getComputedStyle(e).visibility === 'hidden')
          );
        }
        reveal();
        // Chrome can return a frame painted before the last scroll, and a stale first
        // capture looks like motion. Motion at an image is retried once, then that
        // image stays unresolved.
        const frames = await globalThis.pageContrast?.compareFrames(first, bitmap, under, selected);
        if (!frames?.same || (!lastTry && frames.moving.includes(true))) return { stale: true };
        const moving = new Set(selected.filter((_, i) => frames.moving[i]).map(({ e }) => e));
        const sample = await globalThis.pageContrast?.rendered(bitmap, under, restored);
        if (
          !globalThis.pageContrast?.tileStep ||
          document.hidden ||
          scrollX !== pose.x ||
          scrollY !== pose.y ||
          innerWidth !== pose.w ||
          innerHeight !== pose.h
        )
          return false;
        const retry = [];
        for (const entry of selected) {
          const { e, src, x, y, w, h } = entry;
          const r = e.getBoundingClientRect();
          if (src !== e.currentSrc || x !== r.x || y !== r.y || w !== r.width || h !== r.height)
            continue;
          const pair = moving.has(e)
            ? { reason: 'The page around the image kept changing between the screenshots.' }
            : sample.imagePair?.(e, true, group >= 0);
          if (group < 0 && pair?.occluded && !pair.foreground) retry.push(entry);
          const previous = pairs.get(e);
          if (!previous?.pair?.foreground || pair?.foreground)
            pairs.set(e, {
              src,
              width: w,
              height: h,
              left: x + scrollX,
              top: y + scrollY,
              viewLeft: x,
              viewTop: y,
              pair
            });
        }
        if (group < 0) {
          // For unresolved overlaps, leave neighboring artwork painted. Each
          // supplemental mask contains only images with disjoint padded boxes.
          pose.groups = [];
          for (const item of retry) {
            let batch = pose.groups.find(entries =>
              entries.every(
                other =>
                  item.x + item.w + 4 < other.x ||
                  other.x + other.w + 4 < item.x ||
                  item.y + item.h + 4 < other.y ||
                  other.y + other.h + 4 < item.y
              )
            );
            if (!batch && pose.groups.length < 3) {
              batch = [];
              pose.groups.push(batch);
            }
            batch?.push(item);
          }
        }
        return { groups: pose.groups.length };
      };
      return positions;
    }
  });
  const notes = [];
  if (!start?.result?.length) return notes;
  const doc = { tabId: target.tabId, documentIds: [start.documentId] };
  // One scroll position: returns true to continue, false to stop, or 'stale' when the
  // screenshots did not show the scrolled page. Two captures with the images shown tell
  // the page's own motion apart from the change made by hiding the images.
  const capturePosition = (top, lastTry) =>
    withCaptureWindow(tab, async () => {
      const [ready] = await chrome.scripting.executeScript({
        target: doc,
        func: t => globalThis.pageContrast?.tileStep?.(t, null),
        args: [top]
      });
      if (!ready?.result || !(await chrome.tabs.get(tab.id)).active) return false;
      const first = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      // captureVisibleTab allows two calls a second.
      await new Promise(done => setTimeout(done, 555));
      if (!(await chrome.tabs.get(tab.id)).active) return false;
      const data = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      if (!(await chrome.tabs.get(tab.id)).active) return false;
      let groupCount = 0;
      for (let group = -1; group < groupCount; group++) {
        if (group >= 0) await new Promise(done => setTimeout(done, 555));
        if (!(await chrome.tabs.get(tab.id)).active) return false;
        const [hidden] = await chrome.scripting.executeScript({
          target: doc,
          func: g => globalThis.pageContrast?.tileStep?.(0, true, null, g),
          args: [group]
        });
        if (!hidden?.result) return false;
        await new Promise(done => setTimeout(done, 555));
        if (!(await chrome.tabs.get(tab.id)).active) return false;
        const under = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
        if (!(await chrome.tabs.get(tab.id)).active) return false;
        let restored = null;
        if (group >= 0) {
          const [shown] = await chrome.scripting.executeScript({
            target: doc,
            func: g => globalThis.pageContrast?.tileStep?.(0, 'reveal', null, g),
            args: [group]
          });
          if (!shown?.result) return false;
          await new Promise(done => setTimeout(done, 555));
          if (!(await chrome.tabs.get(tab.id)).active) return false;
          restored = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
          if (!(await chrome.tabs.get(tab.id)).active) return false;
        }
        const [done] = await chrome.scripting.executeScript({
          target: doc,
          func: (data, under, g, restored, first, lastTry) =>
            globalThis.pageContrast?.tileStep?.(0, data, under, g, restored, first, lastTry),
          args: [data, under, group, restored, first, lastTry]
        });
        if (!done?.result) return false;
        if (done.result.stale) return 'stale';
        groupCount = done.result.groups;
      }
      return true;
    });
  try {
    for (const top of start.result) {
      let more = await capturePosition(top, false);
      if (more === 'stale') more = await capturePosition(top, true);
      if (more === 'stale') {
        notes.push(
          captureNote(
            'Image tile capture incomplete',
            'the screenshots at one scroll position did not match the page twice, so its images stay unresolved'
          )
        );
        continue;
      }
      if (!more) break;
    }
  } finally {
    await chrome.scripting
      .executeScript({
        target: doc,
        func: () => {
          globalThis.pageContrast?.endTiles?.();
          delete globalThis.pageContrast?.tilePose;
        }
      })
      // The in-page timer ends the tiles and restores scrolling if this cannot run.
      .catch(error => captureNote('Image tile cleanup', error));
  }
  return notes;
}
