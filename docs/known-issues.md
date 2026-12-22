# Known issues and verification limits

This page records current limitations. Do not infer a passing check from a build, a historical result, or a test that exercises only one platform path.

## Dependency security advisories

The current dependency-audit snapshot reports **7 advisories: 1 critical, 4 high, and 2 moderate**. Exploitability and a complete remediation are not established here. Review the dependency tree and applicable advisories before distributing builds; do not assume the severity count alone proves a particular application vulnerability or that a package update is safe without regression testing. Recheck after dependency or lockfile changes.

## Calculation validation

The shared Rust engine is used by desktop-native execution and browser WASM execution. There is no independent engine oracle. Native/WASM parity, frozen fixtures, and legacy TypeScript regression tests are useful coverage, but they do not constitute an independent implementation comparison. Numerical changes require Rust engine tests, application adapter/native/WASM checks, fixture and saved-result compatibility review, and cache-version review where semantics change.

## Native UI, persistence, and display behavior

Automated unit tests and release builds do not establish full desktop runtime behavior. Full native UI and persistence smoke coverage has not been established here, including failed-save recovery and close/shutdown interactions. Mixed-DPI and multi-monitor placement, disconnected monitors, and physical mobile browser chrome/keyboard behavior also require real-device or native-window verification. Do not treat jsdom or a successful executable build as proof of those behaviors.

## Environment and data scope

Native development and release builds require a compatible Node.js/npm installation, Windows Rust/MSVC tools, Visual Studio C++ build tools, Windows SDK, and WebView2. Browser QA additionally requires the matching Playwright Chromium download. A missing toolchain prerequisite blocks the corresponding verification; it does not justify skipping the check.

The included match-history export has had all Notes cleared, but retains opponent names, dates, scores, IDs, timestamps, lookup data, and provenance. Treat it as real match data, not synthetic sample data. Review privacy and applicable third-party licenses for source, rule references, images, fonts, and bundled assets before making copies public. A successful restore or integrity check is not a rights review.

See [setup and verification](./setup-and-verification.md) for commands and [data restoration](./data-restoration.md) for exactly what the included dataset contains.
