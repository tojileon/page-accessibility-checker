// Wording for the popup when it cannot reach the page. Chrome's own errors are
// written for developers, such as "Extension manifest must request permission to
// access the respective host", so say what happened and what to do instead.
// Called by audit-popup.js; the agent runner looks for the opening sentence.
globalThis.pageAccessMessage = (error, url = '') => {
  const reason = String(error?.message || '');
  const opening = 'Page access unavailable. ';
  // The extension's own messages already say what to do.
  if (/Reopen the extension\.$/.test(reason)) return opening + reason;
  if (String(url).startsWith('file:'))
    return (
      opening +
      'To check a local file, turn on Allow access to file URLs on the extension’s Details page in Chrome.'
    );
  if (/cannot access|cannot be scripted|request permission|host permission/i.test(reason))
    return (
      opening + 'Chrome doesn’t allow extensions on this page. Open the extension on a web page.'
    );
  return opening + 'Reload the page, then open the extension again.';
};
