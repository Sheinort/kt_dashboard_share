# Project maintenance guide

Kill Team Match History is a desktop-first, local, single-user application. SQLite is authoritative for match history and calculator workspaces. Read only the route relevant to a change, and keep changes narrow.

## Non-negotiable safeguards

1. **Protect data.** Never replace failed reads with defaults or mock storage. Do not change application identifiers or data locations casually, edit applied migrations, erase failed workspace JSON, or test against a user's database. Failed saves must remain visible and recoverable and must prevent unsafe shutdown.
2. **Keep calculation paths consistent.** The shared Rust engine is active natively and as browser WASM in a worker. Legacy TypeScript remains for regression and saved-result compatibility; do not delete it as “unused” or put new numerical behavior only there. There is no independent engine oracle; native/WASM and fixture checks are not independent implementations. Browser preview has no desktop persistence.
3. **Preserve responsiveness and performance.** Keep dense readable layouts, deferred loading, cancellation, stale-response protection, bounded caches, and architectural bundle checks. Heavy calculations stay off the UI thread. Do not restore removed numeric size caps or trade exact results for speed.
4. **Make narrow changes.** State affected files, risks, and checks before editing. Avoid broad CSS/component rewrites for small fixes, and preserve existing user edits.
5. **Do not game verification.** Never skip or weaken tests or alter expected numerical values merely to obtain a pass. Diagnose surprising failures. Report blocked and unrun checks rather than assuming success.
6. **Use safe copies for destructive experiments.** Keep a recoverable baseline. Never delete source, evidence, or user data as incidental cleanup. Restore only selected files after checking for later edits.

## Read the relevant guide

- [Setup and verification](./docs/setup-and-verification.md): prerequisites, commands, build variants, and smoke-check boundaries.
- [Documentation index](./docs/README.md): current project references.
- [Detailed maintenance reference](./docs/agent-maintenance-reference.md): architecture, data lifecycle, UI, performance, and numerical-change safeguards.
- **UI/layout:** [calculator layout ownership](./docs/calculator-ui-layout.md). Check rendered wide/narrow/short windows, keyboard focus, and dropdown containment; jsdom is not layout verification.
- **Rules/calculations:** [calculation rules](./docs/calculation-rules.md). Trace metadata → validation → adapter → Rust → native/WASM results and persisted compatibility. Numerical changes need Rust tests, native/WASM and fixture review, plus cache-version review.
- **Persistence/window lifecycle:** [storage](./docs/storage.md) and [settings](./docs/settings.md). Add migrations rather than editing applied ones; use parameterized writes; do not use multi-call pooled frontend transactions.
- **Known limitations:** [known issues](./docs/known-issues.md).
- **Data safety:** [data restoration](./docs/data-restoration.md).

## Verification and release contract

Use Node.js 24+, Windows Rust/MSVC tools, the WASM target, Visual Studio C++ build tools, Windows SDK, and WebView2 for native builds. Browser QA uses the declared local Playwright dependency and `npm run qa:install`.

Run project commands from the repository root. The standard automated release sequence is `npm run verify:project -- --releases`; it runs the documented tests and then builds both release variants sequentially. After implementation changes, run relevant tests first and finish with this release sequence. Do not run the two release builds in parallel: they share frontend output. Unset an inherited `CARGO_TARGET_DIR` for the combined build. Tauri owns the frontend build; do not run a redundant frontend build first unless checking it independently. No installer is produced.

The prerequisite report does not launch applications. Automated checks and successful builds do not establish native UI, persistence, DPI, or multi-monitor behavior; use the native smoke workflow where appropriate and report any checks not performed. Never terminate a user's running application or present an older executable as a rebuilt output.

## Source and generated material

Active application source is under `src/`, native Rust/Tauri code under `src-tauri/`, shared calculation code under `crates/`, and project scripts under `scripts/`. Edit active source, not generated outputs or historical copies. Preserve lockfiles, seed provenance, licenses, migrations, legacy compatibility, and Rust/native-WASM coverage. See the [project reference](./docs/project-reference.md) for the current directory map and tool roles.
