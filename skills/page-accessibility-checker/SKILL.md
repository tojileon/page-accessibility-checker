---
name: page-accessibility-checker
description: Audit a running page or prepared UI state with Page Accessibility Checker, explain WCAG findings as developer tasks, investigate contrast and verify fixes against a saved scan.
---

Run the checker from the project being assessed. Use `page-a11y` or run `node "<this skill directory>/page-a11y.cjs"` if the launcher is outside PATH. Use `page-a11y checks` to list the IDs accepted by `scan --checks` and `practice --checks`, with their labels and criteria. To run the Windows theme comparison (`theme`), use **Compare Night sky** in the toolbar after saving a normal-colour baseline.

## Choose the evidence

- If the user supplies a report, explain that scan first. For an existing Chrome session, use the extension on that tab. A fresh CLI profile can show a different page or signed-out state.
- For a developer handoff, save an unfiltered JSON scan, then run `page-a11y explain before.json --report handoff.md`. Give the user the report path and retain the JSON for comparison. Keep URLs, page text and review notes private. Omit credentials and anything typed into page fields.
- For the complete plain-text evidence, use **Copy report → Detailed audit** or the default CLI text format. The shorter **Copy report → Developer report** groups repeated evidence and shows representative locations. Use **Copy issue** or **Copy as Jira ticket** on a specific finding to include every affected location. These actions only prepare text. **Copy filtered only** applies to all three report formats, including **Copy report → JSON**. If Chrome blocks copying, use Ctrl+C or Command+C in the temporary dialog, then press Escape.

## Run an audit

- For a running site, use `page-a11y scan http://localhost:3000 --state "Home" --report home-audit.txt`. The default runs all twenty-three automatic groups. For a narrower request add, for example, `--checks text,graphic`. The unfiltered text export matches **Copy report → Detailed audit** and goes to the given path, relative to the current project. Omit the option for stdout. Add `--format json` for structured results or `--format summary` for a compact list, `--status fail,review` to filter displayed findings, `--viewport 375x812` for mobile/reflow layouts, `--standard aaa` for WCAG 2.2 AAA text contrast (1.4.6), `--no-reuse` to measure every contrast occurrence separately, `--wait-for SELECTOR` to wait for async UI rendering, `--header "Name: Value"` (repeatable) for request headers, and `--fail-on fail` (or `review`) to exit with code 2 when the report has confirmed failures (or findings needing review); code 1 means the scan did not complete.
- To audit several routes, viewports or states in one Chrome session, use `page-a11y batch audit-plan.json --format json --fail-on fail`. The JSON config holds `defaults` and `targets` (each with `url` or `practice: true`, `state`, optional `checks`, `viewport`, `standard`, `reuse`, `waitFor`, `headers`, `prepare`, and per-target `report` path).
- For a first run without a site, use `page-a11y practice --report practice-report.txt`. The bundled Account settings page runs locally inside the browser.
- An open dialog is scanned separately. Check the `surface` kind, title and selector before attributing a result to the whole page. Run a separate scan with the dialog closed for page coverage. Keep the `widget` group for dialog names and modal semantics. Report keyboard entry, containment, dismissal and return as manual checks until observed. Match the same component on retest.
- For a menu, listbox, popover or tooltip that closes on blur, the Chrome toolbar offers **Scan a dialog, menu or tooltip**. Start the countdown, then open the control. CLI preparation alone does not request a timed scan. Verify the captured scope and report focus indicators left untested.
- For a dialog, expanded menu or validation state, use `--prepare ./open-dialog.cjs` and a descriptive `--state`. The state name only labels the report. The hook must reach and verify the state. The runner calls the hook with the Playwright Page after navigation and scans that same tab. Example hook:

```js
module.exports = async function (page) {
  await page.getByRole('button', {name: 'Billing settings'}).click();
  await page.getByRole('dialog', {name: 'Billing settings'}).waitFor();
};
```

Each invocation creates a fresh Chrome for Testing profile unless `--profile-dir DIR` is passed. For sites requiring login:

