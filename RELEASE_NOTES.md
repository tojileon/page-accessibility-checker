# Page Accessibility Checker 2.11.0

## From findings to fixes

Start with **Fix first** and **Fix next**. Expand a finding to see who it affects, where it occurs, how to address it and how to verify the change. Suggested code and colour examples are starting points. Check them against the component’s intended behaviour and design.

### Move and resize results

Drag the title bar to move the panel or dock it against either side. Drag any edge or corner to resize. Double-click the title bar to reset. With the title focused, use arrows to move, Shift + arrows to resize, Home or End to dock and 0 to reset. Chrome remembers the layout locally across sites. Small windows use automatic sizing.

### Dialogs and temporary controls

- Open a dialog and select **Check open dialog**. The results panel and numbered markers work above a native modal. Dialog results stay separate from the background page.
- For a control that closes when you open the toolbar, select **Scan a dialog, menu or tooltip** and **Start scan**. Open the control during the countdown.
- Review the dialog name and modal semantics, then follow the keyboard checks for entry focus, containment, dismissal and focus return. The checker leaves the dialog open.
- Reports identify the scanned component. JSON includes optional `surface` metadata. Reopen the same component to retest.

### Choose what to share

Open **Copy report** and choose a format. **Copy filtered only** applies to all three formats. Successful copies show a brief confirmation. If Chrome blocks copying, a dialog opens with the text selected. Press Ctrl+C or Command+C, then Escape to return to the results.

- **Developer report** gives a prioritised summary of fixes, manual reviews and gaps in coverage. Repeated issues can share one task. For example, a task covering 40 identical failures shows two locations and points to the other 38 in the detailed report.
- **Detailed audit** keeps the complete plain-text audit with all affected locations, technical evidence and manual observations.
- **JSON** exports structured results for automation. To save a baseline, leave **Copy filtered only** off.

On an individual finding, **Copy issue** and **Copy as Jira ticket** include every location for the selected issue. Paste the text into your tracker after reviewing it. The extension has no Jira connection.

### Review and retest

- The checker now reports controls that immediately remove focus with a direct blur handler. It asks for a keyboard check when the cause is unclear.
- Text contrast can use verified screenshot measurements and uniform, cached background images. This helps measure text below the viewport. Uncertain backgrounds still need review.
- Related contrast reviews share a row. Select a location to see its own evidence and record a verdict for that occurrence.
- A named X used to close a panel is checked as a graphical control at 3:1. A literal letter keeps its text threshold.
- The timing check follows the first valid refresh directive. A delay beyond 20 hours prompts an AAA-only review and leaves the A/AA failure count unchanged.
- Passing boxes start hidden. Select **Pass** to inspect them. Expand **WCAG coverage** to see criteria with partial or missing evidence.
- For a manual review, select the relevant location and follow the pass and fail guidance. Save an optional note with the verdict. The report keeps your observation alongside the automatic result.
- Restore the same page state and choose **Retest** on an issue, or **Run same checks again** for the last selection. A verified repair requires matching pass evidence. Missing controls and incomplete checks can leave findings unverified.
- Transparent or partially covering overlays prompt review when the checker cannot establish that a focused control is completely hidden.

### For CLI and MCP users

The existing `results@1`, `explain@1` and `diff@1` formats remain available. Developer guides include grouped tasks. A location can carry its own `evidence` when a group contains different measurements. Comparisons use that evidence first. Comparisons distinguish verified passes from unresolved locations. Older JSON reports can still be read, but may lack the matching evidence needed to verify a repair.

### Installation and verification

For a manual installation, extract `Page-Accessibility-Checker-2.11.0.zip`, open `chrome://extensions`, turn on **Developer mode** and choose **Load unpacked**. Select the folder containing `manifest.json`. The release includes a SHA-256 checksum and a verification report covering the packaged build, the W3C demonstration pages and the ACT benchmark.

### Updating

No new Chrome permissions or runtime dependencies are required. Keep copies of any reports you need before reloading an unpacked extension. After updating, close the old results panel and run a fresh scan. Automated results apply to the tested page state. Complete keyboard and assistive technology testing remains necessary.
