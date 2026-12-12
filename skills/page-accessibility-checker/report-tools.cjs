'use strict';

const validStatuses = ['fail', 'review', 'untested'];
const statusRank = { fail: 3, review: 2, untested: 1 };

function parseList(raw, valid, flagName) {
  if (raw === undefined) return [];
  const items = [
    ...new Set(
      raw
        .split(',')
        .map(item => item.trim().toLowerCase())
        .filter(Boolean)
    )
  ];
  if (!items.length || items.some(item => !valid.includes(item))) {
    throw new Error(`Use ${flagName} with a comma-separated list of: ${valid.join(', ')}.`);
  }
  return items;
}

function validateReport(data, label = 'report') {
  if (!data || typeof data !== 'object' || data.schema !== 'page-accessibility-checker/results@1') {
    throw new Error(
      `Invalid ${label}: expected JSON with schema "page-accessibility-checker/results@1".`
    );
  }
  if (!Array.isArray(data.findings)) {
    throw new Error(`Invalid ${label}: missing findings array.`);
  }
  return data;
}

function locationTarget(loc) {
  if (loc.selector) return loc.selector;
  if (loc.framePath && loc.frameSelector)
    return `${loc.framePath.join(' >> ')} >> ${loc.frameSelector}`;
  if (loc.framePath && loc.shadowPath)
    return `${loc.framePath.join(' >> ')} >> ${loc.shadowPath.join(' >>> ')}`;
  if (loc.shadowPath) return loc.shadowPath.join(' >>> ');
  return loc.label || '';
}

function flattenLocations(report, allowedChecks = null) {
  const map = new Map();
  for (const finding of report.findings || []) {
    if (allowedChecks && !allowedChecks.has(finding.check)) continue;
    const locations = finding.locations?.length ? finding.locations : [{ label: finding.title }];
    for (const loc of locations) {
      const baseKey =
        loc.id ||
        JSON.stringify([
          finding.check,
          finding.rule || '',
          locationTarget(loc) || finding.title || ''
        ]);
      let key = baseKey;
      let n = 1;
      while (map.has(key)) key = `${baseKey}#${++n}`;
      map.set(key, {
        key,
        findingId: finding.id,
        locationId: loc.id,
        status: finding.status,
        check: finding.check,
        checkLabel: finding.checkLabel,
        criterion: finding.criterion,
        rule: finding.rule,
        title: finding.title,
        evidence: loc.evidence || finding.evidence,
        contrast: finding.contrast,
        fix: finding.fix,
        fixConfidence: finding.fixConfidence,
        location: loc
      });
    }
  }
  return map;
}

function filterReport(report, { statuses = [], checks = [] } = {}) {
  const statusSet = statuses.length ? new Set(statuses) : null;
  const checkSet = checks.length ? new Set(checks) : null;
  const filtered = (report.findings || []).filter(finding => {
    if (statusSet && !statusSet.has(finding.status)) return false;
    if (checkSet && !checkSet.has(finding.check)) return false;
    return true;
  });
  const activeFilter = { ...report.filter };
  if (typeof activeFilter.status === 'string') activeFilter.status = [activeFilter.status];
  if (activeFilter.check && !['all', 'recent'].includes(activeFilter.check))
    activeFilter.checks = [activeFilter.check];
  if (statuses.length) activeFilter.status = statuses;
  if (checks.length) activeFilter.checks = checks;
  const included = new Set(filtered.map(f => f.id));
  const components = report.components
    ?.map(component => ({
      ...component,
      issues: component.issues
        .map(issue => ({
          ...issue,
          rules: issue.rules.filter(rule => included.has(rule.findingId))
        }))
        .filter(issue => issue.rules.length)
    }))
    .filter(component => component.issues.length);
  return {
    ...report,
    ...(components ? { components } : {}),
    ...(Object.keys(activeFilter).length ? { filter: activeFilter } : {}),
    findings: filtered
  };
}

