# Privacy policy

Page Accessibility Checker is a Chrome extension that checks the accessibility of the page you choose to inspect. This policy describes versions 2.9.0 through 2.11.0.

## Summary

The extension processes page content, URLs and screenshots in your browser. It has no backend, analytics or tracking, and does not upload reports or captures. An icon check may request an SVG image from the site you are inspecting. The extension never sells or shares scan data.

Page Accessibility Checker uses information from Chrome APIs only to provide its accessibility checks and complies with the Chrome Web Store User Data Policy, including its Limited Use requirements.

## What the extension reads

The extension runs only when you select its toolbar button or open its settings. Chrome's `activeTab` permission limits it to the tab you were using at that moment.

- **Page content.** When you run a check, the extension reads the structure, text, styles and accessibility properties of the current page to evaluate WCAG criteria. The bundled axe-core library runs inside the page.
- **Screenshots of the visible tab.** Some contrast checks capture the visible part of the page with `chrome.tabs.captureVisibleTab` to measure colours. Captures are processed in memory and discarded. They are never saved or sent anywhere.
- **Cached backgrounds.** To check text over a repeating background, the checker can read a small PNG or GIF already loaded from the same site. It uses a cache-only lookup, skips service-worker-controlled pages and discards the pixels after the scan.
- **SVG images on the page.** To measure icon colours, the extension can read an SVG that the page already references. If the image is missing from the browser cache, Chrome can request it from the page's own origin and include that site's cookies. The request is for the image itself.

## What the extension stores

Chrome clears the extension's session storage when you quit the browser. The extension uses it for two kinds of records.

- **Page audits.** The extension keeps findings, per-location tester verdicts and notes, retest comparisons, manual checklist records, drafts and named states with the page URL, title and save time for up to 20 recently saved pages. Confirming **Clear results…** clears the audit for that URL across all its named states.
- **Saved colour measurements.** **Measure contrast manually** saves your labelled measurements for the current tab and URL. They stay available when you return to that URL in the same tab during the session, including after you clear the page audit. The 20-page limit applies only to audits.

Chrome's **local storage** keeps your contrast standard, measurement reuse setting, results panel position and size, and any normal-colour baseline you save for a Windows contrast theme comparison. A baseline contains measurements and element descriptions for its page URL. These records persist across browser sessions. The panel layout is shared across sites and contains no page content. Double-click the results title bar or press 0 with the title focused to clear the saved layout in a desktop-sized window. Choose **Remove saved baseline** under **Windows contrast themes** to delete the baseline for the current URL. Removing a baseline preserves your settings and audit results.

Removing the extension from Chrome deletes all of its stored data.

## Clipboard

The extension copies a report, issue, saved measurement or AI agent prompt only when you choose a copy action. It never reads your clipboard. If automatic copying is blocked in Results, a temporary dialog selects the text for manual copying. Closing the dialog removes it from the page.

**Copy as Jira ticket** prepares text locally. It does not contact Jira or create a ticket. Reports can contain the page URL, authored text, selectors, opening tags and any notes you choose to record. Leave personal details out of notes and review copied content before sharing it.

## Permissions

| Permission  | Why it is needed |
| ----------- | ---------------- |
| `activeTab` | Access the current tab only after you open the extension on it. |
| `scripting` | Run the accessibility checks inside that tab. |
| `storage`   | Keep results for the browser session and save your settings. |

The extension requests no host permissions and cannot read other tabs or browsing history.

## Command-line runner and local MCP server

The optional `page-a11y` runner and local stdio MCP server (`page-a11y mcp`) in the source repository open the page you specify in a separate local browser. They print reports to standard output or save them to the file you name with `--report` / `reportPath`. If you use `page-a11y login`, cookies, `localStorage` or a dedicated browser profile are stored only at the local path you choose with owner-only permissions where supported. The browser can make the page and image requests described above. Any preparation or workflow script you supply runs locally with your user permissions.

## Changes and contact

Changes to this policy will be published in this file with the release that introduces them. Questions can be raised as an issue in the project's GitHub repository.
