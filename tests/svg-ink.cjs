// PLAYWRIGHT_CORE and CHROME_BIN can point at existing local installations.
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage();
    const requests = new Map();
    const svg = contents =>
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">' + contents + '</svg>';
    const good = svg(
      '<g fill="#919191"><circle cx="8" cy="8" r="4"/><path d="M3 16h10v2H3z"/></g>'
    );
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      const key = url.hostname + url.pathname;
      requests.set(key, (requests.get(key) || 0) + 1);
      if (url.pathname === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><p>Image source checks</p>'
        });
      if (url.pathname === '/redirect.svg' && route.request().resourceType() === 'fetch')
        return route.fulfill({ status: 302, headers: { location: '/destination.svg' } });
      return route.fulfill({ contentType: 'image/svg+xml', body: good });
    });
    await page.goto('http://localhost/');
    await page.addScriptTag({ path: path.join(__dirname, '../extension/svg-ink.js') });
    const results = await page.evaluate(async () => {
      const read = globalThis.pageContrast?.svgInkReader();
      async function image(url) {
        const e = new Image();
        e.src = url;
        try {
          await e.decode();
        } catch {
          throw Error('Cannot decode fixture ' + url.slice(0, 140));
        }
        return e;
      }
      const a = await image('/resources/table.svg.xhtml?ln=icons');
      const first = await Promise.all([read(a), read(a), read(a)]);
      const resources = await read(await image('/resources/file.xhtml?name=sort.svg'));
      const inline = contents =>
        'data:image/svg+xml,' +
        encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">' + contents + '</svg>'
        );
      const from = async contents => read(await image(inline(contents)));
      const multicolorImage = await image(
        inline('<circle r="5"/><path d="M2 2h3v3z" fill="#fff"/>')
      );
      const [mixed, palette] = await Promise.all([
        read(multicolorImage),
        read.palette(multicolorImage)
      ]);
      const styled = await from(
        '<g style="stroke: #abc; stroke-width:0;fill:#123;opacity:1"><rect style=" fill : #919191; stroke: none;" fill="black" width="9" height="9"/></g>'
      );
      const fragment = await read(await image('/resources/fragment.svg#view1'));
      const invalidStyles = await Promise.all(
        [
          'filter:none',
          'fill:#abc!important',
          'fill:#abc;fill:#abc',
          'fill:#abc; ;',
          'stroke-opacity:.3',
          'fill:var(--x)',
          'stroke@none'
        ].map(s => from('<rect width="9" height="9" style="' + s + '"/>'))
      );
      const classes = await from(
        '<defs><style>.tone{fill:red}.tone{fill:#919191}</style><clipPath id="c"><rect width="8" height="8" fill="blue"/></clipPath></defs><g clip-path="url(#c)" class="tone"><rect width="10" height="10"/></g>'
      );
      const override = await from(
        '<style>.tone{fill:red}</style><rect class="tone" style="fill:#abc" width="7" height="8"/>'
      );
      const media = await from(
        '<style>@media (prefers-color-scheme:dark){.tone{fill:red}}</style><rect class="tone" width="7" height="8"/>'
      );
      const css = await from('<style>path{fill:red}</style><path d="M2 2h3v3z"/>');
      const alpha = await from('<rect fill-opacity=".5" width="10" height="10"/>');
      const dynamic = await from(
        '<circle r="4"><animate attributeName="fill" values="red;blue" dur="2s"/></circle>'
      );
      const defaultInk = await from('<path d="M2 2h3v3z"/>');
      const noStroke = await from(
        '<rect width="9" height="9" fill="#abc" stroke="#fff" stroke-width="0"/>'
      );
      const foreign = await read(await image('http://other.test/external.svg'));
      const redirect = await read(await image('/redirect.svg'));
      const inactive = await read(new Image());
      const oversized = await from('<desc>' + ' '.repeat(135000) + '</desc><circle r="1"/>');
      return {
        first,
        resources,
        mixed,
        palette,
        styled,
        fragment,
        invalidStyles,
        classes,
        override,
        media,
        css,
        alpha,
        dynamic,
        defaultInk,
        noStroke,
        foreign,
        redirect,
        inactive,
        oversized
      };
    });
    const gray = [145, 145, 145];
    assert.deepEqual(results.first, [gray, gray, gray]);
    assert.deepEqual(results.resources, gray);
    assert.deepEqual(results.defaultInk, [0, 0, 0]);
    assert.deepEqual(results.noStroke, [170, 187, 204]);
    assert.deepEqual(results.palette, [
      [0, 0, 0],
      [255, 255, 255]
    ]);
    assert.deepEqual(results.styled, gray);
    assert.deepEqual(results.classes, gray);
    assert.deepEqual(results.override, [170, 187, 204]);
    assert.equal(results.media, null);
    assert.ok(results.invalidStyles.every(v => v === null));
    for (const k of [
      'mixed',
      'fragment',
      'css',
      'alpha',
      'dynamic',
      'foreign',
      'redirect',
      'inactive',
      'oversized'
    ])
      assert.equal(results[k], null, k);
    assert.equal(
      requests.get('localhost/resources/table.svg.xhtml'),
      2,
      'Original plus one read shared by three callers'
    );
    assert.equal(requests.get('other.test/external.svg'), 1, 'Only original browser image load');
    assert.equal(
      requests.get('localhost/resources/fragment.svg'),
      1,
      'No second request for a view fragment'
    );
    assert.equal(
      requests.get('localhost/destination.svg') || 0,
      0,
      'Reader did not follow the redirect'
    );
    console.log(
      'Static SVG ink: JSF resources, inline paint inheritance, source defaults, concurrent reuse, unsafe/complex and oversized cases passed.'
    );
  } finally {
    await browser.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
