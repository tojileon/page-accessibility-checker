# Project learnings

- Test automatic scans on a page with no controls. Measure nested text runs using their own type size and paint, and keep complex graphics in review when the identifying colors are ambiguous.
- Keep manual contrast measurements independent of a specific application. Test ordinary text, large text and meaningful graphics on non-table pages, and record the WCAG level for each saved pair.
- In Page Contrast Checker, show one box per repeated icon with matching paint, background and control state when reuse is on. Link every occurrence from that box. Keep all control findings in Copy results and make individual boxes available. Test scrolling to a different occurrence, a changed backdrop or disclosure state, and matching per-control findings with reuse off.
- Diagnose contrast reviews from the individual checks in Copy results. Exercise tree disclosures both inside and beside the focusable label, with nested actions and scrolled-out rows. A passing label cannot resolve an independent disclosure or image check.
- Verify text contrast over sibling paint layers and use the font size and weight of CSS-generated words. Include narrow, pointer-inert overlaps and compare identical controls with reuse on and off.
- In contrast reports, record the level used for the scan. Keep icon thresholds independent of enhanced text thresholds, and let a selected finding open at the marked control without sending focus to the summary panel.
- Determine disabled state per occurrence before reusing contrast results. Treat styling-only disabled markers as a request to verify activation. For two-color badges, verify both the inner symbol and the outer shape against their adjacent backgrounds.

- Verify a contrast finding in both the copied report and the page overlay. An icon can be visible outside a zero-size control wrapper. Check that its marker follows the painted icon and respects scroll clipping and box filters.

- Use coral orange for the results panel accents. Keep Close visible while a long results list scrolls. Use one status filter for the list and page boxes, including Fail + Review needed. Preserve the selected filter and individual checkboxes when hiding or showing boxes. Keep the clipboard selection independent.

- Retest page coverage against independently measured visual parts. Include unlinked metadata beside links, table and definition-list text, and CSS background icons. Compare each part with its own evidence line when a control contains several checks.

For full-page retests, compare each item and its individual checks with reuse on and off. A confirmed text failure can coexist with an unresolved image in the same item. Check the geometry of shifted generated glyphs before attributing many offscreen reviews to complex page backgrounds.

Keep only the latest release's audit evidence in the tree, under its version, and keep evidence from third-party or private applications out of the repository. Publish portable release commands and aggregate validation outcomes. Keep workstation paths, remote share names, screenshots of private applications and their page-specific findings in local evidence. For later comparisons, match the page state and visual part before attributing a changed verdict to the scanner.

For icon-coverage regressions, verify the painted occurrence as well as the owning control. Include sibling icons hidden from the accessibility tree, controls with screen-reader labels, and CSS sprites in both covered and unobstructed states.

When changing contrast applicability, keep the measurement and owner visible. Verify delimiter context, exercise punctuation-only actions and compare a possible brand image with the same image used as a functional control. Match changing news lists by destination URL.

Match archived review items by both owner path and name. Verify newly measured colors in scrolled Chrome crops, and distinguish a known ratio from a decision about which mark communicates a state.

For cross-origin artwork, report a measured internal color pair separately from a whole-image verdict. Match recurring avatars by discussion and label when comparing live results with an earlier audit.

When a nested image has zero painted width or height, test the other visible parts of its owner. Keep local edge ratios on partially visible images separate from whole-image verdicts.

For an overlapping stack, compare the same crop with the target shown, hidden and restored. Keep nearby images painted, and verify that a transparent foreground cannot receive credit for a mark behind it.

Treat the extension’s own WCAG 2.2 A/AA evaluation as a release gate. Verify the actual toolbar, page overlays, retained contrast tools, manual resume and report flow in Chrome. Test the copied report as an independent developer handoff, including every affected location and the evidence needed to retest it.

For overlay accessibility regressions, tab into a frame underneath each panel and inspect the focused element on the page. Test marker focus on a background matching the ring colour. Check quoted page titles, headings and labels on a page whose content uses multiple languages.

