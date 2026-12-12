# Page Accessibility Checker 2.11.0 verification

12 December 2026 · macOS arm64 · Chrome for Testing 153.0.8010.12 · axe-core 4.12.1

The release ZIP contains 70 files. Its SHA-256 is `59752a617a47cbbce663d436792f0af37d08255d1da993f65b4760d932982852`. All files matched the extension source and extracted copy byte for byte. See the [verification data](verification.json) and [release notes](../../RELEASE_NOTES.md).

## Extension checks

- All 48 regression files passed. The packaged build passed 22 interactions. Axe reported no violations in 22 sampled states. Ten states had contrast questions and seven had unresolved Copy report menu references. The menu reference resolved to the expected menu in the browser fixture.
- The panel moved with the title bar and resized at all four corners and edges. Chrome retained the layout after a reload. The tests covered docking, keyboard adjustment, reset, Escape cancellation, narrow layouts and an emulated touch drag.
- The three copy formats remained usable at 400% zoom in a 1280 × 720 window. With doubled text and increased spacing at 320 × 568 CSS pixels, the copy button and confirmation stayed visible with 168 pixels available for findings.
- Local fixtures covered native and custom dialogs, shadow DOM, transient controls, keyboard focus, exclusion of background results and privacy of editable values. A local HTTP dialog exercised manual copying when clipboard access was unavailable.

## W3C demonstration

The [Before and After Demonstration](https://www.w3.org/WAI/demos/bad/) includes Home, News, Tickets, Survey and Template. The extracted extension ran all 23 automatic checks on each version at two window sizes. All 20 scans and 60 exports passed the benchmark assertions.

| Viewport | Page set | Failure groups | Failure locations | Review groups | Review locations | Focus losses |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1280 × 800 | Inaccessible | 39 | 239 | 42 | 222 | 30 |
| 1280 × 800 | Corrected | 0 | 0 | 46 | 143 | 0 |
| 756 × 413 | Inaccessible | 39 | 239 | 42 | 228 | 30 |
| 756 × 413 | Corrected | 0 | 0 | 46 | 176 | 0 |

At each size the checker identified 32 controls with focus-removal handlers. Every observed loss in the first 26 Tab presses per page matched an exported location. Totals include repeated template content. The inaccessible pages contained a reference to `.img/marker2_w.gif` that failed to load.

The median toolbar scan took 3.66 seconds across 20 runs. The interval excludes navigation, clipboard testing and the separate keyboard pass. These live pages can change.

## ACT benchmark

The first run timed out while opening the toolbar for afw4f7 Failed Example 3. A fresh run completed all 644 cases.

The [pinned W3C cases](https://github.com/w3c/wcag-act-rules/tree/4ce3d61b6f7b04cbf2df0082a3446e97248b9124) ran against the matching source. Of 207 expected failures, 157 were confirmed and 50 prompted review. Of 437 passing or inapplicable cases, 413 passed and 24 prompted review. The benchmark recorded zero misses, false failures, skips or regressions. See the [per-rule counts](act-benchmark.txt).

## Remaining manual checks

Automated samples cannot establish WCAG conformance. Review the contrast questions, keyboard operation and announcements with a screen reader, and Windows contrast themes on Windows. The panel has keyboard alternatives for moving and resizing. A pointer user still needs to drag to choose an arbitrary position or size. Evaluate a click-only alternative against [WCAG 2.2 dragging movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html). Application-specific dialog tests used local fixtures.

## Reproduce

Follow the [development setup](../../README.md#test) and [packaging steps](../../README.md#package). From the repository root on macOS, run the following after installing dependencies and Chrome for Testing.

```sh
npm run lint
npm run format:check
npm test
python3 scripts/package.py
(cd dist && shasum -a 256 -c Page-Accessibility-Checker-2.11.0.zip.sha256)
work="$(mktemp -d)"
unzip -q dist/Page-Accessibility-Checker-2.11.0.zip -d "$work/extension"
node scripts/audit-release.cjs "$work/extension" "$work/audit.json"
npm run benchmark:bad -- "$work/extension" "$work/w3c"
npm run benchmark:act
```
