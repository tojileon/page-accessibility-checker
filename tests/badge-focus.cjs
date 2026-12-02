const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');

const extension = path.resolve(process.argv[2] || 'extension');
const output = process.argv[3];
const baseline = process.argv.includes('--baseline');
const viewport = { width: 1000, height: 760 };
const cases = [
  {
    name: 'Original matching background at top edge',
    background: '#973a23',
    color: 'white',
    top: 0,
    badgeClass: 'pass'
  },
  { name: 'Light background', background: 'white', color: '#bbb', top: 60, badgeClass: 'fail' },
  { name: 'Dark background', background: '#151515', color: 'white', top: 60, badgeClass: 'pass' },
  {
    name: 'Mixed background',
    background: 'repeating-linear-gradient(45deg, white 0 6px, #151515 6px 12px)',
    color: 'white',
    top: 60,
    badgeClass: 'review'
  },
  {
    name: 'Light forced colors at top edge',
    background: '#973a23',
    color: 'white',
    top: 0,
    forced: true
  },
  {
    name: 'Dark forced colors at top edge',
    background: '#973a23',
    color: 'white',
    top: 0,
    forced: true,
    dark: true
  }
];

function fixture({ background, color, top }) {
  return `<!doctype html><html lang="en"><title>Focus paint fixture</title>
    <style>html,body,main,button{background:${background}}body{margin:0;padding:100px 10px;color:${color}}
      button{font:16px system-ui;color:${color};border:0;padding:8px;display:block;margin:34px}</style>
    <main><h1>Marker test</h1><button style="position:absolute;left:100px;top:${top}px;width:14px;height:14px;margin:0;padding:0;font:10px system-ui" aria-label="First">F</button><button>Second</button></main></html>`;
}