For reflow checks on panels with a fixed header or footer, test a 1280 × 720 Chrome window at real 400% zoom. Trigger copy feedback and verify that the complete message can be read using ordinary scrolling or keyboard navigation. Record the viewport height and text clipping as well as horizontal overflow.

For toolbar popup reflow, set Chrome’s default zoom in a temporary profile before opening the toolbar action. For native Windows keyboard checks, focus the toolbar popup and verify that DevTools does not receive the Tab presses. Measure the popup’s own viewport and scroll width. The popup and the inspected page can have different viewport widths at the same zoom. Check the popup at normal zoom as well because Chrome uses its content to determine the initial width.

Verify agent use from outside this checkout. Have a fresh agent use the installed skill on the bundled practice page and compare the report with the real toolbar output, including every affected location and the manual coverage.

When updating axe-core, keep the vendored browser script byte-identical to the pinned npm copy. For changes to the contrast scanner or its overlay, compare ordered findings and summaries through the toolbar at AA and AAA with reuse both on and off. Also compare the saved baseline signatures and forced-colors results against the previous build.

Run lint locally on demand. Run the full Chrome suite when requested. Keep both checks independent of Git push hooks and GitHub Actions.

Keep scanner formatting in a separate change from scanner logic. When Biome flags an unused function shared by Chrome scripts, check the popup and service worker callers before changing its name. Document confirmed callers at the declaration.

Keep offscreen findings registered when updating bulk page boxes. Test observer work on a long, actively changing page and verify that visible boxes follow layout shifts, visibility changes and scrolling.

Use a recognizable accessibility symbol for the extension icon. Inspect the pinned icon at toolbar size on both light and dark Chrome themes.

Keep bulk page boxes available from the main automatic scan results. Verify grouped occurrences through the toolbar as well as the single-location action.

Use the original contrast scan as the visual reference for the automatic scan, results panel and page boxes. Share the panel layout, status styles and numbered markers across both workflows.

Opening a page box in Check this page should keep the results panel and the other enabled boxes visible. Verify both outline clicks and keyboard badge activation.

Keep **Check this page** as the one main action on the Automatic tab, with **Choose checks** below it. **Scan contrast** lives in **Contrast tools**, with a line naming the standard and reuse setting it will use, and runs the text and icon contrast checks in the shared **Accessibility results** panel. (Changed 2026-11-30: the popup was simplified so expert contrast options no longer compete with the main audit.)

