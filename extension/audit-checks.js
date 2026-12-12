// Shared registry for the popup, scan coordinator and developer report.
globalThis.wcagChecks = [
  { id: 'text', label: 'Text contrast', criterion: '1.4.3 AA' },
  { id: 'graphic', label: 'Icon and control contrast', criterion: '1.4.11 AA' },
  {
    id: 'button',
    label: 'Button names',
    criterion: '4.1.2 A',
    rules: ['button-name', 'input-button-name', 'aria-command-name', 'input-image-alt']
  },
  {
    id: 'link',
    label: 'Link names',
    criterion: '2.4.4 A, 4.1.2 A',
    rules: ['link-name', 'area-alt', 'aria-command-name']
  },
  {
    id: 'field',
    label: 'Form field names',
    criterion: '1.3.1 A, 4.1.2 A',
    rules: ['label', 'select-name', 'aria-input-field-name', 'aria-toggle-field-name']
  },
  {
    id: 'image',
    label: 'Image alternatives',
    criterion: '1.1.1 A',
    rules: ['image-alt', 'input-image-alt', 'role-img-alt', 'svg-img-alt', 'object-alt']
  },
  { id: 'title', label: 'Page title', criterion: '2.4.2 A', rules: ['document-title'] },
  { id: 'frame', label: 'Frame titles', criterion: '4.1.2 A', rules: ['frame-title'] },
  { id: 'bypass', label: 'Bypass blocks', criterion: '2.4.1 A', rules: ['bypass'] },
  {
    id: 'language',
    label: 'Page language',
    criterion: '3.1.1 A, 3.1.2 AA',
    rules: ['html-has-lang', 'html-lang-valid', 'valid-lang']
  },
  {
    id: 'input-purpose',
    label: 'Input purpose',
    criterion: '1.3.5 AA',
    rules: ['autocomplete-valid']
  },
  {
    id: 'link-colour',
    label: 'Links distinguishable without colour',
    criterion: '1.4.1 A',
    rules: ['link-in-text-block']
  },
  {
    id: 'keyboard',
    label: 'Keyboard access to scrolling content',
    criterion: '2.1.1 A',
    rules: ['scrollable-region-focusable']
  },
  // Moves focus to each control in turn, so it runs after the other checks.
  { id: 'focus', label: 'Focus indicators', criterion: '2.4.7 AA, 2.4.11 AA', rules: [] },
  { id: 'zoom', label: 'Zoom not blocked', criterion: '1.4.4 AA', rules: ['meta-viewport'] },
  {
    id: 'timing',
    label: 'Page refresh and moving text',
    criterion: '2.2.1 A, 2.2.2 A',
    rules: ['meta-refresh', 'meta-refresh-no-exceptions', 'blink', 'marquee']
  },
  { id: 'target', label: 'Target size and spacing', criterion: '2.5.8 AA', rules: ['target-size'] },
  { id: 'heading', label: 'Heading semantics', criterion: '1.3.1 A', rules: ['empty-heading'] },
  {
    id: 'tree',
    label: 'Tree and list relationships',
    criterion: '1.3.1 A',
    rules: [
      'aria-allowed-role',
      'aria-required-parent',
      'aria-required-children',
      'aria-allowed-attr',
      'aria-required-attr',
      'aria-valid-attr-value',
      'list',
      'listitem',
      'definition-list',
      'dlitem'
    ]
  },
  {
    id: 'region',
    label: 'Region and chart series names',
    criterion: '1.3.1 A',
    rules: [],
    // ARIA asks authors to name a region. Without a name it is exposed as a generic
    // container rather than a landmark, so this is a best-practice review, not a failure.
    unnamed:
      'This element has role="region" but no accessible name, so assistive technology does not list it as a landmark. Name it if users should be able to find it, or remove the role.'
  },
  {
    id: 'table',
    label: 'Table headers and sorting',
    criterion: '1.3.1 A, 4.1.2 A',
    rules: ['td-headers-attr', 'td-has-header', 'th-has-data-cells', 'scope-attr-valid']
  },
  {
    id: 'widget',
    label: 'Widget roles and states',
    criterion: '1.3.1 A, 4.1.2 A',
    rules: [
      'aria-roles',
      'aria-hidden-focus',
      'nested-interactive',
      'aria-valid-attr',
      'aria-allowed-role',
      'aria-prohibited-attr',
      'aria-conditional-attr',
      'aria-required-parent',
      'aria-required-children',
      'aria-allowed-attr',
      'aria-required-attr',
      'aria-valid-attr-value',
      'aria-tab-name',
      'aria-hidden-body',
      'summary-name',
      'aria-tooltip-name',
      'aria-meter-name',
      'aria-progressbar-name'
    ]
  },
  {
    id: 'label-name',
    label: 'Visible label in accessible name',
    criterion: '2.5.3 A',
    rules: ['label-content-name-mismatch']
  },
  // Runs only from Compare Night sky, never in Check this page or Choose checks.
  // It compares controls with the normal baseline saved for the URL.
  {
    id: 'theme',
    label: 'Windows theme comparison',
    criterion: '1.4.11 AA',
    optional: true
  }
];
void 0;
