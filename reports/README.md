# Page Accessibility Checker 2.8.1

Verified on 2 December 2026. The packaged extension contains 63 files. Its SHA-256 is `0f43cf035c0e4b07b354d50d045acc2605cfb54c04193150e9276cf37c836d21`.

| Check | Result |
| --- | --- |
| macOS regression suite | All 35 test files passed, including focus, editable-field privacy, contrast, agent setup and toolbar workflows. [Suite output](2.8.1/suite.txt) |
| Packaged extension on macOS | Chrome for Testing 153.0.8010.12 completed 18 interactions. All 21 sampled UI states passed the automated audit with axe-core 4.12.1. [Audit evidence](2.8.1/chrome-audit.json) |
| Linux ARM64 regression suite | All 35 test files passed with grayscale text rendering. With default LCD rendering, the final toolbar integration test returned **Review needed** for layered text on a uniform background. The same assertion also failed on the original work branch. [Grayscale suite output](2.8.1/linux-suite.txt) |
| Packaged extension on Linux ARM64 | The 18 interactions and all 21 sampled UI states passed with default LCD rendering and with grayscale rendering. [Default-rendering audit](2.8.1/linux-chrome-audit.json) |
| ACT benchmark | The benchmark reported no regressions across 644 cases and 39 rules. The baseline includes two missed failures, one false failure and ten skipped cases. [Results by rule](2.8.1/act-benchmark.txt) |
| Windows session | Verified the ZIP checksum, ran 23 check groups, compared findings across measurement reuse settings, and checked grouped markers after scrolling. Verified the copied report, contrast suggestions and guided keyboard and screen-reader flow with Chrome 153.0.8010.12 and NVDA 2026.3.1. |

[Release verification commands](2.8.1/commands.txt)
