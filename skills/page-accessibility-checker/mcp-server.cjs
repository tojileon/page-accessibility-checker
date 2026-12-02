#!/usr/bin/env node
'use strict';

// Local stdio MCP server (JSON-RPC 2.0, newline-delimited JSON) for Page Accessibility Checker.
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { version } = require('../../package.json');
const {
  validStatuses,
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
} = require('./report-tools.cjs');
const { explainReport, formatExplainMarkdown } = require('./explain-report.cjs');
const {
  scanChecks,
  themeWorkflow,
  practiceURL,
  defaultViewport,
  readJsonFile,
  parseCheckIds,
  loadPrepare,
  loadStorageState,
  normalizeBatchTargets,
  runTarget,
  save
} = require('./page-a11y.cjs');

const supportedVersions = ['2025-06-18', '2025-03-26', '2024-11-05'];

const tools = [
  {
    name: 'list_checks',
    description:
      'List all automatic WCAG 2.2 accessibility check IDs, labels and criteria accepted by scan_page and batch_scan.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false
    }
  },
  {
    name: 'scan_page',
    description:
      'Audit a running HTTP/HTTPS web page or the bundled practice page using the Page Accessibility Checker Chrome extension. Returns structured JSON (results@1) with deterministic IDs, sanitized HTML snippets, shadow/frame paths and structured contrast suggestions, or a compact summary.',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'HTTP or HTTPS URL to scan (omit when practice is true).'
        },
        practice: {
          type: 'boolean',
          description: 'Scan the bundled local Account settings practice page.'
        },
        state: {
          type: 'string',
          description: 'Descriptive page state label (1-100 chars, default "Default state").'
        },
        checks: {
          type: 'array',
          items: { type: 'string' },
          description: 'Subset of check IDs from list_checks. Omit or empty to run all 23 checks.'
        },
        viewport: {
          type: 'string',
          description: 'Browser viewport size as WIDTHxHEIGHT (e.g. "375x812" or "1280x720").'
        },
        standard: {
          type: 'string',
          enum: ['AA', 'AAA', 'aa', 'aaa'],
          description: 'WCAG 2.2 contrast standard (default "AA").'
        },
        reuse: {
          type: 'boolean',
          description: 'Reuse identical contrast measurements (default true).'
        },
        waitFor: {
          type: 'string',
          description:
            'Visible CSS selector to wait for after navigation before preparing/scanning.'
        },
        headers: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Extra HTTP request headers to send when navigating to the page.'
        },
        prepare: {
          type: 'string',
          description:
            'Path to a trusted local CommonJS module exporting async function(page) to reach a dialog or state.'
        },
        storageState: {
          type: 'string',
          description:
            'Path to a saved Playwright storageState JSON file (cookies + localStorage, e.g. from page-a11y login --save-auth).'
        },
        profileDir: {
          type: 'string',
          description:
            'Path to a dedicated persistent Chrome for Testing profile directory (e.g. from page-a11y login --profile-dir).'
        },
        status: {
          type: 'array',
          items: { type: 'string', enum: ['fail', 'review', 'untested'] },
          description: 'Filter returned findings to specific statuses.'
        },
        format: {
          type: 'string',
          enum: ['json', 'summary', 'text'],
          description: 'Output format (default "json").'
        },
        reportPath: {
          type: 'string',
          description:
            'Optional file path to save the full results@1 JSON report (useful as a baseline for diff_reports).'
        }
      },
      additionalProperties: false
    }
  },
  {
    name: 'batch_scan',
    description:
      'Audit multiple URLs, viewports, standards or prepared states in a single Chrome for Testing session (page-accessibility-checker/batch@1).',
    inputSchema: {
      type: 'object',
      properties: {
        defaults: {
          type: 'object',
          description:
            'Default checks, standard, reuse, viewport, waitFor, headers, prepare, state for all targets.'
        },
        targets: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              url: { type: 'string' },
              practice: { type: 'boolean' },
              state: { type: 'string' },
              checks: { type: 'array', items: { type: 'string' } },
              viewport: { type: 'string' },
              standard: { type: 'string', enum: ['AA', 'AAA', 'aa', 'aaa'] },
              reuse: { type: 'boolean' },
              waitFor: { type: 'string' },
              headers: { type: 'object', additionalProperties: { type: 'string' } },
              prepare: { type: 'string' },
              reportPath: { type: 'string' }
            }
          },
          description: 'List of page targets to scan in one browser session.'
        },
        status: {
          type: 'array',
          items: { type: 'string', enum: ['fail', 'review', 'untested'] }
        },
        storageState: {
          type: 'string',
          description:
            'Path to a saved Playwright storageState JSON file applied to the batch browser session.'
        },
        profileDir: {
          type: 'string',
          description:
            'Path to a dedicated persistent Chrome for Testing profile directory for the batch browser session.'
        },
        format: {
          type: 'string',
          enum: ['json', 'summary', 'text'],
          description: 'Output format (default "json").'
        },
        reportPath: {
          type: 'string',
          description: 'Optional file path to save the batch output.'
        }
      },
      required: ['targets'],
      additionalProperties: false
    }
  },
  {
    name: 'diff_reports',
    description:
      'Compare two page-accessibility-checker/results@1 reports (by file path or inline JSON) to verify fixes and catch regressions across compared checks.',
    inputSchema: {
      type: 'object',
      properties: {
        beforePath: { type: 'string', description: 'Path to baseline results@1 JSON file.' },
        afterPath: { type: 'string', description: 'Path to updated results@1 JSON file.' },
        before: { type: 'object', description: 'Inline baseline results@1 JSON object.' },
        after: { type: 'object', description: 'Inline updated results@1 JSON object.' },
        status: {
          type: 'array',
          items: { type: 'string', enum: ['fail', 'review', 'untested'] }
        },
        format: {
          type: 'string',
          enum: ['summary', 'json', 'text'],
          description: 'Output format (default "summary").'
        }
      },
      additionalProperties: false
    }
  },
  {
    name: 'summarize_report',
    description:
      'Read and filter a saved page-accessibility-checker/results@1 JSON report without launching Chrome.',
    inputSchema: {
      type: 'object',
      properties: {
        reportPath: { type: 'string', description: 'Path to a saved results@1 JSON file.' },
        status: {
          type: 'array',
          items: { type: 'string', enum: ['fail', 'review', 'untested'] }
        },
        checks: {
          type: 'array',
          items: { type: 'string' }
        },
        format: {
          type: 'string',
          enum: ['summary', 'json', 'text'],
          description: 'Output format (default "summary").'
        }
      },
      required: ['reportPath'],
      additionalProperties: false
    }
  },
  {
    name: 'explain_report',
    description:
      'Turn a saved or inline page-accessibility-checker/results@1 report into a plain-language developer guide with user impact ("who is affected" / "why it matters"), priority order (high/medium/review), shared root-cause quick wins, exact fixes and retest commands.',
    inputSchema: {
      type: 'object',
      properties: {
        reportPath: { type: 'string', description: 'Path to a saved results@1 JSON file.' },
        report: { type: 'object', description: 'Inline results@1 JSON object.' },
        status: {
          type: 'array',
          items: { type: 'string', enum: ['fail', 'review', 'untested'] }
        },
        checks: {
          type: 'array',
          items: { type: 'string' }
        },
        format: {
          type: 'string',
          enum: ['markdown', 'json'],
          description: 'Output format (default "markdown").'
        }
      },
      additionalProperties: false
    }
  }
];

