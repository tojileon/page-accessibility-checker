# Page Accessibility Checker 2.11.0

## From findings to fixes

Start with **Fix first** and **Fix next**. Expand a finding to see who it affects, where it occurs, how to address it and how to verify the change. Suggested code and colour examples are starting points. Check them against the component’s intended behaviour and design.

### Choose what to share

- **Copy developer report** gives a prioritised summary of fixes, manual reviews and gaps in coverage. Repeated issues can share one task. For example, a task covering 40 identical failures shows two locations and points to the other 38 in the detailed report.
- **Copy report** keeps the complete plain-text audit with all affected locations, technical evidence and manual observations.
- **Copy JSON** exports structured results for automation. To save a baseline, leave **Copy filtered only** off.
- **Copy issue** and **Copy as Jira ticket** include every location for the selected issue. Paste the text into your tracker after reviewing it. The extension has no Jira connection.

### Review and retest

- Passing boxes start hidden. Select **Pass** to inspect them. Expand **WCAG coverage** to see criteria with partial or missing evidence.
- For a manual review, select the relevant location and follow the pass and fail guidance. Save an optional note with the verdict. The report keeps your observation alongside the automatic result.
- Restore the same page state and choose **Retest** on an issue, or **Run same checks again** for the last selection. A verified repair requires matching pass evidence. Missing controls and incomplete checks can leave findings unverified.
- Transparent or partially covering overlays prompt review when the checker cannot establish that a focused control is completely hidden.

### For CLI and MCP users

The existing `results@1`, `explain@1` and `diff@1` formats remain available. Developer guides include grouped tasks. Comparisons distinguish verified passes from unresolved locations. Older JSON reports can still be read, but may lack the matching evidence needed to verify a repair.

### Updating

No new Chrome permissions or runtime dependencies are required. Keep copies of any reports you need before reloading an unpacked extension. After updating, close the old results panel and run a fresh scan. Automated results apply to the tested page state. Complete keyboard and assistive technology testing remains necessary.