// Decode the two Chrome screenshots. Measure actual paint changes independently
// in the badge interior and across the two outer bands, clear of the glyphs.
async function measurePixels({ images, box, clip }) {
  const frames = await Promise.all(
    images.map(async data => {
      const bitmap = await createImageBitmap(
        await (await fetch('data:image/png;base64,' + data)).blob()
      );
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    })
  );
  function rgb(frame, x, y) {
    const offset = 4 * (Math.floor(y - clip.y) * clip.width + Math.floor(x - clip.x));
    return Array.from(frames[frame].slice(offset, offset + 3));
  }
  function luminance(color) {
    const linear = color.map(byte => {
      const v = byte / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  }
  function contrast(a, b) {
    const aLum = luminance(a),
      bLum = luminance(b);
    return (Math.max(aLum, bLum) + 0.05) / (Math.min(aLum, bLum) + 0.05);
  }
  let changedPixels = 0;
  for (let i = 0; i < frames[0].length; i += 4) {
    if (
      frames[0][i] !== frames[1][i] ||
      frames[0][i + 1] !== frames[1][i + 1] ||
      frames[0][i + 2] !== frames[1][i + 2]
    )
      changedPixels++;
  }
  const bottom = box.y + box.height,
    right = box.x + box.width;
  let interiorPixelsAtLeast3 = 0;
  for (let x = Math.ceil(box.x + 3); x < Math.floor(right - 3); x++) {
    if (contrast(rgb(0, x, bottom - 3), rgb(1, x, bottom - 3)) >= 3) interiorPixelsAtLeast3++;
  }
  const y = box.y + box.height / 2,
    x = box.x + box.width / 2;
  const outerPair = [rgb(1, right + 1, y), rgb(1, right + 4, y)];
  const innerPair = [rgb(0, x, bottom - 3), rgb(1, x, bottom - 3)];
  return {
    changedPixels,
    interiorPixelsAtLeast3,
    innerPair,
    interiorRatio: contrast(...innerPair),
    outerPair,
    outerRatio: contrast(...outerPair)
  };
}

async function check(browser, scenario) {
  const page = await browser.newPage({
    viewport,
    deviceScaleFactor: 1,
    forcedColors: scenario.forced ? 'active' : 'none',
    colorScheme: scenario.dark ? 'dark' : 'light'
  });
  try {
    await page.setContent(fixture(scenario));
    // Older release fixtures have the overlay built into scan.js.
    for (const file of scriptGroup('resultsOverlay', extension))
      if (fs.existsSync(path.join(extension, file)))
        await page.addScriptTag({ path: path.join(extension, file) });
    await page.addScriptTag({ path: path.join(extension, 'reports.js') });
    await page.evaluate(readScanner(extension));
    await page.getByRole('complementary', { name: 'Contrast results' }).waitFor();
    await page.mouse.move(990, 2);
    const badge = page.locator('button.badge:visible').first();
    if (scenario.badgeClass) {
      assert.ok(
        await badge.evaluate((el, expected) => el.classList.contains(expected), scenario.badgeClass)
      );
    }
    const box = await badge.boundingBox();
    assert.ok(box && box.width >= 24 && box.height >= 24);
    if (scenario.top === 0) assert.equal(box.y, 0, 'test badge must touch the edge');
    const x = Math.max(0, Math.floor(box.x) - 8),
      y = Math.max(0, Math.floor(box.y) - 8);
    const clip = {
      x,
      y,
      width: Math.ceil(box.x + box.width) + 8 - x,
      height: Math.ceil(box.y + box.height) + 8 - y
    };
    await badge.focus();
    await page.keyboard.press('Tab');
    const active = el => el === el.getRootNode().activeElement;
    assert.equal(await badge.evaluate(active), false);
    const before = await page.screenshot({ clip });
    await page.keyboard.press('Shift+Tab');
    assert.equal(await badge.evaluate(active), true);
    assert.equal(await badge.evaluate(el => el.matches(':focus-visible')), true);
    assert.deepEqual(await badge.boundingBox(), box);
    const after = await page.screenshot({ clip });
    const pixels = await page.evaluate(measurePixels, {
      images: [before, after].map(png => png.toString('base64')),
      box,
      clip
    });
    const name = await badge.innerText();
    const forcedColors = await page.evaluate(() => matchMedia('(forced-colors:active)').matches);
    assert.equal(forcedColors, Boolean(scenario.forced));
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').waitFor({ timeout: 2000 });
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden', timeout: 2000 });
    assert.equal(await badge.evaluate(active), true, 'Escape must return to the badge');
    const row = {
      scenario: scenario.name,
      name,
      box,
      forcedColors,
      ...pixels,
      keyboard: 'Tab away, Shift+Tab back, Enter opens dialog, Escape restores badge focus'
    };
    console.log(JSON.stringify(row));
    if (baseline) {
      assert.equal(
        pixels.changedPixels,
        0,
        'original matching background should reproduce the defect'
      );
    } else {
      assert.ok(pixels.outerRatio >= 3, 'adjacent outer ring colors must reach 3:1');
      assert.ok(pixels.interiorRatio >= 3, 'interior stripe must change by at least 3:1');
      assert.ok(
        pixels.interiorPixelsAtLeast3 >= Math.floor(box.width - 8),
        'stripe must span the opaque badge'
      );
      if (output && scenario === cases[0]) {
        const directory = path.dirname(output);
        fs.writeFileSync(path.join(directory, 'badge-unfocused.png'), before);
        fs.writeFileSync(path.join(directory, 'badge-focused.png'), after);
      }
    }
    return row;
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  try {
    const results = [];
    for (const scenario of baseline ? cases.slice(0, 1) : cases)
      results.push(await check(browser, scenario));
    const evidence = {
      chrome: browser.version(),
      os: [os.type(), os.release(), os.arch()],
      viewport,
      packageVersion: JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json'))).version,
      results
    };
    if (output) fs.writeFileSync(output, JSON.stringify(evidence, null, 2) + '\n');
  } finally {
    await browser.close();
  }
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
