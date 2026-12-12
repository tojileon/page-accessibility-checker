'use strict';

const { locationTarget, validateReport, filterReport } = require('./report-tools.cjs');

const { checkMeta, tickets, priority, manualAdvice } = require('../../extension/audit-tickets.js');

const priorityOrder = { high: 1, medium: 2, review: 3, untested: 4 };

function oneLine(value) {
  return String(value ?? '')
    .replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function shellQuote(value) {
  const text = oneLine(value);
  if (/^[A-Za-z0-9_./:=+,-]+$/.test(text)) return text;
  return "'" + text.replace(/'/g, "'\\''") + "'";
}

function mdCode(value) {
  const text = oneLine(value);
  const runs = text.match(/`+/g) || [];
  const fence = '`'.repeat(runs.reduce((max, r) => Math.max(max, r.length), 0) + 1);
  const needsPad = text.startsWith('`') || text.endsWith('`');
  return needsPad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

function mdFence(value, lang = '') {
  const text = String(value ?? '');
  const runs = text.match(/`+/g) || [];
  const fence = '`'.repeat(Math.max(3, runs.reduce((max, r) => Math.max(max, r.length), 0) + 1));
  return [fence + lang, text, fence];
}

function isAAAFinding(finding) {
  return finding.contrast?.level === 'AAA' || /\b1\.4\.6\b/.test(finding.criterion || '');
}

function buildWhy(finding, meta) {
  const c = finding.contrast;
  if (finding.check === 'text' && c?.ratio !== undefined && c?.required !== undefined) {
    const pair = c.foreground && c.background ? ` (${c.foreground} on ${c.background})` : '';
    return `Text is hard to read for low-vision users and on bright screens — measured ${c.ratio}:1${pair}, needs at least ${c.required}:1 (${c.level || 'AA'}).`;
  }
  if (finding.check === 'graphic' && c?.ratio !== undefined && c?.required !== undefined) {
    const pair = c.foreground && c.background ? ` (${c.foreground} on ${c.background})` : '';
    return `Visual control cues blend into the background — measured ${c.ratio}:1${pair}, needs at least ${c.required}:1 so users can spot icons and boundaries.`;
  }
  if (finding.status === 'untested') {
    return 'This check could not inspect part of the page automatically (for example, an embedded document), so it still needs manual verification.';
  }
  return meta.why;
}

function buildWhatToChange(finding) {
  const c = finding.contrast;
  if (finding.status === 'fail' && c) {
    const parts = [];
    if (c.suggestedForeground) {
      const swap = c.suggestedForeground.swapsLightness
        ? ' (note: this swaps which color is lighter)'
        : '';
      parts.push(
        `Update foreground from ${c.foreground} to ${c.suggestedForeground.color} (${c.suggestedForeground.ratio}:1 on ${c.background})${swap}`
      );
    }
    if (c.suggestedBackground) {
      parts.push(
        `or update background from ${c.background} to ${c.suggestedBackground.color} (${c.suggestedBackground.ratio}:1 with ${c.foreground})`
      );
    }
    if (c.needsBothChanges) {
      parts.push(
        `Change both foreground (${c.foreground}) and background (${c.background}) — neither color alone can reach ${c.required}:1`
      );
    }
    if (parts.length) return parts.join('; ') + '. Match your design tokens before applying.';
  }
  if (finding.fix) return finding.fix;
  if (finding.status === 'review') {
    return 'Inspect this element manually in context to confirm whether users face a real barrier before changing code.';
  }
  return 'Inspect this area manually in the browser.';
}

function recheckCommand(report, checkIds, aaa = false) {
  const url = oneLine(report.url) || 'http://localhost:3000';
  const rawState = oneLine(report.pageState);
  const state = rawState && rawState !== 'Default state' ? rawState : null;
  const safeChecks = [
    ...new Set((checkIds || []).filter(id => Object.hasOwn(checkMeta, id) && id !== 'theme'))
  ];
  const parts = ['page-a11y', 'scan', shellQuote(url)];
  if (state) parts.push('--state', shellQuote(state));
  if (safeChecks.length) parts.push('--checks', shellQuote(safeChecks.join(',')));
  if (aaa) parts.push('--standard', 'aaa');
  parts.push('--format', 'summary', '--fail-on', 'fail');
  return parts.join(' ');
}

function detectPatterns(findings) {
  const patterns = [];
  const contrastPairs = new Map();
  for (const f of findings) {
    if (f.status !== 'fail' || !f.contrast?.foreground || !f.contrast?.background) continue;
    const key = `${f.contrast.foreground}|${f.contrast.background}|${f.contrast.required}`;
    if (!contrastPairs.has(key)) {
      contrastPairs.set(key, {
        foreground: f.contrast.foreground,
        background: f.contrast.background,
        required: f.contrast.required,
        suggestedForeground: f.contrast.suggestedForeground,
        suggestedBackground: f.contrast.suggestedBackground,
        findings: 0,
        locations: 0
      });
    }
    const entry = contrastPairs.get(key);
    entry.findings += 1;
    entry.locations += (f.locations || []).length || 1;
  }
  for (const pair of contrastPairs.values()) {
    if (pair.findings < 2 && pair.locations < 2) continue;
    const suggestion = pair.suggestedForeground
      ? `Changing ${pair.foreground} to ${pair.suggestedForeground.color} (${pair.suggestedForeground.ratio}:1) meets this measured threshold. Verify each location after applying.`
      : pair.suggestedBackground
        ? `Changing background ${pair.background} to ${pair.suggestedBackground.color} (${pair.suggestedBackground.ratio}:1) meets this measured threshold. Verify each location after applying.`
        : `Both ${pair.foreground} and ${pair.background} need adjustment to reach ${pair.required}:1.`;
    patterns.push({
      type: 'shared-contrast-pair',
      summary: `Color pair ${pair.foreground} on ${pair.background} fails ${pair.required}:1 across ${pair.findings} finding${pair.findings === 1 ? '' : 's'} (${pair.locations} location${pair.locations === 1 ? '' : 's'}). ${suggestion}`
    });
  }

  const byCheck = new Map();
  for (const f of findings) {
    if (f.status !== 'fail') continue;
    const count = byCheck.get(f.check) || {
      label: f.checkLabel || f.check,
      findings: 0,
      locations: 0
    };
    count.findings += 1;
    count.locations += (f.locations || []).length || 1;
    byCheck.set(f.check, count);
  }
  for (const [check, info] of byCheck) {
    if (info.locations < 3) continue;
    patterns.push({
      type: 'repeated-check',
      check,
      summary: `${info.label} has ${info.locations} failing locations (${info.findings} findings) — fixing a shared component or CSS class may resolve multiple items at once.`
    });
  }
  return patterns;
}

function explainReport(rawReport, { statuses = [], checks = [] } = {}) {
  validateReport(rawReport, 'report');
  const filtered = filterReport(rawReport, { statuses, checks });
  // A Pass or Exempt export can include positive evidence in the findings array.
  filtered.findings = filtered.findings.filter(f =>
    ['fail', 'review', 'untested'].includes(f.status)
  );
  const items = (filtered.findings || []).map(finding => {
    const meta = checkMeta[finding.check] || {
      priority: 'medium',
      who: 'Assistive technology and keyboard users',
      why: 'This accessibility issue can make the element harder to understand or operate.'
    };
    return {
      id: finding.id,
      priority: priority(finding, finding.locations?.length),
      status: finding.status,
      check: finding.check,
      checkLabel: finding.checkLabel,
      criterion: finding.criterion,
      rule: finding.rule,
      title: finding.title,
      evidence: finding.evidence,
      who: meta.who,
      why: buildWhy(finding, meta),
      whatToChange: buildWhatToChange(finding),
      fixConfidence: finding.fixConfidence,
      verify: finding.verify,
      contrast: finding.contrast,
      references: finding.references || [],
      locations: (finding.locations || []).map(loc => ({
        id: loc.id,
        label: loc.label,
        target: locationTarget(loc),
        ...(loc.evidence ? { evidence: loc.evidence } : {}),
        html: loc.html
      })),
      recheckCommand: recheckCommand(rawReport, [finding.check], isAAAFinding(finding))
    };
  });

  items.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);

  const manualFailures = (rawReport.manual || [])
    .filter(
      m => m.status === 'fail' && (!statuses.length || statuses.includes('fail')) && !checks.length
    )
    .map(m => ({
      ...manualAdvice(m),
      label: m.label,
      criterion: m.criterion,
      steps: m.steps,
      note: m.note
    }));

  const failingItems = items.filter(i => i.status === 'fail');
  const failingChecks = [...new Set(failingItems.map(i => i.check))];
  const hasAAA =
    failingItems.some(isAAAFinding) ||
    (rawReport.checks || []).some(c => /\b1\.4\.6\b/.test(c.criterion || ''));
  const counts = {
    high: items.filter(i => i.priority === 'high').length,
    medium: items.filter(i => i.priority === 'medium').length,
    review: items.filter(i => i.priority === 'review').length,
    untested: items.filter(i => i.priority === 'untested').length,
    manualFail: manualFailures.length
  };

  return {
    schema: 'page-accessibility-checker/explain@1',
    title: rawReport.title || 'Accessibility report',
    url: rawReport.url,
    pageState: rawReport.pageState || 'Default state',
    ...(filtered.filter ? { filter: filtered.filter } : {}),
    summary: {
      fail: failingItems.length + counts.manualFail,
      review: counts.review,
      untested: counts.untested,
      byPriority: counts
    },
    tasks: tickets({ ...filtered, manual: [] }),
    scope: rawReport.scope,
    patterns: detectPatterns(filtered.findings || []),
    items,
    manualFailures,
    notTested: rawReport.notTested || [],
    recheckAllCommand: failingChecks.length
      ? recheckCommand(rawReport, failingChecks, hasAAA)
      : null
  };
}

function formatExplainMarkdown(explained) {
  const s = explained.summary;
  const p = s.byPriority;
  const lines = [
    `# Accessibility Developer Guide: ${oneLine(explained.title)}`,
    '',
    `- **Page:** ${oneLine(explained.url)}`,
    `- **State:** ${oneLine(explained.pageState)}`,
    `- **Overview:** ${s.fail} confirmed failure${s.fail === 1 ? '' : 's'} (${p.high} high priority, ${p.medium} medium${p.manualFail ? `, ${p.manualFail} manual` : ''}) · ${s.review} needing human review · ${s.untested} not tested`
  ];
  if (explained.filter) {
    const bits = [];
    if (explained.filter.status?.length)
      bits.push(`status=${[explained.filter.status].flat().join(',')}`);
    if (explained.filter.checks?.length) bits.push(`checks=${explained.filter.checks.join(',')}`);
    lines.push(`- **Filter:** ${mdCode(bits.join(' '))}`);
  }

  if (explained.scope) lines.push(oneLine(explained.scope));
  lines.push(
    'Restore the original page state before retesting. The state argument labels the run and cannot reopen dialogs or sign in.'
  );
  if (explained.tasks?.length) {
    lines.push('', '## Developer tasks', '');
    for (const t of explained.tasks) {
      lines.push(
        '- ' + oneLine(t.problem) + ' (' + t.locations.length + ' locations) — ' + oneLine(t.impact)
      );
      if (t.rules) lines.push('  ' + oneLine(t.fix) + ' ' + oneLine(t.verify));
      if (t.example) lines.push('  Example only: ' + mdCode(oneLine(t.example)));
      for (const l of t.locations)
        if (l.review)
          lines.push('  Tester: ' + oneLine(l.review.status) + ' ' + oneLine(l.review.note));
    }
  }
  if (explained.patterns.length) {
    lines.push('', '## Quick Wins & Shared Root Causes', '');
    for (const pattern of explained.patterns) lines.push(`- ${oneLine(pattern.summary)}`);
  }

  const sections = [
    ['high', 'Fix First — High-Impact Failures'],
    ['medium', 'Fix Next — Medium-Impact Failures'],
    ['review', 'Verify Manually — Needs Human Review'],
    ['untested', 'Incomplete Coverage — Not Tested Automatically']
  ];

  for (const [key, heading] of sections) {
    const group = explained.items.filter(item => item.priority === key);
    if (!group.length) continue;
    lines.push('', `## ${heading} (${group.length})`);
    for (const item of group) {
      const id = item.id ? ` ${mdCode(item.id)}` : '';
      const conf = item.fixConfidence === 'conditional' ? ' *(conditional — confirm first)*' : '';
      lines.push('', `### ${oneLine(item.title)}${id}`);
      lines.push(
        `- **Check:** ${oneLine(item.checkLabel || item.check)} (${mdCode(item.check)}${item.rule ? ` / ${mdCode(item.rule)}` : ''}) · WCAG ${oneLine(item.criterion || 'n/a')}`
      );
      lines.push(`- **Who is affected:** ${oneLine(item.who)}`);
      lines.push(`- **Why it matters:** ${oneLine(item.why)}`);
      lines.push(`- **How to fix:** ${oneLine(item.whatToChange)}${conf}`);
      if (item.locations.length) {
        lines.push(`- **Where (${item.locations.length}):**`);
        for (const loc of item.locations) {
          const target = loc.target ? mdCode(loc.target) : oneLine(loc.label);
          const html = loc.html ? ` — ${mdCode(loc.html)}` : '';
          const locId = loc.id ? ` [${mdCode(loc.id)}]` : '';
          lines.push(`  - ${target}${locId}${html}`);
          if (loc.evidence) lines.push('    - ' + mdCode(oneLine(loc.evidence)));
        }
      }
      if (item.evidence) lines.push('- **Evidence:** ' + mdCode(oneLine(item.evidence)));
      if (item.verify) lines.push(`- **How to verify:** ${oneLine(item.verify)}`);
      lines.push(`- **Retest:** ${mdCode(item.recheckCommand)}`);
    }
  }

  if (explained.manualFailures.length) {
    lines.push('', `## Recorded Manual Failures (${explained.manualFailures.length})`, '');
    for (const m of explained.manualFailures) {
      if (m.fix) lines.push(oneLine(m.fix) + ' ' + oneLine(m.verify));
      lines.push(
        `- **${oneLine(m.label)}** (${oneLine(m.criterion || 'manual')}): ${oneLine(m.note || 'No note recorded.')}${m.steps ? ` Steps: ${oneLine(m.steps)}` : ''}`
      );
    }
  }

  if (!explained.items.length && !explained.manualFailures.length) {
    lines.push('', 'No matching issues found in this report.');
  }

  if (explained.recheckAllCommand) {
    lines.push(
      '',
      '## Retest All Failing Checks',
      '',
      ...mdFence(explained.recheckAllCommand, 'sh')
    );
  }

  if (explained.notTested.length) {
    lines.push('', `**Checks not run in this scan:** ${explained.notTested.join(', ')}`);
  }

  return lines.join('\n') + '\n';
}

module.exports = {
  explainReport,
  formatExplainMarkdown
};
