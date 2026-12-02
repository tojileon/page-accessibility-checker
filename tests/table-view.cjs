// Run with node from a checkout with playwright-core and Chromium installed.
// PLAYWRIGHT_CORE and CHROME_BIN optionally select an existing package and browser.
const readScanner = require('../scripts/read-scanner.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

async function run() {
  const scanner = readScanner();
  const fixture = fs.readFileSync(path.join(__dirname, 'table-view.html'), 'utf8');
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const url = 'http://localhost/contrast-fixture';
    await page.route(url, route => route.fulfill({ contentType: 'text/html', body: fixture }));
    await page.goto(url);
    await page.evaluate(() => Promise.all(Array.from(document.images, image => image.decode())));
    const rows = await page.evaluate(scanner);
    const findings = new Map(
      rows.map(row => {
        const [header, ...details] = row.split('\n');
        const [title, status] = header.split(' | ');
        return [title.replace(/^\d+\. /, ''), { status, details: details.join('\n') }];
      })
    );
    const check = (name, status, evidence) => {
      assert.ok(findings.has(name), 'Missing control: ' + name);
      const finding = findings.get(name);
      assert.equal(finding.status, status, name + ': ' + finding.details);
      if (evidence) assert.match(finding.details, evidence, name);
    };

    check('Weak label', 'Fail', /2\.849:1/);
    check('Large label', 'Pass', /3\.545:1/);
    check('Faded label', 'Fail', /3\.949:1/);
    check('Good value', 'Pass', /21\.000:1/);
    check('Search hint', 'Fail', /2\.849:1/);
    check('Search value', 'Fail', /2\.849:1/);
    check('Field menu', 'Pass', /15\.910:1/);
    check('Field menu low', 'Fail', /2\.849:1/);
    check('Source image', 'Fail', /2\.849:1/);
    check('Sort Gender', 'Fail', /2\.849:1/);
    check('Weak state', 'Fail', /2\.849:1/);
    check('Invisible current indicator', 'Fail', /1\.000:1/);
    check('Styled checkbox', 'Pass', /21\.000:1/);
    assert.doesNotMatch(
      findings.get('Sorted column').details,
      /Locate the state indicator/,
      'The labelled sort arrow belongs to the sorted column'
    );
    assert.match(
      findings.get('Weak state').details,
      /Locate the state indicator/,
      'An unlabelled child icon does not prove the pressed state has contrast'
    );
    assert.doesNotMatch(
      findings.get('Styled checkbox').details,
      /Locate the state indicator/,
      'Measured checked icon should resolve the matching state'
    );

    check('Native browser checkbox', 'Exempt');
    check('Record view', 'Exempt');
    check('Native check', 'Review needed');
    assert.notEqual(
      findings.get('Mixed surface').status,
      'Pass',
      'Pattern spans the ink luminance'
    );
    assert.notEqual(
      findings.get('Closed select').status,
      'Fail',
      'Hidden option was incorrectly measured'
    );
    assert.ok(!rows.some(row => row.includes('hello')), 'Typed input value appeared in results');
    const counts = {};
    for (const { status } of findings.values()) counts[status] = (counts[status] || 0) + 1;
    console.log('Table View contrast fixture passed.', counts);
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
