// Shared by the toolbar and the in-page results panel, including saved scans.
globalThis.pageContrast ??= {};
globalThis.pageContrast.reports = (() => {
  const filters = { fail: ['Fail'], review: ['Review needed'], issues: ['Fail', 'Review needed'] };
  function setup(select) {
    for (const [value, label] of [
      ['all', 'All results'],
      ['fail', 'Fail only'],
      ['review', 'Review needed only'],
      ['issues', 'Fail and Review needed']
    ])
      select.add(new Option(label, value));
  }
  function format(summary, rows, manual, filter) {
    const statuses = filters[filter];
    if (!statuses) return [summary, ...rows, ...manual].filter(Boolean).join('\n\n');
    const selected = [];
    for (const row of rows) {
      const [heading, ...details] = row.split('\n');
      const status = heading.slice(heading.lastIndexOf(' | ') + 3);
      if (!statuses.includes(status)) continue;
      const evidence = details.filter(
        line =>
          statuses.some(s => line.startsWith(s + ' — ')) || line.startsWith('Theme comparison · ')
      );
      selected.push([heading, ...evidence].join('\n'));
    }
    for (const row of manual) {
      const status = /^(Pass|Fail) \(/.exec(row.slice(row.lastIndexOf(' | ') + 3))?.[1];
      if (statuses.includes(status)) selected.push(row);
    }
    if (!selected.length) return '';
    const context = summary
      .split('\n')
      .filter(s =>
        /^(?:Table Icon Contrast|Page Contrast Checker) |^WCAG |^(Normal colors|Forced colors active) · /.test(
          s
        )
      );
    return [
      [...context, selected.length + ' matching results · ' + statuses.join(' / ')].join('\n'),
      ...selected
    ].join('\n\n');
  }
  return { setup, format };
})();
void 0;
