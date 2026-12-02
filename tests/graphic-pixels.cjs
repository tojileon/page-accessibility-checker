// Run with node. Synthetic source and viewport pixel fixtures contain no user data.
const assert = require('node:assert/strict');
require('../extension/color.js');
require('../extension/rendered/icon-analysis.js');
const analyze = globalThis.pageContrast?.analyzeIconPixels;
const white = [255, 255, 255],
  black = [0, 0, 0],
  grey = [145, 145, 145],
  blue = [66, 117, 183];
function fixture(w = 20, h = 20, bg = white) {
  const bytes = new Uint8ClampedArray(w * h * 4);
  function rect(x, y, width, height, color, alpha = 255) {
    for (let yy = y; yy < y + height; yy++)
      for (let xx = x; xx < x + width; xx++) bytes.set([...color, alpha], (yy * w + xx) * 4);
  }
  rect(0, 0, w, h, bg);
  return { rect, read: (settings = {}) => analyze(bytes, w, h, bg, settings) };
}
function mark(icon, color, fringe) {
  icon.rect(7, 7, 6, 6, fringe);
  icon.rect(8, 8, 4, 4, color);
}
{
  const a = fixture();
  mark(a, black, [170, 170, 170]);
  assert.equal(a.read().renderedFloor, 21);
  assert.equal(a.read().verified, false);
  assert.equal(a.read({ source: true }).verified, true);
  assert.equal(a.read({ declaredInk: [black] }).verified, true);
}
{
  const a = fixture(20, 20, black);
  mark(a, white, [90, 90, 90]);
  assert.equal(a.read().renderedFloor, 21, 'Light-on-dark support');
  const b = fixture(20, 20, [241, 241, 241]);
  mark(b, grey, [200, 200, 200]);
  assert.ok(b.read().renderedFloor < 3);
  assert.equal(b.read().verified, false, 'Low antialiased sample needs source corroboration');
}
{
  const a = fixture();
  a.rect(1, 1, 18, 18, blue);
  a.rect(2, 2, 16, 16, white);
  mark(a, black, [140, 140, 140]);
  const result = a.read();
  assert.equal(result.frameRemoved, true);
  assert.deepEqual(result.frameColor, blue);
  assert.deepEqual(result.background, white);
  assert.deepEqual(result.foreground, black);
  assert.equal(result.renderedFloor, 21);
}
{
  const a = fixture();
  a.rect(2, 2, 16, 16, blue);
  a.rect(3, 3, 14, 14, white);
  mark(a, black, [120, 120, 120]);
  a.rect(0, 4, 1, 4, [255, 0, 0]);
  assert.equal(a.read(), null, 'A second mark outside the detected frame must not disappear');
}
{
  for (const color of [blue, [142, 175, 217], [12, 12, 12]]) {
    const a = fixture();
    a.rect(1, 1, 18, 18, blue);
    a.rect(2, 2, 16, 16, white);
    mark(a, black, [140, 140, 140]);
    a.rect(4, 2, 1, 2, color);
    assert.equal(
      a.read({ source: true, declaredInk: [blue, color, black] }),
      null,
      'An additional state mark connected to the frame must remain visible to analysis'
    );
  }
}
{
  const a = fixture();
  mark(a, black, [150, 150, 150]);
  a.rect(12, 9, 5, 1, [200, 200, 200]); // An extended faint arm carries potential meaning.
  assert.equal(a.read().renderedFloor, undefined);
  assert.equal(a.read().verified, false);
  assert.equal(
    a.read({ source: true }).verified,
    false,
    'A solid center cannot stand in for an attached faint source feature'
  );
  const b = fixture();
  mark(b, black, [150, 150, 150]);
  b.rect(3, 3, 2, 2, [220, 220, 220]);
  assert.deepEqual(b.read().coreColors.sort(), [black, [220, 220, 220]].sort());
  assert.equal(b.read().renderedFloor, undefined);
  const c = fixture();
  mark(c, black, [150, 150, 150]);
  c.rect(2, 3, 1, 1, [150, 150, 150]);
  assert.equal(c.read().renderedFloor, undefined, 'Every island needs a sampleable core');
  assert.equal(
    c.read({ source: true }).verified,
    false,
    'Every source island needs a sampleable core'
  );
}
{
  const a = fixture();
  a.rect(0, 0, 10, 10, black);
  assert.equal(a.read(), null, 'Viewport crop cuts through the graphic');
  const b = fixture();
  b.rect(3, 3, 8, 8, black, 128);
  assert.deepEqual(b.read({ source: true }).foreground, [127, 127, 127]);
}
console.log(
  'Icon-pixel contracts passed: frames, light/dark fringes, true source, multiple inks, thin and cropped cues.'
);

{
  const w = 24,
    h = 24,
    back = [241, 241, 241],
    bytes = new Uint8ClampedArray(w * h * 4);
  function pixel(x, y, c) {
    bytes.set([...c, 255], (y * w + x) * 4);
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      pixel(x, y, (x - 12) ** 2 + (y - 12) ** 2 <= 80 ? blue : back);
    }
  for (let y = 9; y <= 14; y++) for (let x = 11; x <= 13; x++) pixel(x, y, white);
  const read = () => globalThis.pageContrast?.enclosedGlyph(bytes, w, h, back);
  assert.deepEqual(read().symbol.foreground, white);
  assert.deepEqual(read().symbol.background, blue);
  assert.deepEqual(read().boundary.background, back);
  pixel(2, 2, [255, 0, 0]);
  assert.equal(read(), null, 'A separate mark beyond the enclosing field invalidates the split');
}
{
  // A small dark square whose smoothed edge renders as an even one-pixel ring between the
  // mark and the surface, as Chrome for Testing draws it. The ring is not a badge.
  const w = 10,
    h = 10,
    back = [255, 255, 255],
    bytes = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const ring = x >= 2 && x <= 7 && y >= 2 && y <= 7;
      const core = x >= 3 && x <= 6 && y >= 3 && y <= 6;
      bytes.set([...(core ? [51, 51, 51] : ring ? [89, 89, 89] : back), 255], (y * w + x) * 4);
    }
  assert.equal(
    globalThis.pageContrast.enclosedGlyph(bytes, w, h, back),
    null,
    'A one-pixel blend ring is a smoothed edge, not an enclosing badge'
  );
}
