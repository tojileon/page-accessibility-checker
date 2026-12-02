// Renders the Chrome Web Store promo tiles from the extension icon and the icon's
// own colours, coral #ff8969 and dark brown #33190f (7:1): the small tile
// (440 x 280) and the marquee (1400 x 560), which also shows a crop of the first
// store screenshot. Run scripts/store-screenshots.cjs first if that is missing.
// Usage: node scripts/store-promo.cjs [output directory]
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const dataUrl = file => 'data:image/png;base64,' + fs.readFileSync(file).toString('base64');
const name = 'Page Accessibility Checker';
const tagline = 'WCAG 2.2 checks, contrast and developer reports';
const base = `html,body{margin:0;overflow:hidden}
  body{background:#ff8969;color:#33190f;font-family:system-ui,"Segoe UI",sans-serif;box-sizing:border-box}
  img{width:128px;height:128px;flex:none}
  h1{margin:0;font-weight:800;letter-spacing:-.02em}
  p{font-weight:600}`;

function small(icon) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><style>${base}
    html,body{width:440px;height:280px}
    body{display:flex;align-items:center;gap:26px;padding:0 32px}
    h1{font-size:31px;line-height:1.08}
    p{margin:12px 0 0;font-size:16px;line-height:1.35}
  </style><img src="${icon}" alt=""><div><h1>${name}</h1><p>${tagline}</p></div></html>`;
}

// The screenshot is 1280 x 800 with its caption band above y = 104. Show the
// whole browser view below it (x 40 to 1240), scaled to 60 percent.
function marquee(icon, screenshot) {
  const scale = 0.6;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><style>${base}
    html,body{width:1400px;height:560px}
    body{position:relative}
    .text{position:absolute;left:72px;top:0;bottom:0;width:540px;display:flex;flex-direction:column;justify-content:center}
    h1{margin-top:28px;font-size:60px;line-height:1.04}
    p{margin:20px 0 0;font-size:26px;line-height:1.35;text-wrap:balance}
    .shot{position:absolute;left:640px;top:${Math.round((560 - 672 * scale) / 2)}px;width:${Math.round(1200 * scale)}px;height:${Math.round(672 * scale)}px;
      border-radius:14px;box-shadow:0 18px 48px #33190f66,0 0 0 2px #33190f;
      background:url(${screenshot}) ${-40 * scale}px ${-104 * scale}px / ${1280 * scale}px ${800 * scale}px no-repeat}
  </style><div class="text"><img src="${icon}" alt=""><h1>${name}</h1><p>${tagline}</p></div>
  <div class="shot"></div></html>`;
}

async function render(browser, html, width, height, file) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: file });
  await page.close();
  console.log(file);
}

async function main() {
  const output = path.resolve(process.argv[2] || 'store');
  fs.mkdirSync(output, { recursive: true });
  const root = path.join(__dirname, '..');
  const icon = dataUrl(path.join(root, 'extension/icons/checker-128.png'));
  const screenshot = dataUrl(path.join(root, 'store/screenshots/1-results.png'));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined });
  try {
    await render(browser, small(icon), 440, 280, path.join(output, 'promo-small.png'));
    await render(
      browser,
      marquee(icon, screenshot),
      1400,
      560,
      path.join(output, 'promo-marquee.png')
    );
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
