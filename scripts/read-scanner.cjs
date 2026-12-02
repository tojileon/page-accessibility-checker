const fs = require('node:fs');
const path = require('node:path');
const scriptGroup = require('./script-group.cjs');

// Release comparisons also read older ZIPs that shipped a single scan.js.
function scannerSource(read, has, { overlay = false } = {}) {
  const files = has('scan/files.json') ? JSON.parse(read('scan/files.json')) : ['scan.js'];
  if (overlay && has('results-overlay.js')) {
    const groups = has('script-groups.json') ? JSON.parse(read('script-groups.json')) : {};
    files.unshift(...(groups.resultsOverlay || ['results-overlay.js']));
  }
  return files.map(read).join('\n;\n');
}

function readScanner(directory = path.resolve(__dirname, '../extension'), options) {
  const read = file => fs.readFileSync(path.join(directory, file), 'utf8');
  const has = file => fs.existsSync(path.join(directory, file));
  if (options?.overlay && has('results-shell.js') && !has('results-overlay.js')) {
    return [...scriptGroup('resultsOverlay', directory).map(read), scannerSource(read, has)].join(
      '\n;\n'
    );
  }
  return scannerSource(read, has, options);
}

module.exports = readScanner;
module.exports.scannerSource = scannerSource;