function parseStatusArray(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('status must be an array of fail, review or untested.');
  const statuses = [...new Set(raw.map(item => String(item).trim().toLowerCase()))];
  if (statuses.some(s => !validStatuses.includes(s))) {
    throw new Error(`status entries must be one of: ${validStatuses.join(', ')}.`);
  }
  return statuses;
}

function parseFormat(raw, fallback) {
  const format = raw === undefined || raw === null ? fallback : String(raw).trim().toLowerCase();
  if (!['json', 'summary', 'text'].includes(format)) {
    throw new Error('format must be "json", "summary" or "text".');
  }
  return format;
}

async function callTool(name, args = {}) {
  if (name === 'list_checks') {
    return JSON.stringify(
      {
        checks: scanChecks.map(({ id, label, criterion }) => ({ id, label, criterion })),
        note: themeWorkflow
      },
      null,
      2
    );
  }

  if (name === 'summarize_report') {
    if (!args.reportPath || typeof args.reportPath !== 'string')
      throw new Error('reportPath is required.');
    const format = parseFormat(args.format, 'summary');
    const statuses = parseStatusArray(args.status);
    const ids = parseCheckIds(args.checks);
    const loaded = validateReport(readJsonFile(args.reportPath, 'report'), 'report');
    const filtered = filterReport(loaded, { statuses, checks: ids });
    if (format === 'json') return JSON.stringify(filtered, null, 2);
    if (format === 'summary') return formatSummary(filtered).trimEnd();
    return formatFilteredText(filtered).trimEnd();
  }

  if (name === 'explain_report') {
    const format =
      args.format === undefined || args.format === null
        ? 'markdown'
        : String(args.format).trim().toLowerCase();
    if (!['markdown', 'json'].includes(format))
      throw new Error('format must be "markdown" or "json".');
    const statuses = parseStatusArray(args.status);
    const ids = parseCheckIds(args.checks);
    const loaded =
      args.report ?? (args.reportPath ? readJsonFile(args.reportPath, 'report') : null);
    if (!loaded) throw new Error('Provide reportPath or report.');
    const explained = explainReport(loaded, { statuses, checks: ids });
    if (format === 'json') return JSON.stringify(explained, null, 2);
    return formatExplainMarkdown(explained).trimEnd();
  }

  if (name === 'diff_reports') {
    const format = parseFormat(args.format, 'summary');
    const statuses = parseStatusArray(args.status);
    const before =
      args.before ?? (args.beforePath ? readJsonFile(args.beforePath, 'baseline report') : null);
    const after =
      args.after ?? (args.afterPath ? readJsonFile(args.afterPath, 'updated report') : null);
    if (!before || !after) {
      throw new Error('Provide beforePath/before and afterPath/after.');
    }
    const diff = diffReports(before, after, { statuses });
    if (format === 'json') return JSON.stringify(diff, null, 2);
    return formatDiff(diff, format === 'summary').trimEnd();
  }

  if (name === 'scan_page') {
    const practice = Boolean(args.practice);
    if (!practice && (!args.url || typeof args.url !== 'string'))
      throw new Error('Provide url or set practice: true.');
    const url = new URL(practice ? practiceURL : args.url);
    if (!['http:', 'https:'].includes(url.protocol))
      throw new Error('Use an HTTP or HTTPS page URL.');
    const state = String(args.state ?? 'Default state').trim();
    if (!state || state.length > 100)
      throw new Error('Specify a page state of 1 to 100 characters.');
    const ids = parseCheckIds(args.checks);
    const viewport = parseViewport(args.viewport);
    const standard = parseStandard(args.standard);
    const reuse = args.reuse !== false;
    const waitFor = args.waitFor ?? null;
    if (waitFor !== null && (typeof waitFor !== 'string' || !waitFor.trim()))
      throw new Error('waitFor must be a non-empty selector string.');
    const headers = parseHeaders(args.headers);
    const prepare = loadPrepare(args.prepare);
    const storageState = loadStorageState(args.storageState);
    const profileDir =
      args.profileDir === undefined || args.profileDir === null
        ? null
        : path.resolve(args.profileDir);
    const statuses = parseStatusArray(args.status);
    const format = parseFormat(args.format, 'json');
    const reportPath = args.reportPath ? path.resolve(args.reportPath) : null;
    if (reportPath) fs.accessSync(path.dirname(reportPath), fs.constants.W_OK);

    const { withBrowser, applyStorageState } = require('../../scripts/agent-browser.cjs');
    const outcome = await withBrowser(
      async (browser, extension) => {
        const context = browser.contexts()[0];
        const page = context.pages()[0] || (await context.newPage());
        if (storageState) await applyStorageState(context, page, storageState);
        return await runTarget(browser, extension, page, {
          url,
          practice,
          state,
          ids,
          standard,
          reuse,
          viewport,
          waitFor,
          headers,
          prepare
        });
      },
      undefined,
      { profileDir }
    );

    if (reportPath) {
      const toSave = reportPath.endsWith('.json')
        ? JSON.stringify(outcome.results, null, 2) + '\n'
        : outcome.text;
      save(reportPath, toSave, 'silent');
    }
    const filtered = filterReport(outcome.results, { statuses });
    if (format === 'json') return JSON.stringify(filtered, null, 2);
    if (format === 'summary') return formatSummary(filtered).trimEnd();
    return (statuses.length ? formatFilteredText(filtered) : outcome.text).trimEnd();
  }

  if (name === 'batch_scan') {
    const format = parseFormat(args.format, 'json');
    const statuses = parseStatusArray(args.status);
    const reportPath = args.reportPath ? path.resolve(args.reportPath) : null;
    if (reportPath) fs.accessSync(path.dirname(reportPath), fs.constants.W_OK);
    const targets = normalizeBatchTargets(
      { defaults: args.defaults || {}, targets: args.targets },
      process.cwd()
    );
    const storageState = loadStorageState(args.storageState ?? args.defaults?.storageState);
    const rawProfile = args.profileDir ?? args.defaults?.profileDir;
    const profileDir = rawProfile ? path.resolve(rawProfile) : null;
    const { withBrowser, applyStorageState } = require('../../scripts/agent-browser.cjs');
    const rawTexts = [];
    const unfilteredSummaries = [];
    const results = await withBrowser(
      async (browser, extension) => {
        const context = browser.contexts()[0];
        const page = context.pages()[0] || (await context.newPage());
        if (storageState) await applyStorageState(context, page, storageState);
        const items = [];
        for (let i = 0; i < targets.length; i++) {
          const spec = targets[i];
          if (i > 0) await page.goto('about:blank');
          const viewportLabel =
            (spec.viewport || defaultViewport).label ||
            `${defaultViewport.width}x${defaultViewport.height}`;
          try {
            const outcome = await runTarget(browser, extension, page, spec, { reset: i > 0 });
            const filtered = filterReport(outcome.results, { statuses });
            rawTexts.push(statuses.length ? formatFilteredText(filtered) : outcome.text);
            unfilteredSummaries.push(outcome.results.summary);
            if (spec.reportPath) {
              const targetContent = spec.reportPath.endsWith('.json')
                ? JSON.stringify(outcome.results, null, 2) + '\n'
                : outcome.text;
              save(spec.reportPath, targetContent, 'silent');
            }
            items.push({
              index: i,
              url: outcome.results.url,
              pageState: spec.state,
              viewport: viewportLabel,
              standard: spec.standard,
              reuse: spec.reuse,
              report: filtered
            });
          } catch (error) {
            rawTexts.push('');
            unfilteredSummaries.push(null);
            items.push({
              index: i,
              url: spec.url.href,
              pageState: spec.state,
              viewport: viewportLabel,
              standard: spec.standard,
              reuse: spec.reuse,
              error: error.message
            });
          }
        }
        return items;
      },
      undefined,
      { profileDir }
    );
    const summary = {
      targets: results.length,
      failedTargets: unfilteredSummaries.filter(s => s?.fail > 0).length,
      errors: results.filter(r => Boolean(r.error)).length,
      fail: unfilteredSummaries.reduce((sum, s) => sum + (s?.fail || 0), 0),
      review: unfilteredSummaries.reduce((sum, s) => sum + (s?.review || 0), 0),
      untested: unfilteredSummaries.reduce((sum, s) => sum + (s?.untested || 0), 0)
    };
    const batch = {
      schema: 'page-accessibility-checker/batch@1',
      ...(statuses.length ? { filter: { status: statuses } } : {}),
      summary,
      results
    };
    const output =
      format === 'json'
        ? JSON.stringify(batch, null, 2)
        : formatBatch(batch, format, rawTexts).trimEnd();
    if (reportPath) save(reportPath, output + '\n', 'silent');
    return output;
  }

  throw Object.assign(new Error(`Unknown tool: ${name}`), { jsonRpcCode: -32602 });
}