function formatContrastOneLine(contrast) {
  if (!contrast) return '';
  const parts = [];
  if (contrast.ratio !== undefined) parts.push(`${contrast.ratio}:1`);
  if (contrast.foreground && contrast.background)
    parts.push(`(${contrast.foreground} on ${contrast.background})`);
  if (contrast.required !== undefined)
    parts.push(`req ${contrast.required}:1 ${contrast.level || ''}`.trim());
  const suggestions = [];
  if (contrast.suggestedForeground) {
    suggestions.push(
      `fg ${contrast.suggestedForeground.color} (${contrast.suggestedForeground.ratio}:1${contrast.suggestedForeground.swapsLightness ? ', swaps lightness' : ''})`
    );
  }
  if (contrast.suggestedBackground) {
    suggestions.push(
      `bg ${contrast.suggestedBackground.color} (${contrast.suggestedBackground.ratio}:1)`
    );
  }
  if (contrast.needsBothChanges) suggestions.push('change both colors');
  return parts.join(' ') + (suggestions.length ? ' -> try ' + suggestions.join(' or ') : '');
}

function formatLocationOneLine(loc) {
  const id = loc.id ? `[${loc.id}] ` : '';
  const target = locationTarget(loc);
  const snippet = loc.html ? ` ${loc.html}` : '';
  if (target && target !== loc.label) return `${id}${target} (${loc.label})${snippet}`;
  return `${id}${target || loc.label || 'Page'}${snippet}`;
}

function formatSummary(report) {
  const lines = [];
  const summary = report.summary || { fail: 0, review: 0, untested: 0 };
  lines.push(`${report.title || 'Accessibility report'} — ${report.url}`);
  if (report.surface) lines.push(report.scope);
  lines.push(
    `State: ${report.pageState || 'Default state'} | Fail: ${summary.fail} · Review: ${summary.review} · Untested: ${summary.untested}`
  );
  if (report.filter) {
    const bits = [];
    if (report.filter.status?.length)
      bits.push(`status=${[report.filter.status].flat().join(',')}`);
    if (report.filter.checks?.length) bits.push(`checks=${report.filter.checks.join(',')}`);
    lines.push(`Filter: ${bits.join(' ')} (showing ${report.findings.length} findings)`);
  }
  const headings = [
    ['fail', 'FAIL'],
    ['review', 'REVIEW'],
    ['untested', 'UNTESTED']
  ];
  let shown = 0;
  for (const [status, heading] of headings) {
    const items = (report.findings || []).filter(f => f.status === status);
    if (!items.length) continue;
    shown += items.length;
    lines.push('', `${heading} (${items.length})`);
    for (const f of items) {
      const id = f.id ? `[${f.id}] ` : '';
      const conf = f.fixConfidence ? ` [${f.fixConfidence}]` : '';
      const rule = f.rule ? `/${f.rule}` : '';
      lines.push(`- ${id}${f.check}${rule} (${f.criterion || 'n/a'}): ${f.title}${conf}`);
      const contrastLine = formatContrastOneLine(f.contrast);
      if (contrastLine) lines.push(`  contrast: ${contrastLine}`);
      else if (f.fix) lines.push(`  fix: ${f.fix}`);
      for (const loc of f.locations || []) {
        lines.push(`  at: ${formatLocationOneLine(loc)}`);
      }
    }
  }
  if (!shown) lines.push('', 'No matching findings.');
  if (report.notTested?.length) lines.push('', `Not tested: ${report.notTested.join(', ')}`);
  return lines.join('\n') + '\n';
}

