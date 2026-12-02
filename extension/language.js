// Keep the source language with quotations inserted into the English interface.
// A part is either interface text or a {text, lang} quotation from the page.
globalThis.wcagLanguage = (() => {
  function inherited(element) {
    for (let node = element; node; node = node.parentElement || node.getRootNode().host) {
      if (node.hasAttribute('lang')) return node.getAttribute('lang');
      if (node.hasAttribute('xml:lang')) return node.getAttribute('xml:lang');
    }
    return '';
  }

  const textOf = part => (typeof part === 'string' ? part : part.text);
  const plain = parts => parts.map(textOf).join('');
  function limit(parts, count) {
    const result = [];
    for (const part of parts) {
      if (count <= 0) break;
      const text = textOf(part).slice(0, count);
      if (text) result.push(typeof part === 'string' ? text : { ...part, text });
      count -= text.length;
    }
    return result;
  }

  function quote(text, element, nested = false) {
    if (!text) return [];
    const lang = inherited(element);
    if (!nested || !element?.querySelector('[lang],[xml\\:lang]')) return [{ text, lang }];
    // innerText can collapse whitespace, skip hidden text and insert line breaks.
    // Match each text node in source order against the actual displayed excerpt.
    const runs = [];
    let cursor = 0;
    const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node; cursor < text.length && (node = walker.nextNode()); ) {
      if (nested === 'visible') {
        const range = element.ownerDocument.createRange();
        range.selectNodeContents(node);
        if (
          !range.getClientRects().length ||
          getComputedStyle(node.parentElement).visibility !== 'visible'
        )
          continue;
      }
      const word = node.data.trim().replace(/\s+/g, ' ');
      if (!word) continue;
      const remaining = text.slice(cursor);
      let fragment = word;
      if (word.startsWith(remaining.trimStart())) fragment = remaining.trimStart();
      const offset = remaining.indexOf(fragment);
      if (offset < 0 || !fragment) continue;
      if (offset) runs.push({ text: remaining.slice(0, offset), lang });
      runs.push({ text: fragment, lang: inherited(node.parentElement) });
      cursor += offset + fragment.length;
    }
    if (cursor < text.length) runs.push({ text: text.slice(cursor), lang });
    return runs;
  }

  function render(element, parts) {
    element.replaceChildren(
      ...parts.map(part => {
        if (typeof part === 'string') return part;
        const span = element.ownerDocument.createElement('span');
        span.lang = part.lang;
        span.textContent = part.text;
        return span;
      })
    );
    return element;
  }
  return { inherited, quote, limit, plain, render };
})();
void 0;
