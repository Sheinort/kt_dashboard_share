# Architecture and development

## Runtime surfaces

The desktop app has a Tauri dashboard window and a calculator window. The dashboard renders match history, validated match forms, search, and analytics. The calculator can run in its own Tauri executable or in a window opened by the dashboard. Browser preview supports layout and Rust/WASM calculations but does not connect to SQLite or substitute mock persistence.

Dashboard shortcuts work from history search and the team filter while preserving native text-editing chords and modal ownership. Calculator actions use a serialized, visibility-aware native close/open flow that preserves save-on-close behavior. The embedded calculator handles the configured dashboard toggle binding after focus moves into it; standalone and browser modes do not close the dashboard. Browser preview opens an isolated tab rather than retaining an unsafe cross-tab handle.

`src/domain/` owns pure scoring, validation, probability contracts, and analytics logic. `src/repositories/` defines platform-neutral contracts. `src/infrastructure/tauri/` implements SQLite repositories and database loading. `src/app/` owns React UI and window adapters; calculation work runs in `src/workers/`. Native exit, window events, startup timing, and migrations live in `src-tauri/`.

Calculator responsive layout ownership, CSS composition, geometry variables, width/container thresholds, scroll surfaces, and popup placement are recorded in [calculator UI layout](./calculator-ui-layout.md). Physical mobile browser chrome and keyboards, mixed DPI, and multi-monitor behavior require real-device/native verification; details are in [known issues](./known-issues.md).

Each WebView has its own frontend SQL provider and plugin connection pool. A repository composition shares a provider among repositories in that WebView; the dashboard and calculator windows do not share a JavaScript provider across the WebView boundary. SQLite is authoritative. Dashboard localStorage is a bounded recoverable startup snapshot, not the source of truth.

## Setup and checks

See [setup and verification](./setup-and-verification.md) for prerequisites and the standard commands. The most complete automated release sequence is run from the project root:

```sh
npm run verify:project -- --releases
```

It runs the documented automated checks and builds both desktop variants sequentially. `npm run doctor` performs a read-only prerequisite check and does not launch applications. Release builds do not perform runtime smoke checks. The dashboard and standalone calculator build commands share frontend output; do not run them in parallel.

The exact observed tool versions and selection policy are recorded in [toolchain-versions.json](./toolchain-versions.json). The local Playwright dependency is pinned; `npm run qa:install` installs matching Chromium. Browser tooling does not require a browser binary to be included in the project.

## Calculation pipeline

`crates/calculator-engine/` owns shooting, fighting, rolls, and sequences. Native execution calls Tauri commands and runs CPU work outside the UI thread with cooperative cancellation. Browser execution loads the same core as a lazy WASM asset inside `calculator.worker.ts`. `npm run build:engine` prepares the generated asset; dev and build scripts call it automatically.

The high-level flow is:

```text
React input and rule metadata
  → validated calculator state
  → ordered enabled-row uses
  → UI-to-engine adapter
  → native Rust task OR browser worker + Rust WASM
  → validated response and display summaries
  → bounded cache and results UI
```

The native and WASM paths share the same engine. There is no independent engine oracle. Frozen fixtures and legacy TypeScript tests provide regression and saved-result compatibility coverage but are not an independent implementation comparison. Unsupported settings must produce explicit errors, never silently execute in a different engine.

## Calculator profile actions

Shoot profile search fields occupy the full profile-panel width. Fight profile-row Swap buttons exchange the full Fighter/Retaliator setup across every Fight section, including shared health/strategies, section rules and rerolls, and saved origins. The edit is atomic; section IDs, enabled states, use counts, order, and Shoot inputs remain unchanged. Pressing Swap twice restores the prior configuration. See [calculation rules](./calculation-rules.md) for current input and engine behavior.

## Guided help and deferred UI

Dashboard and calculator entry views progressively load the Help control without adding the tour implementation to critical entry graphs or taking layout space. Help content is prepared in the background, so opening it does not create a new lazy boundary on every click. Preparation failures remain visible and retryable.

The dashboard tour covers match history, Add match/search, scoring data, Calculator/team filter, game activity, analytics charts, team performance, and team-specific analytics. The calculator tour covers Tabs, main calculator inputs, dice probabilities, and results. Help is modal: background interaction is blocked, Escape or outside click dismisses it, focus returns appropriately, and Help visibility/progress is not persisted.

Settings dialog code is also prepared in the background from the deferred Settings runtime. It renders directly on click, and preparation failures remain visible with retry. Settings and Help controls use shared geometry and focus behavior. Current ownership and responsive behavior are documented in [settings](./settings.md) and [calculator UI layout](./calculator-ui-layout.md).

## Storage and recovery

The dashboard database is normally `%APPDATA%\com.georg.killteam-match-history\kill-team.db`. The standalone calculator has its own application identifier and database directory. Each calculator WebView has its own frontend provider. See [SQLite storage](./storage.md) for schema, migration, transaction, and workspace recovery details. Never edit an applied migration; add a new migration instead.

Calculator workspace hydration has explicit loading, ready-existing, ready-empty, and recoverable-error states. Editing waits for a successful read. Failed reads do not enable autosave; explicit archive/reset preserves the raw workspace JSON before replacing it. Native close handling coordinates dashboard and calculator save queues; failed flushes keep the application open for recovery. Window geometry is converted between logical and physical pixels and constrained to a reachable part of the work area.

The included sanitized match-history export is separate from application data. Its contents and external restore safeguards are documented in [data restoration](./data-restoration.md); it is not automatically imported into the live database or browser preview.

## Performance and diagnostics

Use a production build for user-visible performance measurements. Add `?perf=1` to the relevant window URL to enable bounded trace collection and a JSON export control. Tracing is disabled by default. `dist/bundle-report.json` records dashboard/calculator dependency graphs, shared chunks, CSS, worker, and WASM sizes. Numeric byte caps are not enforced; architectural checks still reject accidental heavy cross-entry imports and require the expected calculator WASM asset count.

CPU-heavy probability work stays off the UI thread: native blocking engine jobs with cooperative cancellation, or WASM inside a dedicated browser worker. Keep bounded caches and displayed results stable through eviction. Use separate cold/warm runs and record hardware, data size, cache and tracing state when measuring user-visible latency. jsdom timings are not release performance evidence.

The lossless version-1 DAG transport preserves repeated complete distributions across native IPC and WASM. Transport decoding validates references and restores the full result contract before publishing; saved/pinned snapshots retain their existing complete format. Numerical or wire changes require Rust tests, native/WASM integration, and fixture/compatibility review.

## Native verification boundary

Unit and native-library tests do not replace release desktop smoke checks. Verify dashboard exit with a calculator window open, latest-edit save on close, failed-save recovery, repeated calculator open/close, standalone close, small work areas, negative monitor coordinates, disconnected monitors, and mixed DPI on suitable Windows hardware. Observe that the process exits after an accepted dashboard close and remains available after a failed flush. Builds alone do not establish these behaviors; see [known issues](./known-issues.md).