Keep the contrast standard and **Reuse identical contrast measurements** together on the Settings page (settings.html, the extension's options page), opened from **Settings** in the popup header. Each says what it applies to and saves on change. Manual measurement has its own **Standard for this measurement** switch, which starts at the Settings standard, resets when the setting changes and never writes it, so AA and AAA can be compared without leaving the popup. The popup and service worker read `contrastLevel` and `reuseIdenticalChecks` from `chrome.storage.local`, and an open popup follows changes. Keep the popup's secondary sections (Contrast tools, Measure contrast manually, Windows contrast themes, Use with an AI agent) as siblings with their disclosure markers; never nest one inside another. Tests change settings through storage, and opening the Settings tab closes the toolbar popup. (Changed 2026-11-30: both settings used to sit in the popup, next to Scan contrast.)

Verify both toolbar scan buttons together while a scan runs, after a recoverable error and on a restricted page. Keep the contrast scope visible beside its button when the tools are open. Check its accessible description and its reflow at 400% Chrome zoom.

`captureVisibleTab` can return a frame painted before the last scroll even when the page reports the new position. Before measuring image tiles, compare the shown and hidden captures outside the hidden images; retry a mismatched position once, then leave its images unresolved with a capture note. A single pair of captures cannot tell a stale frame from a page that moves on its own, and a fixed 2% threshold blocked every image near a carousel or video. Take two captures with the images shown and leave the pixels that change between them out of the comparison. A stale first capture also looks like motion, so motion at an image is retried once before only that image is left unresolved. To find run-to-run differences on a live page, repeat the same pass on the current and previous builds and trace the tile steps; content that loads after the scan starts, such as GitHub's contributor list, is a page change rather than a scanner change. The scan reports it with a "Page changed during the scan" capture note, by comparing the images it finds with the ones the tile screenshots saw. Expect that note on endless feeds such as dev.to too: the tile capture's own scrolling makes them load more items.

Keep one live region in the toolbar popup. Visible message areas sit beside their controls without a live role, and popup-announce.js copies each new message into the hidden announcer, so a repeated message such as a second "Measurement saved." is announced again. Scroll to a finding with `behavior: 'instant'` so smooth page scrolling cannot animate it or move the card before it is placed.

Keep the popup and panel on neutral gray surfaces with one blue accent (`#0066CC` light, `#409CFF` with black text dark) for actions, selection and focus. Reserve red, amber-orange and green for Fail, Review needed and Pass so findings stand out; a warm accent such as coral or YC orange blends with them. Change colors only through the tokens at the top of checker.css and results-shell.js, and check every text pair at 4.5:1 and every border, ring and checkbox at 3:1 in both modes. Page badges and outlines keep their own fixed colors. Filled buttons (Check this page, Run selected, Capture visible page and the panel's Copy report) use tojileon.com's blue: #0066CC with regular-weight white text in both modes, with the popup's 6px corners rather than the site's pill (the user prefers it), hovering to #005BB7 (light) or #0071E3 (dark). In dark mode they keep the #0066CC fill with a 1px #409CFF edge, because the fill alone is under 3:1 on the panel bar.

Keep audit results, manual records and drafts in `chrome.storage.session`, keyed by URL, through audit-store.js. Only the popup and service worker read or write it. A restored finding has no element reference, so it reconnects through its selector and must also match the saved tag and opening text; otherwise it shows no box. Mark restored checks as saved before the reload in the panel and report until they run again, and never let a restore replace results already recorded in the current document. (Changed 2026-11-30: a return to the same URL used to start empty.)

Pair every status with a symbol as well as its word and color: ✕ Fail, ! Review needed, ✓ Pass, – Exempt, ? Not tested, on status labels, page badges and filter chips. Draw the symbols with CSS generated content and empty alternative text (`content: "✕" / ""`) so screen readers hear only the word; check this in Chrome's accessibility tree, and check forced colors, where the symbol is the only visual difference between statuses.

Use one results panel for scans. **Scan contrast** goes through the same service-worker audit as **Check this page**, carrying its standard: at AAA the text check is 1.4.6 and **Run same checks again** reuses it, while icon contrast stays 1.4.11 AA. The audit keeps Exempt findings with their own filter and box, and the report counts them in scan details. The original contrast panel remains only as the scanner tests' reference; the toolbar never opens it. Toolbar tests read scanner evidence per element from `wcagAudit.snapshot()`. (Changed 2026-11-30: Scan contrast, and then Compare Night sky, used to open their own panel.)

Show popup controls only when they can be used or explain why: **Copy results** stays hidden until there is a manual measurement, and the Night sky baseline and comparison sit in their own **Windows contrast themes** section with a one-line explanation. **Clear results…** confirms inline with focus on **Cancel**, then clears every state for the URL and its saved copy. Group repeated icon findings in the shared panel by image file and size (or the scanner's iconKey) plus identical evidence, and name the group after the image, such as "dots icon ×2"; SVG icons measured from declared ink get no scanner iconKey. Page boxes follow **Reuse identical contrast measurements** (recorded per check as `reuse`): when on, any finding with several locations, icon or not, draws one box labelled with its count at its first visible location, and findings that share elements (such as tree rows with both a focus and an icon finding) each claim a different element so none disappears. When off, every location gets a box. The panel's location list always reaches every location.

For toolbar release audits, wait until the scan button is enabled before activating it. Check the live region in the popup as the scan starts because a fast scan can close the popup before a later poll. For Windows reuse comparisons, compare the evidence at every reported location as well as the panel's grouped counts. Scroll the field tree with reuse on and verify that a single numbered badge moves to another visible occurrence with its count intact. Turn reuse off and verify the individual badges on the same rows.

**Compare Night sky** runs in the service worker as text, graphic and the optional `theme` check (Windows theme comparison, hidden from Choose checks, Check this page and Not tested). Each comparison verdict reaches the panel through `wcagAudit.theme`: matched controls pass, and lost cues, changed state, ambiguous, new and missing controls need review. It records a separate page state, "<state> (Night sky)", so forced-colors results never replace normal-colour ones, and a rerun with `theme` repeats the comparison. When the popup opens on a "(Night sky)" state while forced colors are off, it changes back to the normal state and says where the comparison stays (`info().forcedColors`). Close the results panel and page boxes before saving a baseline: otherwise its badges are read as controls and every control looks missing.

Manual answers save through a queue (each save records the answer, then writes the saved copy). Anything that reads the page state right after an answer, such as **Open results**, must first await `wcagManual.settled(container)`; otherwise the panel can open without the last answer.

Never show Chrome's own error text in the popup; it is written for developers ("Extension manifest must request permission…"). page-access.js turns a failed page connection into plain wording: restricted pages, local files without file access, the extension's own "Reopen the extension." messages, and a reload hint otherwise. Keep the opening "Page access unavailable." because the agent runner looks for it. Turning off file access reloads the extension and breaks the release audit's connection, so test the file wording in tests/page-access.cjs.

For structural checks, exercise both a statistical data portal and unrelated page patterns. Keep ambiguous visual headings and repeated peer region names under Review needed. Use the heading outline and NVDA speech to compare what the page displays with what a screen reader exposes. A structural finding can enclose many other findings, so leave its badge interactive without blocking clicks on enclosed controls.

When reporting semantic checks, use the bundled axe rule tags to distinguish best-practice reviews from WCAG failures. Record raw sort and widget state as scan evidence. Compare the same live element across scans and verify what NVDA announces separately.

For guided checks, keep candidate chart alternatives and text-spacing warnings separate from the tester's verdict. Exercise spacing with both clipping and safe wrapping. Check that removing the test stylesheet preserves the open controls and entered values.

In the packaged keyboard audit, open a manual checklist principle before focusing its first checkbox. Activate the start button explicitly because the checklist also contains bulk-selection buttons.

When updating the ACT baseline, inspect each changed case against its expected requirement. Score ARIA findings by rule ID and guided spacing samples by their review status. The toolbar's explanatory wording can change independently of either score.

In the Windows release test runner, Chrome can accept a connection before its first tab appears. Open a tab in the temporary test profile if the page list is empty.

Verify field naming and visible-caption association independently on generic forms. Include passing fields in the copied evidence, and exercise competing name sources and ambiguous nearby text without relying on site-specific markup.

Give common accessibility findings an actionable fix, a verification step and a WCAG reference in both the results panel and copied report. Keep advice conditional when evidence is ambiguous and avoid repeating a rule title as its fix. Build guidance from the observed condition without including entered field values. Test generic widget names and related elements with a typed value in a contenteditable field. Check both the saved findings and the copied report.

When a check starts using an axe rule, give the rule a fix for the verdict it is listed under: review for best-practice and experimental rules, fail otherwise. tests/axe-fixes.cjs fails for any audited rule without one.

A contrast fix names the threshold read from its own evidence and an example color that meets it, found by changing only the OKLCH lightness of the measured foreground, so it keeps the hue and as much chroma as sRGB allows. Offer a background as well when that example swaps which color is lighter or no foreground can pass, and check every example with an independent ratio in tests.

Keep report text out of the findings list. If copying fails, select the text in a temporary dialog and restore focus to the invoking control on close. Preserve active filters and scroll position.

When testing **Copy report → Detailed audit** on Windows, normalize clipboard CRLF to LF before comparing it with the in-page report. Keep the rest of the comparison exact.
