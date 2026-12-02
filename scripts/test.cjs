const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { chromium } = require('playwright-core');

const root = path.resolve(__dirname, '..');
// Chrome ships the vendored build. Some browser fixtures load the npm copy.
const vendoredAxe = fs.readFileSync(path.join(root, 'extension/vendor/axe.min.js'));
const installedAxe = fs.readFileSync(require.resolve('axe-core/axe.min.js'));
if (!vendoredAxe.equals(installedAxe)) {
  throw new Error(
    'extension/vendor/axe.min.js differs from the installed axe-core/axe.min.js. Update the vendored file and pinned dependency together.'
  );
}

const env = { ...process.env, CHROME_BIN: process.env.CHROME_BIN || chromium.executablePath() };
const allTests = fs
  .readdirSync(path.join(root, 'tests'))
  .filter(name => name.endsWith('.cjs'))
  .sort();
const args = process.argv.slice(2).filter(arg => arg !== '--');
if (args.includes('--list') || args.includes('-l')) {
  console.log(allTests.join('\n'));
  process.exit(0);
}
const filters = args.map(arg => arg.toLowerCase());
const tests = filters.length
  ? allTests.filter(name => filters.some(filter => name.toLowerCase().includes(filter)))
  : allTests;
if (!tests.length) {
  console.error(
    'No tests matched: ' + args.join(', ') + '. Run npm test -- --list to see available tests.'
  );
  process.exit(1);
}
for (const test of tests) {
  console.log('\nRunning ' + test);
  const run = spawnSync(process.execPath, [path.join(root, 'tests', test)], {
    cwd: root,
    env,
    stdio: 'inherit'
  });
  if (run.error) throw run.error;
  if (run.status !== 0) process.exit(run.status ?? 1);
}
