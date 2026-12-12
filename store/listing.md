# Chrome Web Store listing — Page Accessibility Checker 2.11.0

Draft copy for the Chrome Web Store developer dashboard, field by field. Upload `dist/Page-Accessibility-Checker-2.11.0.zip`.

## Store listing tab

**Name** (from the manifest)

```text
Page Accessibility Checker
```

**Summary** (from the manifest description, 132 characters maximum). Update `extension/manifest.json` if you change it, because the store reads it from the package.

```text
Check WCAG accessibility on the current page, inspect contrast, record manual tests and copy findings for developers.
```

**Description** (plain text: the store doesn't render Markdown)

```text
Check a page against WCAG 2.2 A and AA, measure rendered colours and give developers a prioritised list of fixes.

AUTOMATIC CHECKS
Select "Check this page" to run all 23 automatic checks, or choose a subset:
• Text contrast and icon and control contrast, measured from rendered pixels when styles alone cannot settle it
• Names for buttons, links, form fields, images, frames, regions and chart series
• Page title, page language and language of parts, bypass blocks
• Focus indicators and Focus Not Obscured (2.4.7, 2.4.11), keyboard access to scrolling content, target size and spacing
• Headings, lists, trees, tables and table sorting, widget roles and states
• Zoom not blocked, page refresh and moving text, input purpose, links distinguishable without colour, and visible labels in accessible names

Start with "Fix first" and "Fix next", then review uncertain results. Select a numbered box to inspect an element. Filter by status, check or search text. Select Pass to reveal passing boxes. Explore tab order, headings and landmarks from the results panel. Drag the title bar to move or dock the panel. Drag an edge to resize. Double-click the title bar to reset. Keyboard shortcuts are available when the title has focus.

DIALOGS AND MENUS
Choose "Check open dialog" to inspect a dialog separately. Check the title and modal semantics, then follow the keyboard review steps. Start a countdown to capture menus, listboxes, popovers and tooltips.

CONTRAST TOOLS
• Scan contrast at WCAG 2.2 AA or AAA, with colour swatches, one-click hex copy and a temporary "Preview on page" toggle for suggested text and background fixes
• Measure any two colours by sampling a capture of the page or entering hex values
• Measure text and icons over images and gradients from screenshots of the page
• Compare a page in Windows Night sky contrast theme with a saved baseline in normal colours

MANUAL TESTING
Use the 51-item checklist to record steps, observations and verdicts. Guided tools help test text spacing and reflow. For a finding that needs review, select a location and record your decision alongside the automatic result.

DEVELOPER REPORTS
Open "Copy report" and choose a format.
• "Developer report" groups repeated issues and prioritises fixes. See who is affected, where to look, example changes and how to verify the result.
• "Detailed audit" includes full evidence and every location. "JSON" exports structured results for developer tools and AI agents.
• "Copy issue" and "Copy as Jira ticket" prepare a single issue for pasting. No Jira connection is needed.
• Use "Copy filtered only" to share a subset. Coverage still shows what the scan could and could not check.

RETESTING
Name the page state, for example "Billing dialog open". After a change, restore that state and select "Retest" on the issue. The checker needs a matching pass to verify a fix. If a control disappears, the report flags it for verification.

PRIVATE BY DESIGN
• Runs only on the tab where you open it. No access to other tabs or your browsing history.
• Processes screenshots and reports on your device. No backend, analytics or account.
• An icon check may request an SVG that the page references from the same site. Chrome can include that site's cookies.
• Results stay in Chrome's session storage and are cleared when Chrome quits.
• Works offline. The bundled axe-core 4.12.1 engine is distributed under the Mozilla Public License 2.0.

KNOW THE LIMITS
Results cover the page state you checked. Automated tests alone cannot establish WCAG conformance. Include manual testing with a keyboard and a screen reader.

OPEN SOURCE
MIT licence. The source code, a command-line runner and local MCP server for CI and AI coding agents, and results against the W3C ACT Rules test cases are at https://github.com/tojileon/page-accessibility-checker
```

**Category:** Developer Tools. (The store's Accessibility category is meant for extensions that make Chrome easier to use, not for testing tools.)

**Language:** English. The copy uses British spelling to match the README.

**Graphic assets**

| Asset | Size | Status |
| ----- | ---- | ------ |
| Store icon | 128 × 128 PNG | `extension/icons/checker-128.png` exists. The store recommends 96 × 96 artwork with 16 px of transparent padding, so check it doesn't look oversized next to other icons. |
| Screenshots | 1280 × 800, 24-bit PNG, 1 to 5 | Done: `store/screenshots/`. Upload in numbered order. |
| Small promo tile | 440 × 280, 24-bit PNG | Done: `store/promo-small.png`. |
| Marquee promo tile | 1400 × 560, 24-bit PNG | Done: `store/promo-marquee.png`. Optional if the store features the extension. |

The five images show version 2.11.0 running in Chrome on a fictional ticket-booking page. The scripts serve [Sunset Sessions](../scripts/store-demo.html) locally at `https://tickets.example/events`. The page has deliberate accessibility issues. Each image combines enlarged captures with a short headline.

1. [Spot WCAG issues on the page](screenshots/1-results.png) pairs two numbered markers with the **Fail** results from 23 automatic checks. The date has low contrast and the heart button lacks an accessible name.
2. [Scan just the open dialog](screenshots/2-dialog.png) shows 20 automatic checks on **Book tickets**. The seating selector lacks a name. The panel is docked on the left. The background page is excluded.
3. [Test keyboard navigation](screenshots/3-manual.png) shows the **Focus order** manual check after testing the keyboard path. The script renders the live popup markup and styles at twice the pixel density for clarity.
4. [Preview a contrast fix](screenshots/4-contrast.png) shows the measured ratio of 3.116:1 and a suggested text colour that reaches 4.53:1 on white.
5. [Share a fix with your team](screenshots/5-report.png) pairs the **Copy report** menu with a typeset excerpt from the plain-text developer report for the heart button.

With the project dependencies and Chrome for Testing installed, run either command independently from the repository root. The screenshot script uses the clipboard to verify the copied report.

```sh
node scripts/store-screenshots.cjs
node scripts/store-promo.cjs
```

**Additional fields**

- **Official URL / homepage:** `https://github.com/tojileon/page-accessibility-checker`
- **Support URL:** `https://github.com/tojileon/page-accessibility-checker/issues` (or a contact page, if you turn Issues off)
- **Mature content:** No

## Privacy practices tab

**Single purpose**

```text
Check the accessibility of the current web page against WCAG 2.2 A and AA, and show the findings to the user as on-page results and a copyable report.
```

**Permission justifications**

`activeTab`

```text
Gives the extension access to the current tab only after the user opens it there. It is needed to run the accessibility checks on that page and to capture the visible tab, which the contrast checks use to measure painted colours. Captures are processed in memory and never stored or sent.
```

`scripting`

```text
Injects the extension's bundled checking scripts, including axe-core, into the active tab to inspect the page's structure, styles and accessibility properties, and to draw the numbered result boxes and results panel on the page.
```

`storage`

```text
Session storage keeps page audits, review notes and retest comparisons for up to 20 URLs and stores saved colour measurements separately by tab and URL. Chrome clears both when it quits. Local storage keeps the user's contrast settings, results panel position and size, and any baseline saved for a Windows contrast theme comparison.
```

**Remote code:** No, I am not using remote code. All JavaScript, including axe-core, is included in the package.

**Data usage**

An icon check may request a referenced SVG from the inspected page’s own origin with that site’s credentials. Google requires disclosure even when data is only processed or stored on the user's device ([User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)), so disclose what the extension handles rather than ticking nothing. Google's documentation doesn't list the form's exact category labels, so match these to the live form.

| Dashboard category | Tick | What the extension handles |
| ------------------ | ---- | -------------------------- |
| **Website content** | Yes | Text, structure, styles and accessibility properties of the page being checked; temporary screenshots of the visible tab for contrast measurement; SVG files the page itself references. |
| **Web history** | Yes | The URL, title and save time of each checked page, stored with its results in session storage (cleared when Chrome quits, at most 20 pages) and with an optional Windows contrast theme baseline in local storage (kept until the baseline or extension is removed). |
| User activity | No | The extension responds to keyboard, pointer and scroll events to operate its controls and keep markers aligned. It stores the panel layout locally. It does not record an activity history. |
| Personally identifiable information, personal communications, health, financial, authentication, location | No | Not sought or recorded as such. Any that appear in page text are handled only as website content, above. |

Where the form or Google's reviewers ask for detail, use this wording:

```text
Page content, temporary screenshots and page URLs are processed locally in the browser to run the accessibility checks the user starts. Scan data isn't uploaded: the extension has no server, analytics or tracking. Results and URLs are kept in Chrome's session storage, which is cleared when Chrome quits; an optional contrast theme baseline and the user's settings are kept in Chrome's local storage. The user can remove a saved baseline for the current URL. An icon check may request a referenced SVG from the inspected page’s own origin with that site’s cookies. Data is never sold, shared or used for any other purpose.
```

Tick all three certifications:

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

Use the public [privacy policy](https://github.com/tojileon/page-accessibility-checker/blob/main/PRIVACY.md) as the privacy policy URL in the dashboard.

## Distribution and review

- **Visibility:** keep the existing listing visibility when updating the extension.
- **Test instructions for reviewers:**

```text
No account or setup is needed. Open https://www.w3.org/WAI/demos/bad/before/home.html, open the toolbar popup and choose "Check this page". Select a numbered marker, expand a finding and inspect its suggested fix. Drag the title bar to reposition the panel. Double-click the title bar to reset it. Select "Fail", check "Copy filtered only" and choose "Copy report" then "Developer report". Paste the result into a text editor. For a dialog scan, open a dialog on a web page before opening the toolbar and choose "Check open dialog". Chrome restricts access to chrome:// pages and the Chrome Web Store.
```

## Before submitting

- [x] Open the public policy while signed out. The current GitHub page showed the extension’s policy on 12 December 2026.
- [ ] After the release commit is on GitHub, confirm that the public policy includes the saved panel position and size and how to clear them.
- [x] Verify the homepage, support and popup source links while signed out. The listing’s open-source description and agent setup instructions direct users to the GitHub repository.
- [x] Create the screenshots.
- [x] Create the small and marquee promo tiles.
- [ ] Upload `dist/Page-Accessibility-Checker-2.11.0.zip` (SHA-256 `59752a617a47cbbce663d436792f0af37d08255d1da993f65b4760d932982852`).
- [ ] Replace the listing text and media, then check the previews and existing visibility before submitting for review.
