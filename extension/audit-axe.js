// Extend the bundled axe rules so the toolbar, report and benchmark use the same verdict.
(() => {
  const { axe } = globalThis;
  function viewportZoom(node) {
    // Keep the last value for each key. Whitespace, commas and semicolons can
    // separate directives. As with viewport parsing, only a numeric prefix is used.
    const directives = new Map();
    for (const [, key, value] of node.content
      .toLowerCase()
      .matchAll(/([^\s,;=]+)\s*=+\s*([^\s,;=]+)/g)) {
      if (key === 'user-scalable' || key === 'maximum-scale') directives.set(key, value);
    }
    for (const [key, value] of directives) {
      if (value === 'device-width' || value === 'device-height') continue;
      const number = parseFloat(value);
      const allowed =
        key === 'user-scalable'
          ? value === 'yes' || Math.abs(number) >= 1
          : number < 0 || number >= 2;
      if (!allowed) {
        this.data(key + '=' + value);
        return false;
      }
    }
    return true;
  }

  // Implicit text roles missing from axe's HTML role lookup.
  const textRoles = {
    div: 'generic',
    span: 'generic',
    p: 'paragraph',
    caption: 'caption',
    code: 'code',
    del: 'deletion',
    em: 'emphasis',
    ins: 'insertion',
    mark: 'mark',
    strong: 'strong',
    sub: 'subscript',
    sup: 'superscript',
    time: 'time'
  };
  const brailleLabelProhibited = new Set([
    ...Object.values(textRoles),
    'definition',
    'none',
    'presentation',
    'suggestion',
    'term',
    'tooltip'
  ]);
  function globalProperties(node, options, virtualNode) {
    const attributes = [
      'aria-braillelabel',
      'aria-roledescription',
      'aria-brailleroledescription'
    ].filter(attr => node.hasAttribute(attr));
    if (!attributes.length) return true;
    const aria = axe.commons.aria;
    const roleOptions = { fallback: true, dpub: true };
    const explicit = aria.getExplicitRole(virtualNode, roleOptions);
    // ACT checks authored presentational roles. Focusable native controls retain
    // their interactive semantics even when the author requests presentation.
    const presentational = explicit === 'none' || explicit === 'presentation';
    const otherGlobal =
      presentational &&
      axe.commons.standards
        .getGlobalAriaAttrs()
        .some(attr => !attributes.includes(attr) && node.hasAttribute(attr));
    const role =
      presentational && !otherGlobal && !axe.commons.dom.isFocusable(virtualNode)
        ? explicit
        : aria.getRole(virtualNode, roleOptions) ||
          (node.namespaceURI === 'http://www.w3.org/1999/xhtml' && textRoles[node.localName]);
    const prohibited = attributes.filter(attr =>
      attr === 'aria-braillelabel'
        ? brailleLabelProhibited.has(role)
        : ['generic', 'none', 'presentation'].includes(role)
    );
    if (!prohibited.length) return true;
    this.data(prohibited.join(', ') + ' on role ' + role);
    return false;
  }
  axe.configure({
    checks: [
      { id: 'meta-viewport', evaluate: viewportZoom },
      {
        id: 'aria-global-property-role',
        evaluate: globalProperties,
        metadata: {
          impact: 'serious',
          messages: {
            pass: 'Braille labels and role descriptions are permitted on this role.',
            fail: 'Prohibited ARIA property: ${data}.'
          }
        }
      }
    ],
    rules: [{ id: 'aria-prohibited-attr', all: ['aria-global-property-role'] }]
  });
})();