async function handleMessage(message) {
  if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0') {
    return {
      jsonrpc: '2.0',
      id: message?.id ?? null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' }
    };
  }
  const hasId = Object.hasOwn(message, 'id') && message.id !== undefined;
  const { id, method, params } = message;

  // Notifications carry no id and must never receive a response.
  if (!hasId) return null;

  if (method === 'initialize') {
    const requested = params?.protocolVersion;
    const protocolVersion = supportedVersions.includes(requested) ? requested : '2024-11-05';
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'page-accessibility-checker', version }
      }
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools } };
  }

  if (method === 'tools/call') {
    const toolName = params?.name;
    const toolArgs = params?.arguments ?? {};
    if (typeof toolName !== 'string' || !tools.some(t => t.name === toolName)) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: `Unknown tool: ${String(toolName)}` }
      };
    }
    try {
      const text = await callTool(toolName, toolArgs);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text }]
        }
      };
    } catch (error) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: error.message }],
          isError: true
        }
      };
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${String(method)}` }
  };
}

function startServer() {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let queue = Promise.resolve();
  const write = response => {
    if (response) process.stdout.write(JSON.stringify(response) + '\n');
  };
  rl.on('line', line => {
    const trimmed = line.trim();
    if (!trimmed) return;
    queue = queue.then(async () => {
      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch (error) {
        write({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: `Parse error: ${error.message}` }
        });
        return;
      }
      const response = await handleMessage(parsed);
      write(response);
    });
  });
  return new Promise(resolve => {
    rl.on('close', () => {
      queue.then(resolve, resolve);
    });
  });
}

module.exports = {
  tools,
  handleMessage,
  startServer
};

if (require.main === module) {
  startServer().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