function formatFilteredText(report) {
  const lines = [report.title || 'Accessibility report', report.url, report.pageState, ''];
  if (report.surface) lines.push(report.scope);
  if (report.filter) {
    const bits = [];
    if (report.filter.status?.length)
      bits.push(`status=${[report.filter.status].flat().join(',')}`);
    if (report.filter.checks?.length) bits.push(`checks=${report.filter.checks.join(',')}`);
    lines.push(`FILTERED (${bits.join(', ')})`, '');
  }
  const names = { fail: 'CONFIRMED FAILURES', review: 'NEEDS REVIEW', untested: 'NOT TESTED' };
  for (const [status, heading] of Object.entries(names)) {
    const items = (report.findings || []).filter(f => f.status === status);
    if (!items.length) continue;
    lines.push(`${heading} (${items.length})`);
    for (const f of items) {
      lines.push(
        '',
        f.title,
        [f.checkLabel || f.check, f.criterion, f.rule, f.id].filter(Boolean).join(' · ')
      );
      if (f.evidence) lines.push(f.evidence);
      lines.push(`Where (${(f.locations || []).length})`);
      for (const loc of f.locations || []) {
        const target = locationTarget(loc);
        lines.push(`  ${loc.label}${target && target !== loc.label ? `  ${target}` : ''}`);
        if (loc.evidence) lines.push('    ' + loc.evidence);
      }
      if (f.fix) lines.push(`Fix: ${f.fix}`);
      if (f.verify) lines.push(`Verify: ${f.verify}`);
      for (const ref of f.references || [])
        lines.push(`Reference: WCAG ${ref.criterion} ${ref.url}`);
    }
    lines.push('');
  }
  if (!(report.findings || []).length) lines.push('No matching findings.', '');
  return lines.join('\n').trimEnd() + '\n';
}

