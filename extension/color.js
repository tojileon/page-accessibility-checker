// WCAG 2 relative luminance and contrast ratio for 8-bit sRGB [r, g, b] colors.
// Shared by the popup's manual measurement, the rendered-pixel sampler and the scanner.
// Load it before rendered.js and the scanner modules (it is first in scan/files.json).
//
// globalThis.pageContrast is the one namespace shared by the contrast scripts in a
// context: modules register on it (color, paint, rendered, ...), callers stage a scan
// in pageContrast.scanInput (consumed by scan.js), and the live overlay keeps its
// session state there (overlay, cleanup, scanSummary, restoreInk, tile capture).
globalThis.pageContrast ??= {};
globalThis.pageContrast.color = (() => {
  const channel = v => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  function ratio(a, b) {
    const x = luminance(a) + 0.05,
      y = luminance(b) + 0.05;
    return Math.max(x, y) / Math.min(x, y);
  }
  // OKLCH [lightness 0–1, chroma, hue in radians], used to suggest a passing
  // color that keeps the measured color's hue. Grays get exactly zero chroma.
  function oklch(color) {
    const [r, g, b] = color.map(channel);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    const chroma = Math.hypot(a, bb);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      chroma < 1e-4 ? 0 : chroma,
      Math.atan2(bb, a)
    ];
  }
  function linearFromOklch([lightness, chroma, hue]) {
    const a = chroma * Math.cos(hue),
      b = chroma * Math.sin(hue);
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    ];
  }
  const inGamut = linear => linear.every(v => v >= -1e-6 && v <= 1 + 1e-6);
  const encode = v => {
    const x = Math.min(1, Math.max(0, v));
    return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
  };
  // The 8-bit sRGB color at this lightness and hue, keeping as much of the
  // chroma as the sRGB gamut allows.
  function fromOklch([lightness, chroma, hue]) {
    let fits = 0,
      exceeds = chroma;
    if (inGamut(linearFromOklch([lightness, chroma, hue]))) fits = chroma;
    else
      for (let step = 0; step < 20; step++) {
        const mid = (fits + exceeds) / 2;
        if (inGamut(linearFromOklch([lightness, mid, hue]))) fits = mid;
        else exceeds = mid;
      }
    return linearFromOklch([lightness, fits, hue]).map(encode);
  }
  return { luminance, ratio, oklch, fromOklch };
})();
