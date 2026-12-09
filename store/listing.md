# Chrome Web Store listing — Page Accessibility Checker 2.10.0

Draft copy for the Chrome Web Store developer dashboard, field by field. Upload `dist/Page-Accessibility-Checker-2.10.0.zip`.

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
Page Accessibility Checker runs WCAG 2.2 A and AA checks on the page you are looking at, measures colour contrast from what is actually painted on screen, guides you through the tests automation cannot do, and copies a report a developer can act on.

AUTOMATIC CHECKS
Select "Check this page" to run all 23 automatic checks, or choose a subset:
• Text contrast and icon and control contrast, measured from rendered pixels when styles alone cannot settle it
• Names for buttons, links, form fields, images, frames, regions and chart series
• Page title, page language and language of parts, bypass blocks
• Focus indicators and Focus Not Obscured (2.4.7, 2.4.11), keyboard access to scrolling content, target size and spacing
• Headings, lists, trees, tables and table sorting, widget roles and states
• Zoom not blocked, page refresh and moving text, input purpose, links distinguishable without colour, and visible labels in accessible names

Every finding is marked Fail, Review needed, Pass, Exempt or Not tested. Numbered boxes on the page match the rows in the results list. Select a box to read the evidence beside the element, or filter the list and the boxes by status, check type or search text. Toggle "Show tab order" to view sequential keyboard focus badges (2.4.3), or open "Page outline (headings and landmarks)" to spot skipped heading levels and jump to sections.

CONTRAST TOOLS
• Scan contrast at WCAG 2.2 AA or AAA, with colour swatches, one-click hex copy and a temporary "Preview on page" toggle for suggested text and background fixes
• Measure any two colours by sampling a capture of the page or entering hex values
• Measure text and icons over images and gradients from screenshots of the page
• Compare a page in Windows Night sky contrast theme with a saved baseline in normal colours

MANUAL TESTING
A 51-item checklist, grouped under Perceivable, Operable, Understandable and Robust, records your verdict, steps and observations for one success criterion at a time. Together with the automatic checks it covers every WCAG 2.2 A and AA success criterion. Guided tools help test WCAG text spacing (1.4.12) and horizontal overflow for Reflow (1.4.10).

DEVELOPER REPORTS & AI AGENTS
"Copy report" (plain text) and "Copy JSON" (structured results@1 schema) give each finding with its location, evidence, steps to reproduce and a WCAG 2.2 A/AA coverage summary. Tick "Copy filtered only" whenever a filter is active to copy only the visible findings. Name page states such as "Billing dialog open" to test several states of the same page.

Related ARIA findings appear under the affected component. Each explanation describes the problem, who it may affect, how to fix it and how to verify the change.

PRIVATE BY DESIGN
• Runs only on the tab where you open it. No access to other tabs or your browsing history.
• Processes screenshots and reports on your device. No backend, analytics or account.
• An icon check may request an SVG that the page references from the same site. Chrome can include that site's cookies.
• Results stay in Chrome's session storage and are cleared when Chrome quits.
• Works offline. The bundled axe-core 4.12.1 engine is distributed under the Mozilla Public License 2.0.

KNOW THE LIMITS
Automated checks find some accessibility barriers, not all of them. Results describe the elements and page state you checked, and the report is not a conformance statement. Use it alongside manual testing with a keyboard and a screen reader.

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
| Marquee promo tile | 1400 × 560, 24-bit PNG | Done: `store/promo-marquee.png`. Optional, but used if the store features the extension. Regenerate both tiles with `node scripts/store-promo.cjs` after the screenshots. |

The five screenshots in `store/screenshots/` show version 2.8.1 on the W3C "Before and After" demonstration page (`https://www.w3.org/WAI/demos/bad/before/home.html`). The caption is part of each image. To capture the current interface, run `node scripts/store-screenshots.cjs` (needs the network and Chrome for Testing).

1. `1-results.png`: results panel beside numbered page boxes, with the Fail + Review needed filter selected. "Match numbered boxes to findings in the results list."
2. `2-evidence.png`: a result card open beside a link with no accessible name. "Read the evidence beside the element."
3. `3-manual.png`: the manual Text alternatives check with a Fail verdict selected. "Record the tests automation cannot do."
4. `4-contrast.png`: the page's Free Penguins colour pair sampled from a capture, 3.884:1, Fail at AA, the same ratio the automatic check reports. "Measure contrast from the rendered page."
5. `5-report.png`: the start of the copied plain-text report with locations, steps to reproduce and fixes. "Copy a report developers can act on."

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
Session storage keeps page audits for up to 20 URLs and stores saved colour measurements separately by tab and URL. Chrome clears both when it quits. Local storage keeps the user's contrast settings and any baseline saved for a Windows contrast theme comparison.
```

**Remote code:** No, I am not using remote code. All JavaScript, including axe-core, is included in the package.

**Data usage**

An icon check may request a referenced SVG from the inspected page’s own origin with that site’s credentials. Google requires disclosure even when data is only processed or stored on the user's device ([User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)), so disclose what the extension handles rather than ticking nothing. Google's documentation doesn't list the form's exact category labels, so match these to the live form.

| Dashboard category | Tick | What the extension handles |
| ------------------ | ---- | -------------------------- |
| **Website content** | Yes | Text, structure, styles and accessibility properties of the page being checked; temporary screenshots of the visible tab for contrast measurement; SVG files the page itself references. |
| **Web history** | Yes | The URL, title and save time of each checked page, stored with its results in session storage (cleared when Chrome quits, at most 20 pages) and with an optional Windows contrast theme baseline in local storage (kept until the baseline or extension is removed). |
| User activity | No | The extension does not monitor clicks, keystrokes, scrolling or navigation. The focus check moves focus itself and restores it. |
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

- **Visibility:** consider **Unlisted** for the first release, then switch to Public once you have checked the live listing.
- **Test instructions for reviewers:**

```text
No account or setup is needed. Open any web page, for example https://www.w3.org/WAI/demos/bad/before/home.html, select the extension's toolbar icon and choose "Check this page". Results appear in a panel. Numbered boxes identify affected elements on the page. Page-level findings appear in the list. "Contrast tools > Scan contrast" runs the contrast checks alone. The extension cannot run on chrome:// pages or the Chrome Web Store, which Chrome blocks for all extensions.
```

## Before submitting

- [ ] Open the policy URL while signed out and verify that it shows the extension’s privacy policy.
- [ ] Verify the homepage, support and popup source links while signed out. The listing’s open-source description and agent setup instructions direct users to the GitHub repository.
- [x] Create the screenshots.
- [x] Create the small and marquee promo tiles.
- [ ] Upload `dist/Page-Accessibility-Checker-2.10.0.zip` (SHA-256 `6c37b8b7cddbf89ff30755de2da7475c129824b2f1f858ee0060bb6a62debf77`).
- [ ] Optional: the extension's interface mixes "colour" and "color". Pick one spelling before release.
