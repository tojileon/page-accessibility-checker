// Chrome returns the result of the last script in the list.
// biome-ignore lint/correctness/noUnusedVariables: Called by checker.js and audit-worker.js.
async function injectContrastScan(target) {
  const response = await fetch(chrome.runtime.getURL('scan/files.json'));
  const files = await response.json();
  return chrome.scripting.executeScript({ target, files });
}
// Ordered files for one group in script-groups.json. Each file needs the ones before it.
// Called by audit-popup.js and audit-worker.js.
// biome-ignore lint/correctness/noUnusedVariables: Called from other popup and worker scripts.
async function scriptGroup(name) {
  const response = await fetch(chrome.runtime.getURL('script-groups.json'));
  const files = (await response.json())[name];
  if (!files) throw new Error('Unknown script group: ' + name);
  return files;
}
