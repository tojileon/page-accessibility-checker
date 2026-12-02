// Popup wording when the page cannot be reached (extension/page-access.js).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const context = vm.createContext({});
vm.runInContext(
  fs.readFileSync(path.resolve(__dirname, '../extension/page-access.js'), 'utf8'),
  context
);
const message = (text, url) => context.pageAccessMessage(new Error(text), url);
const restricted =
  'Page access unavailable. Chrome doesn’t allow extensions on this page. Open the extension on a web page.';

for (const [text, url] of [
  [
    'Cannot access contents of the page. Extension manifest must request permission to access the respective host.',
    'https://example.com/'
  ],
  ['Cannot access a chrome:// URL', 'chrome://version/'],
  ['The extensions gallery cannot be scripted.', 'https://chromewebstore.google.com/'],
  ['Missing host permission for the tab', 'https://example.com/']
])
  assert.equal(message(text, url), restricted, text);
assert.doesNotMatch(message('Cannot access contents of the page.', 'about:blank'), /manifest/i);
assert.equal(
  message('Cannot access contents of url "file:///tmp/a.html".', 'file:///tmp/a.html'),
  'Page access unavailable. To check a local file, turn on Allow access to file URLs on the extension’s Details page in Chrome.'
);
assert.equal(
  message('The page changed. Reopen the extension.', 'https://example.com/'),
  'Page access unavailable. The page changed. Reopen the extension.'
);
assert.equal(
  message('No tab with id: 12.', 'https://example.com/'),
  'Page access unavailable. Reload the page, then open the extension again.'
);
assert.equal(
  context.pageAccessMessage(undefined),
  'Page access unavailable. Reload the page, then open the extension again.'
);
console.log(
  'Page access wording: restricted pages, local files without access, own messages and unknown errors passed.'
);