function diffReports(before, after, { statuses = [] } = {}) {
  validateReport(before, 'baseline report');
  validateReport(after, 'updated report');
  const beforeChecks = (before.checks || []).map(c => c.id);
  const afterChecks = (after.checks || []).map(c => c.id);
  const beforeCheckSet = new Set(beforeChecks);
  const afterCheckSet = new Set(afterChecks);
  const hasCheckLists = beforeChecks.length > 0 && afterChecks.length > 0;
  const comparedChecks = hasCheckLists
    ? beforeChecks.filter(id => afterCheckSet.has(id))
    : [...new Set([...beforeChecks, ...afterChecks])];
  const notRerun = hasCheckLists ? beforeChecks.filter(id => !afterCheckSet.has(id)) : [];
  const newlyRun = hasCheckLists ? afterChecks.filter(id => !beforeCheckSet.has(id)) : [];
  const allowedChecks = hasCheckLists ? new Set(comparedChecks) : null;

  const beforeMap = flattenLocations(before, allowedChecks);
  const afterMap = flattenLocations(after, allowedChecks);

  const fixed = [];
  const unverified = [];
  const sameScope =
    before.url === after.url &&
    before.pageState === after.pageState &&
    ['kind', 'title', 'selector'].every(k => before.surface?.[k] === after.surface?.[k]) &&
    !before.filter &&
    !after.filter;
  const passed = new Map(
    (after.checks || [])
      .filter(c => c.run === 'complete' && !c.restored)
      .map(c => [c.id, new Set(c.verifiedPasses || [])])
  );
  const added = [];
  const changed = [];
  const unchanged = [];

  for (const [key, prev] of beforeMap) {
    const next = afterMap.get(key);
    if (!next) {
      if (
        sameScope &&
        prev.location.retestKey &&
        passed.get(prev.check)?.has(prev.location.retestKey)
      )
        fixed.push(prev);
      else unverified.push(prev);
      continue;
    }
    const statusChanged = prev.status !== next.status;
    const evidenceChanged = (prev.evidence || '') !== (next.evidence || '');
    if (statusChanged || evidenceChanged) {
      const direction =
        next.status === 'untested'
          ? 'unverified'
          : next.status === 'review' && prev.status === 'fail'
            ? 'review'
            : statusRank[next.status] > statusRank[prev.status]
              ? 'worsened'
              : statusRank[next.status] < statusRank[prev.status]
                ? 'improved'
                : 'updated';
      changed.push({
        key,
        locationId: next.locationId || prev.locationId,
        check: next.check,
        criterion: next.criterion,
        rule: next.rule,
        direction,
        beforeStatus: prev.status,
        afterStatus: next.status,
        beforeEvidence: prev.evidence,
        afterEvidence: next.evidence,
        beforeTitle: prev.title,
        afterTitle: next.title,
        location: next.location,
        contrast: next.contrast,
        fix: next.fix
      });
    } else {
      unchanged.push(next);
    }
  }

  for (const [key, next] of afterMap) {
    if (!beforeMap.has(key)) added.push(next);
  }

  // Diff recorded manual verdicts when present in either report.
  const manualKey = m => `${m.label || ''}|${m.criterion || ''}`;
  const beforeManual = new Map((before.manual || []).map(m => [manualKey(m), m]));
  const afterManual = new Map((after.manual || []).map(m => [manualKey(m), m]));
  const manualChanged = [];
  for (const key of new Set([...beforeManual.keys(), ...afterManual.keys()])) {
    const prev = beforeManual.get(key);
    const next = afterManual.get(key);
    const beforeStatus = prev?.status || 'untested';
    const afterStatus = next?.status || 'untested';
    if (beforeStatus !== afterStatus) {
      manualChanged.push({
        label: next?.label || prev?.label || '',
        criterion: next?.criterion || prev?.criterion || '',
        beforeStatus,
        afterStatus,
        note: next?.note || prev?.note
      });
    }
  }
  const manualFixedFail = manualChanged.filter(
    m => sameScope && m.beforeStatus === 'fail' && m.afterStatus === 'pass'
  ).length;
  const manualNewFail = manualChanged.filter(
    m => m.beforeStatus !== 'fail' && m.afterStatus === 'fail'
  ).length;
  const manualRemainingFail = [...afterManual.values()].filter(m => m.status === 'fail').length;

  const fixedFail = fixed.filter(item => item.status === 'fail').length + manualFixedFail;
  const fixedReview = fixed.filter(item => item.status === 'review').length;
  const newFail =
    added.filter(item => item.status === 'fail').length +
    changed.filter(item => item.beforeStatus !== 'fail' && item.afterStatus === 'fail').length +
    manualNewFail;
  const newReview =
    added.filter(item => item.status === 'review').length +
    changed.filter(item => item.beforeStatus === 'untested' && item.afterStatus === 'review')
      .length;
  const unchangedFail = unchanged.filter(item => item.status === 'fail').length;
  const unchangedReview = unchanged.filter(item => item.status === 'review').length;
  const remainingFail =
    [...afterMap.values()].filter(item => item.status === 'fail').length + manualRemainingFail;
  const remainingReview = [...afterMap.values()].filter(item => item.status === 'review').length;

  const statusSet = statuses.length ? new Set(statuses) : null;
  const keepItem = item => !statusSet || statusSet.has(item.status);
  const keepChange = item =>
    !statusSet || statusSet.has(item.beforeStatus) || statusSet.has(item.afterStatus);

  return {
    schema: 'page-accessibility-checker/diff@1',
    before: {
      url: before.url,
      pageState: before.pageState,
      summary: before.summary
    },
    after: {
      url: after.url,
      pageState: after.pageState,
      summary: after.summary
    },
    scope: {
      comparedChecks,
      notRerun,
      newlyRun,
      urlChanged: before.url !== after.url,
      stateChanged: before.pageState !== after.pageState
    },
    ...(statuses.length ? { filter: { status: statuses } } : {}),
    summary: {
      fixedFail,
      fixedReview,
      newFail,
      newReview,
      changed: changed.length,
      unchangedFail,
      unchangedReview,
      remainingFail,
      remainingReview
    },
    unverified: unverified.filter(keepItem),
    fixed: fixed.filter(keepItem),
    new: added.filter(keepItem),
    changed: changed.filter(keepChange),
    unchanged: unchanged.filter(keepItem),
    ...(manualChanged.length ? { manualChanged: manualChanged.filter(keepChange) } : {})
  };
}

