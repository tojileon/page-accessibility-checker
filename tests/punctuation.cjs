const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const scriptGroup = require('../scripts/script-group.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const ext = process.argv[2] || path.join(__dirname, '../extension');
const previous = require(path.join(ext, 'manifest.json')).version === '1.18.0';
const archive = require('./fixtures/hn-inventory-1.17.0.json');
const elements = new Map(archive.rows.map(e => [e.path, e]));
const pairs = archive.rows.filter(e => e.text.map(t => t.t).join(' ') === '( )');
const esc = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const stories = pairs.map(e => {
  const story = elements.get(e.path.slice(0, e.path.lastIndexOf('/')) + '/1');
  const source = elements.get(e.path + '/1');
  return (
    '<div><a href="' +
    esc(story.href) +
    '">' +
    esc(story.inner) +
    '</a> <span>(<a href="' +
    esc(source.href) +
    '">' +
    esc(source.inner) +
    '</a>)</span></div>'
  );
});
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18"><path fill="white" d="M2 2h4l3 5 3-5h4l-5 9v5H7v-5z"/></svg>';
const image =
  '<img width="18" height="18" src="data:image/svg+xml,' + encodeURIComponent(svg) + '">';
const link = name => '<a href="/' + name + '">' + name + '</a>';

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || chromium.executablePath()
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 600 } });
    await page.route('https://fixture.test/', r =>
      r.fulfill({
        contentType: 'text/html',
        body: `
      <!doctype html><meta charset="utf-8"><title>Example Gazette</title><style>
      body { background:#f6f6ef; color:#828282; font:14px Arial }
      button, a, code, label { color:inherit; font:inherit }
      header { background:#f60; display:flex; gap:4px; align-items:center }
      .donations { color:#909091; background:white } .action {background:#f60}
      </style><header><a href="/" aria-label="Site mark">${image}</a>${link('Example Gazette')}</header>
      <a class="action" href="/alerts" aria-label="Alerts">${image}</a>
      ${stories.join('')}
      <div class="donations">${link('Give')} <span class="actions-divider">|</span> ${link('Already donated')}</div>
      <button aria-label="Options">…</button><button>|</button><button>(</button><button>)</button>
      <div>−4</div><div>…</div><label>*</label><code>${link('a')} | ${link('b')} | ${link('c')}</code>
      <p>${link('One')} | ${link('Two')}</p>
      <div>${link('Alpha')} <span>(${link('unrelated.example')})</span></div>
      <div>|${link('Unpaired')}</div>
      <div>${['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'].map(link).join(' | ')}</div>`
      })
    );
    await page.goto('https://fixture.test/');
    await page.evaluate(() => Promise.all(Array.from(document.images, img => img.decode())));
    for (const file of [
      'comparison.js',
      'reports.js',
      ...scriptGroup('rendered', ext),
      'reuse.js',
      'svg-ink.js'
    ]) {
      await page.addScriptTag({ path: path.join(ext, file) });
    }
    const source = readScanner(ext);
    const shot = 'data:image/png;base64,' + (await page.screenshot()).toString('base64');
    async function scan(reuse) {
      await page.evaluate(
        ({ reuse, shot }) => {
          globalThis.pageContrast = {
            ...globalThis.pageContrast,
            scanInput: { options: { mode: 'scan', reuse }, image: shot, stableRect: () => true }
          };
        },
        { reuse, shot }
      );
      return page.evaluate(source);
    }
    const rows = await scan(false);
    assert.deepEqual(await scan(true), rows);
    const header = row =>
      row.split('\n')[0].match(/^\d+\. (.*) \| (Pass|Fail|Review needed|Exempt)$/);
    const named = name => rows.filter(r => header(r)[1] === name);
    const status = row => header(row)[2];
    const assertStatus = (row, expected) => {
      assert.ok(row);
      assert.equal(status(row), expected, row);
    };
    const delimiters = named('Text · ( )');
    assert.equal(delimiters.length, 30);
    assert.equal(pairs.length, 29);
    delimiters.slice(0, 29).forEach(r => assertStatus(r, previous ? 'Fail' : 'Exempt'));
    assertStatus(delimiters.at(-1), 'Fail');
    const footer = named('Text · | | | | | | |')[0];
    const bars = rows.filter(r => /^\d+\. Text · \| \| (?:Exempt|Fail)\n/.test(r));
    assert.equal(bars.length, 2);
    const mark = named('Site mark')[0];
    assertStatus(footer, previous ? 'Fail' : 'Exempt');
    assertStatus(bars[0], previous ? 'Fail' : 'Exempt');
    assertStatus(bars[1], 'Fail');
    assertStatus(mark, previous ? 'Fail' : 'Review needed');
    for (const text of [
      'Options',
      '|',
      '(',
      ')',
      'Text · −4',
      'Text · …',
      'Label · *',
      'Paragraph · One | Two',
      'Text · | |',
      'Alerts'
    ]) {
      assert.ok(
        named(text).length,
        text +
          ' missing from ' +
          rows
            .slice(-14)
            .map(r => header(r)[1])
            .join(', ')
      );
      assertStatus(named(text).at(-1), 'Fail');
    }
    // The measured source link itself must remain in the report.
    for (const e of pairs) assertStatus(named(elements.get(e.path + '/1').inner)[0], 'Fail');
    if (process.argv[3]) {
      const results = Object.fromEntries(pairs.map((e, i) => [e.path, delimiters[i]]));
      Object.assign(results, { footer, divider: bars[0], mark });
      fs.writeFileSync(process.argv[3], JSON.stringify(results, null, 2));
    }
    console.log(
      '32 historical cases reconstructed. Meaningful punctuation, source labels, functional image and reuse parity verified.'
    );
  } finally {
    await browser.close();
  }
}
main().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