- **Token/cookie headers:** pass `--header "Authorization: Bearer ..."` or `--header "Cookie: ..."` (headers are scoped strictly to the target's origin so they never leak to third-party subresources).
- **Interactive SSO, 2FA or passkey login:** ask the user to sign in once with `page-a11y login https://app.example.com/login --save-auth .a11y-auth.json` (or `--profile-dir .a11y-profile` inside the workspace/temp directory when using MCP, or `~/.cache/page-a11y-profile` for CLI-only use), then reuse it on `scan`, `batch`, `interact` (`--storage-state .a11y-auth.json` / `--profile-dir ...`) or MCP `scan_page` / `batch_scan` (`storageState` / `profileDir`). `localStorage` entries are scoped to each target's origin. Keep saved auth files and profile directories private and out of Git.
- **Test account form login:** use the project's authorised test login in a `--prepare` hook (in `batch`, logging in on target 1 stays logged in for subsequent targets).

Read the report header to confirm the final URL and page state. Read the individual checks, every grouped location, and the manual coverage at the end. Report confirmed failures, unresolved reviews and untested checks with their original meanings. Without a failure threshold, exit 0 means the report was produced. Check `scope`, `coverage`, `notTested` and individual check run states. A filtered export can retain whole-scan coverage and a separate `scanSummary`. Never infer WCAG conformance from a clean or partial scan.

Findings carry **Fix**, **Verify** and **Reference** lines where the checker can suggest them (`fix`, `verify` and `references` in JSON). Pass them on with the finding. Check `status` and `fixConfidence` separately. Confirm a conditional recommendation before applying it. A contrast fix names the ratio the element must reach and an example color with the same hue that meets it; when that example swaps which color is lighter, it also gives a background to keep the foreground. Check an example against the project’s design colors before using it, and rerun the same checks in the same named state to confirm a fix.

For `focus-indicator-lost`, check the reported locations using Tab and Shift+Tab. Confirm that the user can operate the control, or that focus reaches an intended destination such as an open dialog. Remove unconditional focus removal. Keep legitimate focus management.

For grouped contrast reviews, test each location separately. Prefer `locations[].evidence` when present and fall back to the finding's `evidence`. Pixel ranges can include softened edges. Identify which adjoining colours convey the actual cue before judging contrast. Never apply the first occurrence's measurements to the whole group.

Treat `meta-refresh-no-exceptions` as supplemental AAA review. A delay over 20 hours is covered by the Level A timing exception. Keep it out of confirmed A/AA failures and check the first valid refresh directive when verifying a change.

## Fix-and-verify loop with JSON reports

When inspecting and fixing a codebase, prefer `--format json` (`page-accessibility-checker/results@1`):

1. Save a baseline scan: `page-a11y scan http://localhost:3000 --state "Home" --format json --report before.json`.
2. Read a compact failure list without rescanning: `page-a11y summary before.json --status fail` (or pass `--format summary --status fail` directly to `scan`). Check `fixConfidence` (`"direct"` vs `"conditional"`) before applying an automatic change.
3. Locate the source component using each entry in `locations[]`: `html` (sanitized opening tag with classes, `id`, `data-*` and ARIA attributes, never user-entered field values), `selector` (top document), `shadowPath` (open shadow DOM chain), `framePath` + `frameSelector` (same-origin iframes), `tag`, `role`, `rect` and `label`.
4. For contrast failures, read `contrast` (`level`, `ratio`, `required`, `foreground`, `background`, `suggestedForeground`, `suggestedBackground`, `needsBothChanges`) rather than parsing prose, and match any color change to the project's design tokens.
5. Restore the same URL, named state, viewport and contrast settings. Rerun affected checks with the original preparation steps, for example `page-a11y scan http://localhost:3000 --state "Home" --checks text,button --format json --report after.json`. The state label alone cannot recreate the UI.
6. Run `page-a11y diff before.json after.json --format json --fail-on regression` (`page-accessibility-checker/diff@1`). Report verified fixes, new failures, changed verdicts, unresolved locations and `scope.notRerun` separately. An absent failure needs an explicit matching pass in a complete rerun. The CLI matches `locations[].retestKey` against `checks[].verifiedPasses`. Older reports, filters, changed states or missing targets can leave locations in `unverified`. A change to review or untested is still unresolved. A manual failure needs a recorded pass.

In Chrome, **Retest** reruns the checks behind an issue. **Run same checks again** repeats the last selection. The panel can also match the same live element in place. Read `comparison[]` when present. Outcomes count observations, so one task can have multiple outcomes.

For page structure, use `--checks heading,tree,region`. Read the heading outline alongside the suggested visual headings. Expand trees and load chart data before scanning. Use the screen reader to check whether the announced branch and series names distinguish the items.

For table, widget and speech-input checks use `--checks table,widget,label-name`. To compare a sort direction or widget state before and after an action, use one `page-a11y interact` workflow for both scans. Run the relevant checks, close the results panel, operate the control, then rerun the same checks in the same tab and named page state. The widget state comparison requires the same live element. Open **Display options and scan details** to read the recorded states.

## Explaining reports to developers

Use `page-a11y explain audit.json` or MCP `explain_report`. In `explain@1` JSON, start with `tasks`, then inspect `items` and `manualFailures`. Distinguish tasks, findings and affected locations in counts.

- Lead with confirmed barriers and high-impact repeated fixes. For each task, name the affected component and users, show the observed evidence, give a suggested change and a verification step, and include the WCAG criterion and reference where available.
- For ARIA issues use `components[].issues[].rules` to link finding and location IDs. Keep distinct components separate. For fields include the accessible-name source and visible caption association. A repeated colour pair suggests a shared style. Confirm the source before recommending a global change.
- Treat examples as patterns to adapt. Separate manual reviews and untested content from confirmed failures. For a guided review, select a location, follow the pass and fail instructions, enter a non-sensitive observation and choose **Pass**, **Fail** or **Not applicable**. Read `locations[].review` alongside the automated verdict. Preserve the report before a rerun replaces the check.

## MCP server

For MCP clients (Antigravity, Claude Code, Claude Desktop, Cursor, Codex), register `page-a11y mcp` (or `node "<this skill directory>/page-a11y.cjs" mcp`) as a local stdio MCP server. The client starts and stops it automatically. It exposes `list_checks`, `scan_page`, `batch_scan`, `diff_reports`, `summarize_report` and `explain_report` with the same options and schemas as the CLI. See [MCP-SETUP.md](MCP-SETUP.md) for exact per-client config paths, merge instructions, and a one-line handshake check so an agent can configure it automatically.

## Choose an extension workflow

| Task | How to use the extension |
| --- | --- |
| Uncover an element behind results | Drag the title bar to move or dock the panel and drag an edge or corner to resize. With the title focused, use arrows to move, Shift + arrows to resize, Home or End to dock and 0 to reset. Double-clicking the title bar also resets the saved layout. Small windows fit automatically. |
| Locate an issue or retest a fix | In the toolbar run all or choose checks. In results, select a location, use **Show on page**, then **Back to results**. **Run same checks again** repeats that selection. Results survive a reload in the same Chrome session and are marked **Saved before the page reloaded** until rerun; use **Copy report → Detailed audit** to keep them after Chrome quits. A subset rerun in the same named state retains its earlier findings for other groups. |
| Investigate text, an icon, or repeated controls | In **Settings**, turn off **Reuse identical contrast measurements** when you need to measure each occurrence separately. Use AA for an AA audit. Choose AAA only when the audit calls for enhanced text contrast. In the popup, open **Contrast tools** and select **Scan contrast**. Filter the findings, select an occurrence or show its box, and use **Copy report → Detailed audit** to save the evidence. A measured edge can still need review. |
| Measure two colours | Expand **Measure contrast manually**. Choose normal text, large text, or a meaningful graphic. Sample foreground and background from the visible capture (pixel coordinates also work), or enter known hex values. Label and save the measurement with its level. |
| Test interaction or assistive technology | Under **Manual**, select the relevant checks. Hide the panel, perform the task, reopen on the same document and named state, then save steps, observation and outcome. The checklist has a prompt for each WCAG 2.2 A/AA criterion that needs human judgement, grouped by principle, from text alternatives and media to keyboard, timing, consistency, forms, authentication and screen-reader status messages. Each entry records one criterion. Record speech only when observed with a running screen reader. |
| Compare Windows contrast themes | Save a normal baseline, enable Night sky on Windows, return to the same page state, then **Compare Night sky**. Results open in the shared panel as the page state “<state> (Night sky)”. Record platform and theme with the result. **Remove saved baseline** deletes the baseline for the current URL. |

For charts and maps, record information equivalence and the visible non-colour cue as separate manual outcomes. For text spacing, use **Apply WCAG text spacing**, inspect the page, and use **Restore original spacing**. Record a failure only when the change loses content or functionality.

For toolbar workflows, use `page-a11y interact URL --workflow ./inspect.cjs --report observation.txt`. The trusted local module exports an async function receiving `{page, openToolbar}`. Drive the inspected tab with the Playwright Page. Call `await openToolbar()` for the real popup. It supports `click(id)`, `clickText(label)`, `evaluate(expression)`, `wait(expression, description)` and `closed()`. Reopen it after actions that dismiss the popup. Return the observed text to save it. The [colour measurement example](examples/measure-pair.cjs) runs the real picker on a supplied pair and returns its saved result.

Use `--headed` for a visible browser and the relevant keyboard, display or assistive technology when the requested observation requires them. Record a check as untested when that environment is unavailable. An automatic report covers the tested page state and selected checks.

If Chrome cannot start, set `CHROME_BIN` to the Chrome for Testing executable or run `npx playwright-core install chromium` in the checker checkout. Run `npm ci` there if the Playwright dependency is missing.