function formatDiff(diff, compact = false) {
  const s = diff.summary;
  const lines = [];
  lines.push(`Diff: ${diff.after.url} (${diff.after.pageState || 'Default state'})`);
  if (diff.scope.urlChanged)
    lines.push(`Warning: URL changed (${diff.before.url} -> ${diff.after.url})`);
  if (diff.scope.stateChanged)
    lines.push(`Warning: Page state changed (${diff.before.pageState} -> ${diff.after.pageState})`);
  lines.push(
    `Compared checks (${diff.scope.comparedChecks.length}): ${diff.scope.comparedChecks.join(', ') || 'none'}`
  );
  if (diff.scope.notRerun.length)
    lines.push(`Not rerun in after (excluded from fixed): ${diff.scope.notRerun.join(', ')}`);
  if (diff.scope.newlyRun.length)
    lines.push(`Newly run in after (excluded from new): ${diff.scope.newlyRun.join(', ')}`);
  if (diff.filter?.status?.length) lines.push(`Filter: status=${diff.filter.status.join(',')}`);
  lines.push(
    `Summary: Fixed ${s.fixedFail} fail, ${s.fixedReview} review | New ${s.newFail} fail, ${s.newReview} review | Changed ${s.changed} | Remaining ${s.remainingFail} fail, ${s.remainingReview} review`
  );

  const printSection = (title, items, render) => {
    if (!items.length) return;
    lines.push('', `${title} (${items.length})`);
    for (const item of items) lines.push(...render(item));
  };

  printSection('NEW', diff.new, item => {
    const out = [
      `- [${item.status.toUpperCase()}] ${item.check}${item.rule ? '/' + item.rule : ''} (${item.criterion || 'n/a'}): ${item.title}`
    ];
    out.push(`  at: ${formatLocationOneLine(item.location)}`);
    if (!compact && item.evidence) out.push(`  evidence: ${item.evidence}`);
    const contrastLine = formatContrastOneLine(item.contrast);
    if (contrastLine) out.push(`  contrast: ${contrastLine}`);
    else if (item.fix) out.push(`  fix: ${item.fix}`);
    return out;
  });

  printSection('CHANGED', diff.changed, item => {
    const out = [
      `- [${item.direction.toUpperCase()}: ${item.beforeStatus} -> ${item.afterStatus}] ${item.check}${item.rule ? '/' + item.rule : ''}: ${item.afterTitle}`
    ];
    out.push(`  at: ${formatLocationOneLine(item.location)}`);
    if (!compact) {
      if (item.beforeEvidence) out.push(`  before: ${item.beforeEvidence}`);
      if (item.afterEvidence) out.push(`  after:  ${item.afterEvidence}`);
    }
    return out;
  });

  printSection('COULD NOT VERIFY', diff.unverified || [], item => [
    '- ' + item.title + ' — ' + formatLocationOneLine(item.location)
  ]);
  printSection('FIXED', diff.fixed, item => [
    `- [${item.status.toUpperCase()}] ${item.check}${item.rule ? '/' + item.rule : ''}: ${item.title} — ${formatLocationOneLine(item.location)}`
  ]);

  if (!compact && diff.unchanged.length) {
    lines.push('', `UNCHANGED (${diff.unchanged.length})`);
    for (const item of diff.unchanged) {
      lines.push(
        `- [${item.status.toUpperCase()}] ${item.check}${item.rule ? '/' + item.rule : ''}: ${item.title} — ${formatLocationOneLine(item.location)}`
      );
    }
  }

  if (diff.manualChanged?.length) {
    lines.push('', `MANUAL CHANGES (${diff.manualChanged.length})`);
    for (const m of diff.manualChanged) {
      lines.push(
        `- [${m.beforeStatus} -> ${m.afterStatus}] ${m.label}${m.criterion ? ` (${m.criterion})` : ''}${m.note ? ` — ${m.note}` : ''}`
      );
    }
  }

  if (
    !diff.new.length &&
    !diff.changed.length &&
    !diff.fixed.length &&
    !diff.unverified?.length &&
    !diff.manualChanged?.length
  ) {
    lines.push('', 'No changes detected in compared checks.');
  }
  return lines.join('\n') + '\n';
}

