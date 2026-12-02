// Chrome can return a viewport frame painted before the last scroll. Image tiles must
// retry that position, and never measure an image from a frame of a different scroll.
// Something moving on the page also changes between captures. Motion away from the image,
// small or large, must not block its measurement. Motion beside the image is retried once,
// then leaves only that image unresolved, with a reason and no capture note.
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const dir = path.join(__dirname, '../extension');
const html = `<!doctype html><title>Tiles</title><style>
  body{margin:0;background:white;font:16px Arial}
  .top{height:1400px;background:repeating-linear-gradient(#1d3557 0 40px,#e63946 40px 80px)}
  .tail{height:1600px}
  #motion{display:none;position:fixed;right:20px;top:20px;background:#1d3557}
  #motion.on,#near.on{background:#f4a261}
  #near{display:none;width:20px;height:20px;background:#1d3557;vertical-align:top}
  button{border:0;padding:4px;background:white}
</style><div class="top"></div><button aria-label="Strong"><img alt="" width="32" height="32" src="http://img.test/strong.svg"></button><span id="near"></span><div class="tail"></div><div id="motion"></div>`;
const icon =
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="white"/><rect x="7" y="7" width="18" height="18" fill="#333333"/></svg>';

async function run() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.route('http://localhost/tiles', route =>
      route.fulfill({ contentType: 'text/html', body: html })
    );
    await page.route('http://img.test/strong.svg', route =>
      route.fulfill({ contentType: 'image/svg+xml', body: icon })
    );
    await page.goto('http://localhost/tiles');
    await page.evaluate(() => Promise.all(Array.from(document.images, i => i.decode())));
    for (const file of [...scriptGroup('rendered', dir), 'capture.js'])
      await page.addScriptTag({ path: path.join(dir, file) });
    // A frame of the page before scrolling down to the image.
    const before = 'data:image/png;base64,' + (await page.screenshot()).toString('base64');
    let stale = 'never';
    let staleFrames = 0;
    await page.exposeFunction('captureForTest', async afterScroll => {
      if (afterScroll && (stale === 'always' || (stale === 'once' && !staleFrames))) {
        staleFrames++;
        return before;
      }
      const shot = 'data:image/png;base64,' + (await page.screenshot()).toString('base64');
      // The moving element looks different in every capture.
      await page.evaluate(() => {
        for (const id of ['motion', 'near']) document.getElementById(id).classList.toggle('on');
      });
      return shot;
    });
    // The extension APIs captureImageTiles uses, running in this page.
    await page.evaluate(() => {
      let afterScroll = false;
      globalThis.chrome = {
        scripting: {
          executeScript: async ({ func, args = [] }) => {
            if (String(func).includes('tileStep?.(t, null)')) {
              afterScroll = true;
              globalThis.scrolls = (globalThis.scrolls || 0) + 1;
            }
            return [{ result: await func(...args), documentId: 'doc' }];
          }
        },
        tabs: {
          get: async () => ({ id: 1, windowId: 1, active: true }),
          captureVisibleTab: async () => {
            const first = afterScroll;
            afterScroll = false;
            return globalThis.captureForTest(first);
          }
        },
        storage: { session: { get: async () => ({}), set: async () => {} } }
      };
    });
    async function tiles(mode) {
      stale = mode;
      staleFrames = 0;
      await page.evaluate(() => scrollTo(0, 0));
      return page.evaluate(async () => {
        const notes = await globalThis.captureImageTiles(
          { id: 1, windowId: 1 },
          { tabId: 1, documentIds: ['doc'] }
        );
        const tile = globalThis.pageContrast.scanInput.imageTiles.get(document.images[0]);
        const { tileScrolled } = globalThis.pageContrast.scanInput;
        return { notes, pair: tile?.pair, scrollY, tileScrolled };
      });
    }

    const fresh = await tiles('never');
    assert.deepEqual(fresh.notes, []);
    assert.equal(fresh.tileScrolled, true, 'the image is below the viewport, so capture scrolls');
    assert.deepEqual(fresh.pair?.foreground, [51, 51, 51], JSON.stringify(fresh.pair));
    assert.deepEqual(fresh.pair?.background, [255, 255, 255]);

    const once = await tiles('once');
    assert.equal(staleFrames, 1, 'the first frame after the scroll is stale');
    assert.deepEqual(once.notes, [], 'a single stale frame is retried');
    assert.deepEqual(once.pair?.foreground, [51, 51, 51], JSON.stringify(once.pair));

    const always = await tiles('always');
    assert.equal(staleFrames, 2, 'the position is attempted twice');
    assert.equal(always.pair, undefined, 'a stale frame must not produce a measurement');
    assert.equal(always.notes.length, 1);
    assert.match(always.notes[0], /^Image tile capture incomplete: /);
    assert.equal(always.scrollY, 0, 'scrolling is restored');

    // Motion away from the image is left out of the comparison, whatever its size.
    const show = (id, style) =>
      page.evaluate(
        ([id, style]) => Object.assign(document.getElementById(id).style, style),
        [id, style]
      );
    for (const [name, width, height] of [
      ['spinner', 48, 48],
      ['banner', 400, 150]
    ]) {
      await show('motion', { display: 'block', width: width + 'px', height: height + 'px' });
      const moving = await tiles('never');
      assert.deepEqual(moving.notes, [], `a moving ${name} away from the image adds no note`);
      assert.deepEqual(
        moving.pair?.foreground,
        [51, 51, 51],
        name + ' ' + JSON.stringify(moving.pair)
      );
      assert.deepEqual(moving.pair?.background, [255, 255, 255]);
    }

    // Motion beside the image: retried once, then only that image stays unresolved.
    await show('motion', { display: 'none' });
    await show('near', { display: 'inline-block' });
    await page.evaluate(() => {
      globalThis.scrolls = 0;
    });
    const near = await tiles('never');
    assert.equal(await page.evaluate(() => globalThis.scrolls), 2, 'the position is retried once');
    assert.equal(
      near.pair?.foreground,
      undefined,
      'motion beside the image blocks its measurement'
    );
    assert.match(near.pair?.reason ?? '', /kept changing/);
    assert.deepEqual(near.notes, [], 'the image has its own reason, so no capture note');

    // A page that does not scroll, with more images inside an inner scroller: every one
    // clamps to the top, which is captured once.
    await show('near', { display: 'none' });
    await page.evaluate(() => {
      const inner = document.createElement('div');
      inner.style.cssText = 'height:200px;overflow:auto';
      inner.innerHTML =
        '<div style="height:900px"></div>' +
        [1, 2, 3]
          .map(
            i =>
              `<img alt="" width="32" height="32" src="http://img.test/strong.svg" style="display:block;margin-top:${i * 400}px">`
          )
          .join('');
      const { body } = document;
      body.replaceChildren(
        document.querySelector('button'),
        document.getElementById('near'),
        document.getElementById('motion'),
        inner
      );
      globalThis.scrolls = 0;
      return Promise.all(Array.from(document.images, i => i.decode()));
    });
    const flat = await tiles('never');
    assert.equal(
      await page.evaluate(() => document.scrollingElement.scrollHeight <= innerHeight),
      true,
      'the page itself cannot scroll'
    );
    assert.equal(await page.evaluate(() => globalThis.scrolls), 1, 'one position is captured once');
    assert.equal(flat.tileScrolled, false, 'the only position is where the page already was');
    assert.deepEqual(flat.pair?.foreground, [51, 51, 51], JSON.stringify(flat.pair));

    // Images added or changed after the screenshots are counted for the capture note.
    // Images the page could not scroll to were there from the start, so they are not.
    const changes = scrolled =>
      page.evaluate(scrolled => {
        const { imageTiles, tileCandidates } = globalThis.pageContrast.scanInput;
        return globalThis.pageContrast.tileChanges(imageTiles, tileCandidates, scrolled);
      }, scrolled);
    assert.equal(await changes(), null, 'nothing changed');
    await page.evaluate(() => {
      const late = new Image(32, 32);
      late.alt = '';
      late.src = 'http://img.test/strong.svg';
      document.body.prepend(late);
    });
    assert.equal(
      await changes(),
      'Page changed during the scan: 1 image appeared and 1 image moved or changed after the image screenshots, so they were checked without them'
    );
    // When capture scrolled, new images may be an endless feed loading more.
    assert.match(
      await changes(true),
      /checked without them\. Taking the screenshots scrolls the page, and pages that load more as you scroll add images then$/
    );
    await page.evaluate(() => {
      document.images[0].remove();
      document.images[0].width = 40;
    });
    assert.match(await changes(), /: 1 image moved or changed after .*, so it was checked/);
    assert.doesNotMatch(
      await changes(true),
      /scroll/,
      'a changed image is not explained by scrolling'
    );
    console.log(
      'Stale tile frames: a fresh capture measures the image, one stale frame is retried, repeated stale frames leave it unmeasured with a capture note, motion away from the image is ignored, motion beside it leaves only that image unresolved, a page that does not scroll is captured once, and images added or changed afterwards are counted.'
    );
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exit(1);
});
