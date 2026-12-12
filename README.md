# Page Accessibility Checker

A Chrome extension for running selected WCAG 2.2 A/AA checks on the current page, recording keyboard and screen-reader tests, and copying reproducible findings for developers. Check results describe the inspected elements and the named page state.

**2.11.0** · [Release notes](RELEASE_NOTES.md) · [Report options](#choose-a-report) · [Verification](#release-verification)

Version 2.11.0 prioritises fixes, groups repeated findings, records per-location reviews and checks whether a rerun actually verified a repair.

Using an AI agent? Follow the [agent setup and first scan instructions](#use-with-an-ai-agent).

## Install in Chrome

Install directly from the **[Chrome Web Store](https://chrome.google.com/webstore/detail/emfnapdaocfgjaneklnkoiacoocbdjdn)** (recommended).

You can also install the [published 2.11.0 release](https://github.com/tojileon/page-accessibility-checker/releases/tag/v2.11.0) manually.

1. [Download Page Accessibility Checker 2.11.0 (ZIP)](https://github.com/tojileon/page-accessibility-checker/releases/download/v2.11.0/Page-Accessibility-Checker-2.11.0.zip) · [SHA-256 checksum](https://github.com/tojileon/page-accessibility-checker/releases/download/v2.11.0/Page-Accessibility-Checker-2.11.0.zip.sha256)
2. Extract the ZIP to a folder you can keep on your computer.
3. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
4. If an older unpacked version is installed from a different folder, copy any reports you want to keep and select **Remove** on that version.
5. Select **Load unpacked** and choose the extracted folder that contains `manifest.json`. Check that the **Page Accessibility Checker** card shows **2.11.0**.

To run from this checkout, use **Load unpacked** with the `extension` folder or the [locally built package](#package) after extraction. If the same folder is already loaded, select **Reload** on the extension card, close any old results panel and run a fresh scan.

## Run your first scan in Chrome

1. Open the web page you want to inspect. In Chrome's toolbar, open **Extensions** and select **Page Accessibility Checker**. Choose **Check this page** to run all 23 automatic checks.
2. Select a numbered box to read the evidence beside the element. Page-level findings appear in the results list. In 2.11.0, choose **Copy report → Developer report** to share a prioritised list of fixes. In release 2.10.0, use **Copy report** for the detailed findings.

## Read and retest findings

Version 2.11.0 groups findings under **Fix first**, **Fix next**, **Review manually** and **Could not test**, followed by passing and exempt observations. Priority reflects likely impact and repetition. It does not change the WCAG level. Passing boxes start hidden. Select **Pass** or use an individual row’s checkbox to see them.

Expand a finding to see who is affected, where to look, what to change and how to verify the result. **Technical evidence** reveals additional details. When available, compare the observed opening tag or measured colours with the suggested example. Adapt example markup, names and colours to the page.

For a review, select the affected location and follow the pass and fail guidance. Optionally enter an observation without personal details, then select **Pass**, **Fail** or **Not applicable** to save it. Your verdict appears alongside the automatic finding for that run. Copy it before rerunning the check.

Select a status to filter the results and page boxes. Each button counts findings. **Fail + Review needed** shows both groups. You can also filter by check type or search findings by text, selector or rule. A box's number matches its row. An element can pass one check and fail another. Use a row's checkbox to show or hide its boxes. **Hide boxes** and **Show boxes** preserve the current selections. **Show tab order** draws numbered sequential focus badges (`2.4.3`) over visible controls, and **Page outline (headings and landmarks)** lets you inspect skipped heading levels and jump directly to headings or landmarks.

Expanded contrast findings show measured and suggested color swatches with one-click hex copy and a temporary **Preview on page** toggle (restored automatically when toggled off or when the panel closes). **Copy report → JSON** copies the structured `page-accessibility-checker/results@1` payload directly for AI coding agents. When you run a subset or contrast-only scan in a page state that already has earlier checks, the check filter defaults to **Most recent run** so you see only the new scan first (switch to **All checks** to view earlier checks kept in that state).

Repeated contrast reviews share a row when the same test and threshold apply. Select a **Location** to see the evidence for that occurrence. A pixel range for a multicolour image can include softened edges. Identify the parts that convey meaning before deciding whether they meet 3:1. The detailed audit and JSON preserve each location's evidence.

Opening a box keeps the panel and other boxes visible. **Close result** or Escape returns focus to its badge. To inspect one occurrence of a grouped finding, expand the finding and select **Show on page**. **Back to results** returns to that finding.

Drag the **Accessibility results** title bar to move the panel. Drag it to the left or right edge to dock it at the bottom of that side. Drag an edge or corner to resize. Escape cancels a drag. Double-click the title bar to restore the default size and position.

With the title focused, use the arrow keys to move by 32 pixels or Shift + arrows to resize. Home docks left, End docks right and 0 resets the layout. To return to the title from **Close**, press Shift + Tab.

Chrome remembers the panel layout locally across sites. At widths up to 480 CSS pixels or heights below 384 CSS pixels, the panel fits the window automatically and restores your preference when space allows. Chrome positions the toolbar popup.

On narrow screens, the copy controls can scroll within the footer so enlarged text still leaves room to read findings. When the viewport is very short, the whole panel scrolls.

To scan a subset, open **Choose checks**, select the checks and press **Run selected**. **Run same checks again** repeats the last selection. When testing several states of one page, give each a descriptive **Page state** before scanning, such as “Billing dialog open”.

**Retest** reruns the check or checks behind an issue. The comparison counts individual observations, so a single group can have several outcomes. A **Verified pass** needs a matching pass from a complete check with comparable settings. The checker matches the same live element or a unique page ID. A missing or ambiguous match stays unverified. **Not retested** identifies earlier checks outside the rerun.

For text over CSS background images, the checker compares visible text with a second capture that hides the text. It uses this measurement only when the layout stays stable and the pixels support a consistent verdict. For a repeating background that extends beyond the viewport, it can also verify a small cached PNG or GIF when every pixel is the same opaque colour and the image covers the text. A cache miss leaves the normal screenshot and manual checks available.

### Scan a dialog, menu or tooltip

Open a dialog and choose **Check open dialog**. The checker saves the dialog separately from the page behind it. In **Page state** you can switch between the two reports. Close the dialog to run the full page check again.

For a menu or tooltip that disappears when you click the toolbar, expand **Scan a dialog, menu or tooltip**. Choose a delay of 3, 5 or 10 seconds, press **Start scan** and open the control before the countdown ends. Use **No delay** for an already open control. The checker recognises native dialogs and popovers, ARIA dialogs, menus, listboxes and tooltips, and expanded popup buttons linked with `aria-controls`. A missing target produces a message. Browser-owned prompts, closed shadow roots and unmarked floating elements can be outside its reach.

A component scan runs up to 20 groups. Page title, bypass blocks and zoom stay with the page. Language and timing checks cover only passages and moving text inside the component. The checker leaves focus indicators for manual testing on transient controls because moving focus could dismiss them. A menu may close when results receive focus. The report keeps the captured evidence.

**Widget roles and states** checks the dialog name and modal semantics. For the keyboard reviews, close the checker panel, then open the dialog with the keyboard. Check where focus lands, Tab and Shift+Tab across both ends of a modal, try Escape and the keyboard close action, and check where focus returns. The checker never dismisses the dialog to perform these tests. Use **Open results** to record your observations.

The panel and copied reports identify the scanned component. JSON adds an optional `surface` object with its kind, title, selector and whether a name source was found. Reopen the same component before retesting. To recapture a transient control, repeat the countdown.

### Choose a report

Open **Copy report** in the results footer and choose a format. With a keyboard, use the arrow keys to move between formats, Enter to copy, or Escape to cancel.

| Action | What you get |
| --- | --- |
| **Developer report** | Prioritised tasks with representative locations, impact, fixes, verification and WCAG links. Repeated evidence can share one task, so task counts can differ from the panel’s finding counts. |
| **Detailed audit** | Full plain-text audit with every affected location, technical evidence, scan details and manual observations. |
| **JSON** | Structured findings, locations, tester decisions, coverage and retest evidence in the existing `page-accessibility-checker/results@1` schema. |
| **Copy issue** or **Copy as Jira ticket** | A single finding or component with reproduction steps and its full list of evidence locations. The Jira option adds a summary and description for pasting into a ticket. |

A brief confirmation appears after copying. If Chrome blocks clipboard access, as it can on HTTP pages, a temporary dialog opens with the text selected. Press Ctrl+C or Command+C, then Escape or **Close** to return to the same place in the results. Your filters stay in place.

### What the report covers

By default, the three report exports use the whole scan even when the list is filtered. When a filter is active, select **Copy filtered only** to limit the findings. A filtered copy keeps the original scan coverage and limitations. JSON identifies the filter in `filter` and preserves the original counts in `scanSummary`. Save an unfiltered JSON copy for comparisons.

For example, select **Fail** and check **Copy filtered only**. Both text exports now cover failures only. **Detailed audit** lists all matching locations. **Developer report** summarises them by task. With **Pass** or **Exempt** selected alone, use **Detailed audit** or **JSON** for the matching observations. The developer report has no tasks for those statuses.

The **WCAG 2.2 A/AA coverage** section identifies criteria checked automatically, partial checks (such as a skipped embedded document), recorded manual verdicts and criteria with no evidence. A check that could not finish gives no evidence. An AAA text contrast scan also counts toward 1.4.3. Use the report alongside keyboard and screen-reader testing when assessing conformance.

ARIA findings appear under the affected component’s name, role and selector. When several rules point to the same markup problem, the panel and **Detailed audit** explain it once, describe who it affects and give a fix to verify. Expand the component to inspect each rule and location. **JSON** links each explanation to the same finding and location IDs.

In the library catalogue example, 39 rows in the **Collections** tree put `role="treeitem"` on an inner `<span>`. The report gives one fix for those rows and a separate explanation for the **Reading formats** listbox. [Previous report](reports/aria-components/before.txt) · [Updated report on the same page](reports/aria-components/after.txt) · [Rescan after repairing the markup](reports/aria-components/repaired.txt)

## Automatic checks

An expanded finding and **Detailed audit** give a **Fix** and a **Verify** step where the scan can suggest one, with a **Reference** link to the W3C Understanding page for each WCAG criterion the finding names. Every axe rule the checks use has a fix for its failures, or for its review findings when axe marks the rule best practice or experimental. Advice for a finding that needs review is conditional, such as “If the element is a heading…”, because the scan cannot confirm the problem. Fixes describe the observed condition and never include text entered in a field.

The automatic checks cover text contrast, non-text contrast, button and menu item names, link names, field names, image and object alternatives, document title, frame titles, bypass blocks, page language and language of parts, input purpose, links distinguishable without colour, keyboard access to scrolling content, focus indicators, zoom blocked by the viewport, page refresh and moving text, pointer target size/spacing, heading semantics, tree, list and description list relationships, region and chart series names, table headers and sorting, widget roles and states, and visible labels in accessible names. A region with no accessible name is listed under **Needs review** as **Best practice**, because without a name it is not exposed as a landmark. **Focus indicators** (2.1.1, 2.4.7, 2.4.11) moves focus to each keyboard-focusable control by script and compares its styles, its labels, the next two elements and three ancestors before and after focus, while also checking whether a fixed or sticky overlay covers the focused control. A fully covering opaque overlay can trigger **Fail** (`focus-not-obscured`). Partial coverage or uncertainty about opacity triggers **Needs review** (`focus-partially-obscured`). If a direct, unconditional `onfocus` handler calls `blur()` and focus falls back to the page body, the checker reports **Control removes keyboard focus**. Other observed losses to the body need keyboard review. An intentional transfer to another control does not trigger this finding. Test with Tab and Shift+Tab to confirm where focus moves and whether each control works. A control with no visible change fails when its outline is removed and needs review otherwise. Focus and blur handlers on the page run, so this check runs after the others and returns focus and the scroll position to where they were. It checks up to 400 controls in the main document, including controls inside open shadow roots and slotted controls. Findings identify editable fields by an authored label or a fallback such as “Password field”. Indicator contrast still needs a separate measurement. Heading scans include an outline. Possible visual headings, ambiguous tree branches and peer regions sharing a name need human review. Chart series are checked when exposed as regions. The semantic and geometry checks use the bundled [axe-core 4.12.1](https://github.com/dequelabs/axe-core/tree/v4.12.1) under its [included MPL licence](extension/vendor/AXE-LICENSE.txt). The bundled checks work offline. An icon check may request an uncached SVG from the inspected site. Embedded documents excluded from a semantic scan are listed as **Not tested**. Target sizes needing an exception decision are listed under **Needs review**.

In an ARIA grid or table, a column header with no cell in its column in any other row fails 1.3.1; headers with spanning cells are left to review. For a native data table, open **Inspect data cell headers** in the results, enter a row and column (both start at 1), and choose **Inspect cell**. The inspector reads the current table. For sorting or a widget state change, scan, close the results, operate the control and rerun the same checks in the same named page state. Open **Display options and scan details** to read the recorded states. A before/after comparison requires the same live element. Check the visible indicator and screen-reader announcement against the recorded state. An interactive header may serve another purpose, so missing sort direction needs review.

**Form field names** shows how each field gets its name and how its visible caption is linked. It recognises explicit and wrapping HTML labels and follows each `aria-labelledby` reference in order. A nearby caption or unresolved reference prompts review even when a title or ARIA label supplies a name. Passing fields appear in **Detailed audit** under **Scan details**.

**Visible label in accessible name** compares the displayed words with the computed name, as whole words ignoring case and punctuation, so “Discover It” does not match “Discover Italy”. The report quotes both for mismatches. An axe best-practice finding such as `aria-allowed-role` appears under **Needs review** with the criterion **Best practice**. Violations of the rules axe marks experimental (`label-content-name-mismatch` and `td-has-header`) also appear under **Needs review**, with a note to confirm them. An image button with no alternative is reported once, under **Button names** with 1.1.1 and 4.1.2, when both Button names and Image alternatives run.

**Widget roles and states** also checks focusable controls inside an ARIA-hidden region and interactive controls nested inside other controls. The report includes the container and the affected controls reported by axe.

## Manual checklist

The 51 entries are grouped under Perceivable, Operable, Understandable and Robust. Each records a verdict for one success criterion. Together with the automatic checks, they reach every WCAG 2.2 A/AA criterion.

Open **Manual**, expand a group and select the tests you want. Each group shows its selection count. **Select all** selects a group or the whole list. Choose **Start selected** at the bottom of the popup, then **Hide panel to test**. Reopen the popup on the same page to resume, record your steps, observation and outcome, and save. The popup remembers open groups. **Open results** also works for a manual-only report.

Under **Manual**, select **Chart or map information without sight** and **Chart or map without colour alone** to record independent results. Use **Find possible alternatives** to locate candidate graphics, descriptions and tables. Compare a value or trend using the same filters, then record which visible cues distinguish the series or regions.

For **Text spacing**, choose **Apply WCAG text spacing**, hide the popup and operate the page. It sets line height to 1.5, paragraph spacing to 2em, letter spacing to 0.12em and word spacing to 0.16em. The check lists newly clipped text and possible overlap with controls in the viewport. Rerun it after scrolling or opening controls. Inspect any loss before assigning a verdict. **Restore original spacing** removes the test stylesheet without reloading the page. The tool reports coverage limits for author style overrides and samples the main document.

For **Reflow (1.4.10)**, resize the viewport to 320 CSS px (or 1280 px at 400% zoom) and choose **Check horizontal overflow** to measure document overflow and list up to 12 overflowing leaf elements with their selectors.

## Saved results

Audit findings, manual records and drafts are associated with the named state and URL. They are kept in Chrome’s session storage, which stays in memory and is cleared when Chrome quits, so they survive reloading the page or returning to the same URL. When you reopen the extension after a reload, select **Open results**: restored checks are marked **Saved before the page reloaded** until you run them again, and page boxes appear only where the saved element is still found. The 20 most recently saved pages are kept. Copy the report to keep it after Chrome quits. **Clear results…** asks for confirmation, then removes every state, manual record and draft for the page, including the copy kept for a reload. Selecting a new state starts a separate record. Rerunning a subset updates its timestamp and keeps the other check results in that state.

## Contrast tools, measurements and settings

Select **Settings** at the top of the popup to choose the contrast standard (WCAG 2.2 AA or AAA) and whether to **Reuse identical contrast measurements**. Changes are saved straight away. The standard applies to **Scan contrast** and **Compare Night sky**, and is where manual measurements start (switch **Standard for this measurement** to compare AA and AAA without changing it); reuse applies to every scan that includes a contrast check, including **Check this page** and **Run selected**. The settings are also available from the extension's **Details** page in Chrome.

**Contrast tools** holds **Scan contrast** and a line naming the standard and reuse setting it will use. **Scan contrast** runs the text and icon contrast checks at the selected standard and opens the same **Accessibility results** panel as the other checks, so its results use the page state, are kept across a reload and can be rerun with **Run same checks again** at the same standard. At AAA, text contrast is reported under 1.4.6. Copies of the same icon image at the same size with identical measurements are listed as one finding, such as **dots icon ×2**, with each occurrence selectable. **Check this page** and **Run selected** always use the AA thresholds.

A contrast failure’s fix names the ratio the element must reach, such as 4.5:1 for body text, 3:1 for large text and icons, or 7:1 for body text at AAA. It also gives an example: the closest color to the measured foreground that meets the ratio on the same background, found by darkening or lightening that color. When the example swaps which color is lighter, or no foreground can pass, the fix also gives a background that meets the ratio with the current foreground, or says to change both colors. A measurement across a gradient or unresolved paint has no single color pair and gets no example.

The page scan includes visible text in table cells, captions, definition lists and ordinary text containers. It includes text placed directly in a shadow root. Text the same colour as its background inside an `aria-hidden` region, and decorative runs of four or more symbols outside controls (such as `----====`), are listed under **Review needed** instead of failing. A single symbol that does a job, such as … or *, still needs 4.5:1. For uncertain text, the scanner can briefly suppress text paint and compare two local viewport captures to verify the background beneath the letters.

For solid text and graphic colours, the scanner resolves modern CSS colours such as `oklch()`, `lab()` and `color(display-p3 …)` into sRGB and keeps their opacity when combining layers.

For closely spaced text, the scanner checks whether neighbouring letters can actually overlap. It can also measure separated marks on solid SVG backgrounds and labels beside background icons.

The scan also measures compact icons beside form fields and numeric values and can isolate an icon from a CSS sprite beneath a transparent gradient.

The scan keeps decorative separators in the results as **Exempt** when the surrounding links establish their purpose. A low-contrast home-page image beside a linked site name can require review to distinguish branding from a functional cue.

For compact cross-origin images, **Scan contrast** can briefly scroll the page and compare screenshots with the images shown and hidden. A measured pair appears as **Screenshot image interior**. When only one visible boundary can be verified, **Screenshot local image edge** gives its ratio and keeps the image in Review needed. For overlapping images, the scanner can keep neighbors visible, hide and restore the target, and report **Screenshot exposed image edge** when two neighboring scanlines confirm the measurement. Review needed can include a ratio when other shades or the image’s function require judgment.

Use **Measure contrast manually** to sample a foreground and background or enter hex colors. In that section, **Copy results** copies your saved measurements: all of them, failures, or items needing review. It appears once there is a measurement to copy. Saved measurements remain available for that tab and URL after you clear the page audit, until Chrome quits.

The Night sky controls are grouped under **Windows contrast themes**. **Remove saved baseline** deletes the baseline for the current URL, independently of **Clear results…**. On Windows, save a normal baseline, switch to Night sky, return to the same page state and choose **Compare Night sky**. The comparison opens in the **Accessibility results** panel as its own page state, such as “Default state (Night sky)”, so it never replaces the results measured in normal colours. It lists text and icon contrast for the controls in forced colours and a **Windows theme comparison** finding per control: a pass when the control matches the baseline, or a review when a visual cue such as a border may be lost, the control's state changed, or it is new or missing. **Run same checks again** repeats the comparison. When you next open the popup with the Windows contrast theme off, it returns to the normal page state and says so; the Night sky results stay available under their own state.

## Use with an AI agent

The popup links to the source repository. Use an existing checkout of `main` or clone it into a directory you can keep.

```sh
git clone --branch main https://github.com/tojileon/page-accessibility-checker.git
cd page-accessibility-checker
```

From the checker’s repository root, use Node.js 20 or later to install the dependencies, Chrome for Testing and the agent runner.

```sh
npm ci
npx playwright-core install chromium
npm run setup:agent
```

Setup links the skill into `~/.agents/skills` and the Codex skills directory and installs the `page-a11y` launcher in `~/.local/bin`. Keep the checkout in place. A new agent session can discover the installed skill. The CLI works immediately in the current session. If the launcher is outside PATH, use `node "/absolute/path/to/checker/skills/page-accessibility-checker/page-a11y.cjs"` in its place.

Run the scan from the project being checked. Replace the example URL with the user's URL. If the prompt still contains `[page URL]`, ask which page to check.

```sh
page-a11y scan "http://localhost:3000" --format json --report accessibility-report.json
page-a11y explain accessibility-report.json --report developer-report.md
```

The runner opens the extension in a fresh Chrome for Testing profile. Keep the unfiltered JSON for retesting. Share the Markdown report with grouped tasks, user impact and verification steps. The default CLI text export matches **Copy report → Detailed audit**. To try the runner on its bundled practice page, run `page-a11y practice --report practice-report.txt`.

The `checks` command lists the IDs accepted by `--checks`. On Windows, use **Compare Night sky** in the toolbar for the separate theme comparison.

To use a scan in CI or an AI coding loop, add `--format json` for the same results as data (schema `page-accessibility-checker/results@1`, with deterministic finding and location IDs, `fixConfidence`, structured `contrast` metrics and suggestions, privacy-redacted element opening-tag `html` snippets, `shadowPath` / `framePath` locators, `rect`, verification steps, WCAG references, checks run and WCAG coverage) and `--fail-on fail` or `--fail-on review`. The runner writes the report, then exits with code 2 when it contains confirmed failures, or with `review` also findings that need review. Exit code 1 means the scan did not complete.

```sh
page-a11y scan http://localhost:3000 --format json --fail-on fail --report home-audit.json
page-a11y summary home-audit.json --status fail
page-a11y explain home-audit.json --report handoff.md
page-a11y diff before.json after.json --fail-on regression
```

### CLI commands for agents and developers

| Command | Purpose |
| --- | --- |
| `page-a11y checks` | List all 23 automatic check IDs, labels and WCAG criteria. |
| `page-a11y scan URL` | Audit a page (`--state`, `--checks`, `--viewport WIDTHxHEIGHT`, `--standard aa\|aaa`, `--no-reuse`, `--wait-for SELECTOR`, repeatable `--header "Name: Value"`, `--prepare FILE.cjs`, `--storage-state`, `--profile-dir`, `--format text\|json\|summary`, `--status fail,review,untested`, `--fail-on fail\|review`, `--report FILE`). |
| `page-a11y practice` | Audit the bundled local Account settings practice page with the same options as `scan`. |
| `page-a11y batch CONFIG.json` | Scan multiple URLs, viewports, standards or prepared states in one Chrome session (`page-accessibility-checker/batch@1`). |
| `page-a11y login URL` | Open a visible browser for interactive SSO/2FA/passkey sign-in and save `--save-auth FILE.json` (`0600`) and/or a dedicated `--profile-dir DIR` (`0700`). |
| `page-a11y summary FILE.json` | Filter and summarize a saved `results@1` JSON report without launching Chrome (`--status`, `--checks`, `--format`, `--fail-on`). |
| `page-a11y explain FILE.json` | Generate a plain-language developer guide (`markdown` or `explain@1` JSON) with grouped tasks, user impact, suggested fixes, review notes and retest commands. |
| `page-a11y diff BEFORE.json AFTER.json` | Compare shared checks in two `results@1` reports (`diff@1`). Counting a fix requires matching pass evidence in the same page state. Missing matches, including older reports without that evidence, stay unverified (`--fail-on regression\|fail\|review`). |
| `page-a11y interact URL --workflow FILE.cjs` | Drive the page and real toolbar popup directly with a trusted local Playwright workflow module. |
| `page-a11y mcp [--allow-prepare]` | Run the local stdio MCP server for AI clients. |

Custom `--header` values and saved `storageState` `localStorage` entries are scoped strictly to each target's origin so credentials are never sent to third-party subresources or unrelated batch targets. Keep saved auth files and profile directories private and out of Git. The [skill guide](skills/page-accessibility-checker/SKILL.md) includes a preparation example, selected checks, a runnable colour measurement and the manual workflows.

### MCP server (optional)

To expose `list_checks`, `scan_page`, `batch_scan`, `diff_reports`, `summarize_report` and `explain_report` directly as MCP tools without shelling out, register `page-a11y mcp` in your MCP client config (the client starts and stops the stdio server automatically). See [MCP-SETUP.md](skills/page-accessibility-checker/MCP-SETUP.md) for per-client paths (Antigravity, Cursor, Claude Code, Codex, Claude Desktop) so an AI agent can configure and verify it for you:

```json
{
  "mcpServers": {
    "page-accessibility-checker": {
      "command": "page-a11y",
      "args": ["mcp"]
    }
  }
}
```

In MCP mode, `prepare` hooks are disabled by default (opt in with `--allow-prepare` only when you trust every scanned page), file reads/writes and `profileDir` are confined to the current workspace or OS temp directory (blocking personal browser profiles), and link-local / cloud metadata URLs are blocked.

## Test

After `npm ci`, run `npm run lint` to check the extension JavaScript, Node scripts, tests and the `page-a11y` runner. It checks for unused variables, undeclared names, reassignment of constants, duplicate object keys and unreachable code. Vendored code is excluded. Lint runs on demand and requires no browser.

Run `npm run format:check` to check formatting or `npm run format` to apply it. Biome uses two-space indentation and single quotes for JavaScript, including the agent runner and its example.

The extension loads directly from source. Development tests use Node.js 20 or later and Chrome for Testing.

```sh
npm ci
npx playwright-core install chromium
npm test
```

The runner uses Playwright's full browser executable. Set `CHROME_BIN` to use an existing Chrome for Testing installation. The suite includes a toolbar scan, local test pages, report copying, and checks with reuse enabled and disabled.

The toolbar, service worker and standalone fixtures load the scanner in the order listed in `extension/scan/files.json`. The screenshot sampler (`rendered`) and the accessibility results panel (`auditPanel`) load in the order listed in `extension/script-groups.json`. The popup loads `results-shell.js` for the panel. Scanner tests use the original contrast overlay from `tests/fixtures/contrast-overlay` through `scripts/script-group.cjs`. When you split or add one of these files, update only the list. To get the ordered report lines in a Playwright fixture:

```js
const readScanner = require('./scripts/read-scanner.cjs'); // From the repository root
const lines = await page.evaluate(readScanner());
```

### W3C Before and After Demonstration

Run `npm run benchmark:bad` to check the [W3C Before and After Demonstration](https://www.w3.org/WAI/demos/bad/) in temporary Chrome profiles. The command needs network access and runs independently of `npm test`. It covers Home, News, Tickets, Survey and Template in both versions at 1280 × 800 and 756 × 413 CSS pixels. To test a release, pass the extracted extension directory and a fresh output directory, for example `npm run benchmark:bad -- .cache/extracted .cache/demo-run`.

The summary records `scanMs` from opening the toolbar through retrieving the results. Page navigation, clipboard checks and the separate Tab sequence are outside this interval. Compare runs with the same Chrome version, viewport sizes and test machine.

The test uses all 23 automatic checks, compares clipboard exports with the scan and checks for missing evidence, unexpected failures on corrected pages and focus loss in the first 26 Tab presses after reloading. Inspect `summary.json` and the per-page JSON, developer reports, detailed reports and metadata under `.cache/w3c-bad/` by default. W3C can change the live fixtures. Investigate changed content before updating expected results. These WCAG 2.0 examples illustrate selected barriers and cannot establish WCAG 2.2 conformance.

### W3C ACT Rules benchmark

`npm run benchmark:act` scores the checker against the [W3C ACT Rules](https://www.w3.org/WAI/standards-guidelines/act/rules/) test cases for the 39 rules it covers: the automatic checks run inside each test page, text contrast runs through the real toolbar, and the text spacing tool runs as a tester would apply it. Each case is recorded as **caught**, **review** or **missed** when ACT expects a failure, and **pass**, **noise** or **false-fail** otherwise. The run compares the outcomes with [tests/act-baseline.json](tests/act-baseline.json) and exits with code 1 if any case is worse. After an intended change, run `npm run benchmark:act -- --update` to record the new outcomes.

The test cases come from the [w3c/wcag-act-rules](https://github.com/w3c/wcag-act-rules) repository at a commit pinned in [scripts/act-benchmark.cjs](scripts/act-benchmark.cjs). The first run makes a sparse checkout of just the test cases and their assets (about 110 MB) in `.cache/act-rules`; every run then serves the pages from that checkout, with no other network access, so results are repeatable. Add `--rules afw4f7,2ee8b8` for a subset, or `--verbose` to follow the contrast scans. The semantic benchmark reads the scan before displaying the HTML panel, so standalone SVG and XML examples can run. It cancels navigation on refresh examples without changing their markup. A newly skipped case counts as a regression. To benchmark newer test cases, change the pinned commit and record a new baseline. The benchmark needs the network on first use, so it is not part of `npm test`.

An X used as a named Close button is measured as a graphical cue at 3:1. A literal X on a keyboard key keeps its text threshold. Experimental and best-practice rules such as visible label matching and empty headings prompt human review.

The timing check uses the first valid refresh directive. [WCAG Timing Adjustable](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html) allows an exception for delays longer than 20 hours. The [stricter W3C rule](https://www.w3.org/WAI/standards-guidelines/act/rules/bisz58/) prompts a separate AAA-only review in that case. The A/AA coverage count stays unchanged.

Each ARIA case scores only findings for the requirement under test. When W3C reuses a fixture for several rules, each rule gets its own result. The guided text-spacing tool flags possible clipping, overlap and incomplete samples for human review. These warnings count as **review** on expected failures and **noise** on passing or inapplicable examples.

### Release verification

The **2.11.0 build** passed all 48 regression test files on macOS. The extracted ZIP passed 22 interaction checks in Chrome for Testing, including keyboard docking and reset. Axe reported zero violations across 22 sampled extension UI states. It left colour contrast for review in ten states and could not confirm the Copy report menu reference in seven. With doubled text and increased spacing at 320 × 568 CSS pixels, all three report exports kept the focused button and confirmation visible with 168 pixels for findings. At 400% browser zoom in a 1280 × 720 window the three keyboard copy actions also kept their confirmations visible. These samples cover the tested workflows only.

Chrome fixture tests covered a native modal, a custom dialog, an alert dialog in an open shadow root and temporary controls. They checked isolation from background findings, keyboard access to the panel and numbered markers, private field values, reports and retest safeguards. Keyboard behaviour of the application itself still needs a tester.

The [candidate verification report](reports/2.11.0/README.md) links the package checksum, browser checks and W3C results. The live demonstration used the extracted ZIP. The ACT run used the matching source files.

On the five inaccessible W3C pages at 1280 × 800, the candidate reported 39 failure groups across 239 locations. These include 32 controls that remove focus. All 30 focus losses observed in the first 26 Tab presses per page had matching evidence. The five corrected pages returned zero failures and 46 review groups covering 143 locations. At 756 × 413 the corrected pages also returned zero failures and 46 review groups, covering 176 locations. Repeated template issues can appear on several pages.

Across 20 page and viewport combinations in Chrome for Testing 153.0.8010.12 on macOS, the median scan took 3.66 seconds from opening the toolbar to receiving results. All 60 clipboard exports passed the benchmark checks. The inaccessible pages referenced a marker image that did not load. The corrected pages had no missing images.

The pinned ACT benchmark ran all 644 examples. Of 207 expected failures, 157 were confirmed and 50 prompted review. Of 437 passing or inapplicable examples, 413 passed and 24 prompted review. There were no misses, false failures or skips. These counts describe the selected cases and do not measure overall WCAG coverage.

Previous evidence · [2.10.0 verification results (JSON)](https://github.com/tojileon/page-accessibility-checker/releases/download/v2.10.0/Page-Accessibility-Checker-2.10.0-verification.json) · [Earlier 2.8.1 audit](reports/README.md)

## Package

Run `python3 scripts/package.py` (or `py -3 scripts/package.py` on Windows). The script checks that the extension manifest, npm package and lockfile versions agree. It writes a ZIP with `manifest.json` at its root and a matching `.zip.sha256` file in `dist/`. Extract into a fresh folder and choose it in Chrome’s **Load unpacked** dialog.

To verify the 2.11.0 build on macOS, run these commands from the checkout. The audit uses an isolated Chrome for Testing profile and writes local evidence in the temporary folder.

```sh
(cd dist && shasum -a 256 -c Page-Accessibility-Checker-2.11.0.zip.sha256)
work="$(mktemp -d)"
unzip -q dist/Page-Accessibility-Checker-2.11.0.zip -d "$work/extension"
node scripts/audit-release.cjs "$work/extension" "$work/audit.json"
```

## Contributing

This project does not accept pull requests. To report a problem or suggest a change, open an issue. You are welcome to fork the code under the licence below.

## Privacy

The extension processes captures and reports on your device and uses no analytics or backend service. To measure icon colours, it may request a referenced SVG from the page’s own origin, with that site’s cookies. Results, page URLs and settings stay in Chrome’s extension storage on your device. See the [privacy policy](PRIVACY.md).

## Licence

Released under the [MIT Licence](LICENSE). The bundled axe-core library is distributed under the [Mozilla Public License 2.0](extension/vendor/AXE-LICENSE.txt).