function parseViewport(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  let width, height;
  if (typeof raw === 'string') {
    const match = /^\s*(\d+)\s*[xX]\s*(\d+)\s*$/.exec(raw);
    if (!match) throw new Error('Use --viewport WIDTHxHEIGHT (for example 375x812 or 1280x720).');
    width = Number(match[1]);
    height = Number(match[2]);
  } else if (typeof raw === 'object' && !Array.isArray(raw)) {
    width = Number(raw.width);
    height = Number(raw.height);
  } else {
    throw new Error('Viewport must be "WIDTHxHEIGHT" or { width, height }.');
  }
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 200 ||
    width > 3840 ||
    height < 200 ||
    height > 3840
  ) {
    throw new Error('Viewport width and height must be integers between 200 and 3840.');
  }
  return { width, height, label: `${width}x${height}` };
}

function parseHeaders(raw) {
  const headers = {};
  if (!raw) return headers;
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      const colon = String(entry).indexOf(':');
      if (colon <= 0) throw new Error('Use --header "Name: Value".');
      const name = entry.slice(0, colon).trim();
      const value = entry.slice(colon + 1).trim();
      if (!name || /[\r\n]/.test(name) || /[\r\n]/.test(value))
        throw new Error('Invalid --header value.');
      headers[name] = value;
    }
    return headers;
  }
  if (typeof raw === 'object') {
    for (const [name, value] of Object.entries(raw)) {
      if (!name.trim() || typeof value !== 'string' || /[\r\n]/.test(name) || /[\r\n]/.test(value))
        throw new Error('Headers must map valid header names to string values.');
      headers[name.trim()] = value;
    }
    return headers;
  }
  throw new Error('Headers must be an object or list of "Name: Value" strings.');
}

function parseStandard(raw) {
  if (raw === undefined || raw === null) return 'AA';
  const normalized = String(raw).trim().toUpperCase();
  if (!['AA', 'AAA'].includes(normalized)) throw new Error('Use --standard aa or --standard aaa.');
  return normalized;
}

function formatBatch(batch, format = 'summary', rawTexts = []) {
  const s = batch.summary;
  const lines = [
    `Batch audit: ${s.targets} target${s.targets === 1 ? '' : 's'} | Fail: ${s.fail} · Review: ${s.review} · Untested: ${s.untested}${s.errors ? ` · Errors: ${s.errors}` : ''}`
  ];
  batch.results.forEach((entry, index) => {
    const meta = [entry.viewport, entry.standard, entry.reuse === false ? 'no-reuse' : '']
      .filter(Boolean)
      .join(', ');
    lines.push(
      '',
      `=== [${index + 1}/${batch.results.length}] ${entry.pageState} (${meta}) — ${entry.url} ===`
    );
    if (entry.error) {
      lines.push(`ERROR: ${entry.error}`);
      return;
    }
    if (format === 'summary') {
      lines.push(formatSummary(entry.report).trimEnd());
    } else {
      const text = rawTexts[index] ?? formatFilteredText(entry.report);
      lines.push(text.trimEnd());
    }
  });
  return lines.join('\n') + '\n';
}

module.exports = {
  validStatuses,
  locationTarget,
  parseList,
  parseViewport,
  parseHeaders,
  parseStandard,
  validateReport,
  filterReport,
  formatSummary,
  formatFilteredText,
  diffReports,
  formatDiff,
  formatBatch
};
