# AGENTS.md

Guide for AI coding agents working inside the **Page Accessibility Checker** repository.

## Repository Map

- `extension/` — Unpacked Chrome Manifest V3 extension (loaded directly from source; no bundler).
  - `extension/audit-checks.js` — Shared registry of all 23 automatic checks (+ optional `theme` check).
  - `extension/audit-content.js` — In-page audit coordinator (`wcagAudit`), contrast guidance (`contrastDetails`), axe semantic runner (`semantic`), and snapshot/restore.
  - `extension/audit-panel-dom.js` — Shared DOM helpers (`wcagUi.dom`): `uniqueMatch`, `authoredText`, `fieldIdentity`, `selectorInRoot`, `locatorPaths`, `openingTag`, `viewportRect`.
  - `extension/audit-tickets.js` — Shared developer tasks, manual guidance, priority, issue and Jira text. Loaded by the panel and the Node explain command.
  - `extension/audit-report.js` — Detailed report formatter (`format`) and structured JSON exporter (`data`, schema `page-accessibility-checker/results@1`).
  - `extension/audit-worker.js` — Service worker orchestrating contrast capture, scanner injection, and `chrome.storage.session` persistence.
  - `extension/audit-popup.js`, `extension/checker.js`, `extension/settings.js` — Toolbar popup and Settings UI.
  - `extension/scan/files.json` & `extension/script-groups.json` — **Authoritative script load order** for the contrast scanner, screenshot sampler (`rendered`), and results panel (`auditPanel`). Update only these manifests when adding or splitting files.
  - `extension/vendor/axe.min.js` — Must stay **byte-identical** to `node_modules/axe-core/axe.min.js` (`scripts/test.cjs` enforces this).
- `skills/page-accessibility-checker/` — Installable AI agent skill, CLI, and MCP server:
  - `page-a11y.cjs` — CLI (`checks`, `login`, `scan`, `practice`, `batch`, `summary`, `explain`, `diff`, `interact`, `mcp`).
  - `report-tools.cjs` — Pure Node report diffing (`diff@1`), filtering, compact summaries, batch formatting (`batch@1`), and option parsers.
  - `explain-report.cjs` — Plain-language developer triage & Markdown/JSON handoff (`explain@1`) with user impact, priority order, and root-cause grouping.
  - `mcp-server.cjs` — Zero-dependency stdio MCP server (`list_checks`, `scan_page`, `batch_scan`, `diff_reports`, `summarize_report`, `explain_report`).
  - `SKILL.md` & `MCP-SETUP.md` — Agent usage playbook and per-client MCP registration guide.
- `scripts/` — Dev/test/release helpers (`agent-browser.cjs`, `test.cjs`, `setup-agent.cjs`, `act-benchmark.cjs`, `package.py`).
- `tests/` — Playwright + Node tests (`*.cjs`), auto-discovered by `scripts/test.cjs`.
- `PROJECT_LEARNINGS.md` — Detailed historical lessons and UI/accessibility invariants; check relevant sections before modifying scanner, overlay, popup, or contrast logic.

## Core Invariants

1. **Privacy (never leak entered values):** Never include typed user values from editable controls (`input`, `textarea`, `select`, `contenteditable`, ARIA textboxes) in findings, fixes, locators, or HTML snippets. Use `authoredText()` and `openingTag()`.
2. **Backward-compatible JSON & exact text reports:** Keep `page-accessibility-checker/results@1` additive and preserve plain-text `format(state)` parity with **Copy report → Detailed audit**.
3. **Every audited axe rule needs a fix & verify step:** `tests/axe-fixes.cjs` enforces this (conditional advice for best-practice/experimental rules, direct fix for failures).
4. **Keep dependencies minimal:** Do not add runtime npm dependencies unless explicitly requested. Extension code runs directly in Chrome without a build step.
5. **Retesting:** A verified repair requires matching pass evidence. Cover unchanged, missing, partial and filtered cases in `tests/developer-tickets.cjs` and `tests/report-diff.cjs`.
6. **No hidden hooks / CI surprises:** Run Biome lint/format and tests locally on demand; keep them independent of Git push hooks.

## Commands

- **Lint (fast, no browser):** `npm run lint`
- **Format check / apply:** `npm run format:check` / `npm run format` (Biome: 2-space indent, single quotes, 100-col width)
- **List all tests:** `npm test -- --list`
- **Run targeted tests:** `npm test -- report-diff json-report` (matches test filenames by substring; sets `CHROME_BIN` and verifies `axe.min.js` parity)
- **Run full Chrome test suite:** `npm test`
- **Live W3C Before and After demo:** `npm run benchmark:bad` (network required, optional extracted extension and output directories after `--`)
- **W3C ACT benchmark:** `npm run benchmark:act` (supports `-- --rules afw4f7,2ee8b8` and `-- --update`)
- **Install local skill + CLI launcher:** `npm run setup:agent`
- **Package extension ZIP and SHA-256:** `python3 scripts/package.py`
- **Audit an extracted package:** `node scripts/audit-release.cjs <extracted-directory> <output.json>`

## Typical Edit Checklist

1. Make focused changes following existing module boundaries (`files.json` / `script-groups.json` if files are added).
2. Run `npm run lint` and `npm run format:check` (or `npm run format`).
3. Run targeted tests with `npm test -- <keywords>`, then full `npm test` for cross-cutting changes.
