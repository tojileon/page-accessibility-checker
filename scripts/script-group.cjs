const fs = require('node:fs');
const path = require('node:path');

// Release folders from before the split shipped each group as one file.
const legacy = {
  rendered: ['rendered.js'],
  resultsOverlay: ['results-overlay.js'],
  auditPanel: ['audit-panel.js']
};

// Ordered files for one group in extension/script-groups.json. Each file needs the
// ones before it. Paths are relative to the extension directory.
function scriptGroup(name, directory = path.resolve(__dirname, '../extension')) {
  const file = path.join(directory, 'script-groups.json');
  const groups = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : legacy;
  // The historical contrast overlay is now a fixture. Older release directories
  // still supply their own version when a regression test compares builds.
  if (name === 'resultsOverlay' && !groups[name]) {
    const fixtures = path.relative(
      directory,
      path.resolve(__dirname, '../tests/fixtures/contrast-overlay')
    );
    return [
      'results-shell.js',
      ...['results-card.js', 'results-marks.js', 'results-overlay.js'].map(file =>
        path.join(fixtures, file)
      )
    ];
  }
  if (!groups[name]) throw new Error('Unknown script group: ' + name);
  return groups[name];
}

module.exports = scriptGroup;
