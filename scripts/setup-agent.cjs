'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

function setup() {
  const home = os.homedir();
  const skill = path.resolve(__dirname, '../skills/page-accessibility-checker');
  const entry = path.join(skill, 'page-a11y.cjs');
  const installed = path.join(home, '.agents/skills/page-accessibility-checker');
  const codexSkill = path.join(
    process.env.CODEX_HOME || path.join(home, '.codex'),
    'skills/page-accessibility-checker'
  );
  const bin = path.join(home, '.local/bin');
  const windows = process.platform === 'win32';
  const command = path.join(bin, windows ? 'page-a11y.cmd' : 'page-a11y');
  const shim =
    '@echo off\r\nnode "%USERPROFILE%\\.agents\\skills\\page-accessibility-checker\\page-a11y.cjs" %*\r\n';
  let chromium;
  try {
    ({ chromium } = require('playwright-core'));
  } catch {
    throw new Error('Install checker dependencies with npm ci, then rerun setup.');
  }
  if (!fs.existsSync(process.env.CHROME_BIN || chromium.executablePath()))
    throw new Error(
      'Install Chrome with npx playwright-core install chromium, or set CHROME_BIN, then rerun setup.'
    );

  const actions = [
    { dest: installed, source: skill, type: windows ? 'junction' : 'dir' },
    { dest: codexSkill, source: skill, type: windows ? 'junction' : 'dir' },
    { dest: command, source: entry, type: 'file', shim: windows }
  ];
  for (const action of actions) {
    const stat = fs.lstatSync(action.dest, { throwIfNoEntry: false });
    if (!stat) continue;
    const matches = action.shim
      ? stat.isFile() && fs.readFileSync(action.dest, 'utf8') === shim
      : stat.isSymbolicLink() && fs.realpathSync(action.dest) === fs.realpathSync(action.source);
    if (!matches)
      throw new Error('Setup found an existing, different installation at ' + action.dest);
    action.exists = true;
  }
  for (const action of actions.filter(action => !action.exists)) {
    fs.mkdirSync(path.dirname(action.dest), { recursive: true });
    if (action.shim) fs.writeFileSync(action.dest, shim, { flag: 'wx' });
    else fs.symlinkSync(action.source, action.dest, action.type);
  }
  console.log('Skill: ' + installed + '\nCodex skill: ' + codexSkill + '\nCommand: ' + command);
  if (!process.env.PATH?.split(path.delimiter).includes(bin))
    console.log('Add ' + bin + ' to PATH to use the short command.');
  console.log(
    'Keep this checkout in place. You can run page-a11y scan URL --report accessibility-report.txt now.'
  );
  console.log('New agent sessions can discover the installed skill.');
  console.log(
    'For MCP clients (Antigravity, Claude, Cursor, Codex), register stdio server:\n' +
      JSON.stringify(
        {
          'page-accessibility-checker': {
            command: process.execPath,
            args: [entry, 'mcp']
          }
        },
        null,
        2
      )
  );
}

try {
  setup();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
