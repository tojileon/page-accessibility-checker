// Only cache-backed, single-colour rasters with full coverage can resolve
// offscreen paint. A cold cache must not cause an extra network request.
const assert = require('node:assert/strict');
const http = require('node:http');
const { chromium } = require('playwright-core');
const readScanner = require('../scripts/read-scanner.cjs');

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  const requests = new Map();
  const assets = {};
  const server = http.createServer((req, res) => {
    requests.set(req.url, (requests.get(req.url) || 0) + 1);
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<!doctype html><html lang="en"><title>Backgrounds</title><style>
      body{padding-top:1800px} p{margin:0;padding:10px;background:black url(/solid) repeat-y 2px 0;color:black;font:16px Arial}
      #faint{color:#999} #edge{padding-left:250px}
      #scaled{background-size:cover} #pattern{background-image:url(/mixed)}
      #missing{background-image:url(/uncached)}
      </style><p id="good">Dark on white</p><p id="faint">Grey on white</p>
      <p id="edge">Crosses the edge</p><p id="scaled">Scaled</p>
      <p id="pattern">Patterned</p><p id="missing">Uncached</p></html>`);
    } else if (assets[req.url]) {
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': assets[req.url].length,
        'Cache-Control': req.url === '/uncached' ? 'no-store' : 'public, max-age=3600'
      });
      res.end(assets[req.url]);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  try {
    const page = await browser.newPage();
    const [white, mixed] = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 4;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 256, 4);
      const solid = canvas.toDataURL();
      ctx.clearRect(200, 3, 1, 1);
      return [solid, canvas.toDataURL()];
    });
    assets['/solid'] = assets['/uncached'] = Buffer.from(white.split(',')[1], 'base64');
    assets['/mixed'] = Buffer.from(mixed.split(',')[1], 'base64');
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.evaluate(() => {
      window.observed = {};
      window.wcagAudit = {
        contrast(id, node, label, result) {
          if (id === 'text') window.observed[node.id] = result.status;
        }
      };
      window.pageContrast = { scanInput: { options: { mode: 'scan', auditChecks: ['text'] } } };
    });
    await page.evaluate(readScanner());
    assert.deepEqual(await page.evaluate(() => window.observed), {
      good: 'Pass',
      faint: 'Fail',
      edge: 'Review needed',
      scaled: 'Review needed',
      pattern: 'Review needed',
      missing: 'Review needed'
    });
    for (const url of Object.keys(assets)) assert.equal(requests.get(url), 1, url);
    console.log('Solid cached backdrops, edge cases and request counts verified.');
  } finally {
    await browser.close();
    server.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
