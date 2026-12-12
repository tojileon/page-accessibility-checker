// Generate Chrome Web Store promo tiles using the same live demo as the screenshots.
// Usage: node scripts/store-promo.cjs [output directory]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser } = require('./agent-browser.cjs');
const { capture, icon } = require('./store-screenshots.cjs');

const output = path.resolve(process.argv[2] || 'store');
const base = `
  html,body{margin:0;overflow:hidden;height:100%}
  body{position:relative;color:#191d36;font-family:system-ui,sans-serif;
    background:linear-gradient(125deg,#fffaf2,#ffe5d0 57%,#ffaf91)}
  body::before{content:'';position:absolute;width:39vw;height:39vw;border-radius:50%;
    right:-9vw;bottom:-17vw;background:#ff825fbd;box-shadow:0 0 0 5vw #ff825f60,0 0 0 7vw #ff825f26}
  main{position:absolute;inset:0 auto 0 64px;width:552px;display:flex;flex-direction:column;justify-content:center}
  main img{width:96px;height:96px}
  h1{margin:26px 0 0;font-size:62px;font-weight:730;letter-spacing:-.025em;line-height:1.03}
  p{margin:20px 0 0;font-size:26px;line-height:1.35;font-weight:490;color:#39394d;text-wrap:balance}
  body>img{position:absolute;top:50%;transform:translateY(-50%);box-shadow:0 24px 48px -15px #1916313d,0 5px 12px #1916310d,0 0 0 1px #19163112}
  .event{left:636px;width:380px;border-radius:14px}
  .panel{right:48px;width:312px;border-radius:8px}
  @media(max-width:500px){
    body::before{right:-17vw;bottom:-13vw}
    main{left:28px;width:384px}
    main img{width:70px;height:70px}
    h1{margin-top:18px;font-size:39px}
    p{margin-top:14px;font-size:19px}
  }`;

async function render(page, width, height, file, tagline, shots) {
  await page.setViewportSize({ width, height });
  const example = shots
    ? `<img class="event" src="${shots.event}"><img class="panel" src="${shots.results}">`
    : '';
  await page.setContent(`<!doctype html><html lang="en"><meta charset="utf-8"><style>${base}</style>
    <main><img src="${icon}"><h1>Page Accessibility<br>Checker</h1><p>${tagline}</p></main>${example}</html>`);
  const fits = await page.evaluate(async () => {
    await Promise.all(Array.from(document.images, img => img.decode()));
    const title = document.querySelector('h1');
    return (
      title.offsetHeight <= 2.01 * parseFloat(getComputedStyle(title).lineHeight) &&
      [...document.querySelectorAll('img,h1,p')].every(el => {
        const box = el.getBoundingClientRect();
        return box.top >= 12 && box.bottom <= innerHeight - 12 && box.right <= innerWidth - 12;
      })
    );
  });
  assert(fits, 'Check spacing on ' + file);
  await page.screenshot({ path: path.join(output, file) });
  console.log(file);
}

withBrowser(async (browser, extension) => {
  const shots = await capture(browser, extension, { overviewOnly: true });
  fs.mkdirSync(output, { recursive: true });
  const page = await browser.contexts()[0].newPage();
  await render(page, 440, 280, 'promo-small.png', 'WCAG 2.2 checks for developers');
  await render(
    page,
    1400,
    560,
    'promo-marquee.png',
    'WCAG 2.2 checks, contrast previews and developer reports',
    shots
  );
  await page.close();
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
