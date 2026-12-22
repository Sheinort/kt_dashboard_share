# Detailed maintenance reference

This detailed reference documents the current project map and engineering contracts. Start with the concise [maintenance guide](../AGENTS.md), then read the sections relevant to a change. Update important locations and contracts alongside implementation changes.

## Product and priorities

Kill Team Match History is a desktop-first, local, single-user application with match CRUD/history/search/analytics and a shooting/fighting probability calculator opened in a separate window within the same application. The calculator supports multiple tabs and attacks, saved weapon/target profiles, pins, recents, and workspace recovery. There are two release deliverables: one dashboard + calculator executable and one standalone calculator executable. The combined application does not need to launch or distribute the standalone calculator executable.

**All feature work must preserve:**
- **Responsiveness:** both adaptable layouts at narrow window sizes and responsive interaction during startup, calculation, and persistence.
- **Dense, clear UI:** compact, aligned controls and information-rich results with readable labels, consistent hierarchy, visible state, and restrained spacing. Do not turn the app into a spacious card-based redesign or hide essential information just to fit a layout.
- **Performance:** preserve deferred loading, bounded caches, background calculation, cancellation, progressive startup, and bundle-size reporting. Measure changes rather than assuming an optimization helps.
- **Data safety:** SQLite is authoritative; failures must be visible and recoverable, not silently replaced with defaults or mock data.

## Stack and execution

- React 19, TypeScript (strict, `noUncheckedIndexedAccess`), Vite 8; ordinary CSS with shared custom properties. Recharts for charts; Zod for runtime contracts.
- Tauri 2 desktop shell, Rust, Tauri SQL plugin, SQLite/SQLx migrations.
- `crates/calculator-engine/`: active shared Rust probability engine. Desktop invokes it through Tauri; browser runs the same core as WASM in a Web Worker.
- Vitest, Testing Library, jsdom for UI tests; Node 24 built-in SQLite for repository tests; native Rust tests, Rust/native-WASM checks, and frozen fixtures. There is no independent engine oracle; native and WASM use the same Rust implementation. Automated test/build results do not establish full native UI or persistence behavior; see [known issues](./known-issues.md).
- No application-wide Redux store: existing orchestration uses React state/hooks, pure domain functions, and injected repositories.
- Browser preview has working Rust/WASM calculation but **no desktop SQLite persistence**. Do not add localStorage/mock persistence as a substitute.

## Read first / documentation authority

- `docs/README.md`: current documentation index.
- `docs/architecture-and-development.md`: architecture, build workflow, performance capture, desktop smoke checks.
- `docs/settings.md`: shared UI settings storage, custom theme JSON format, synchronization, and browser-preview behavior.
- [Calculator UI layout ownership](./calculator-ui-layout.md): current responsive CSS owners, geometry tokens, breakpoints, scroll/popup contracts, evidence limits, and safe extension process.
- [Current calculation rules and code structure](./calculation-rules.md): implemented Shoot/Fight behavior, rule timing, availability limits, sequence/protection semantics, and the UI → adapter → Rust execution map. Read before changing calculation behavior; update alongside rule changes.
- `docs/storage.md`: schema, repository, transaction, and workspace recovery contracts.
- [Setup and verification](./setup-and-verification.md): supported tools, standard checks, release builds, and native QA boundaries.
- [Project reference](./project-reference.md): current source map and tool roles.
- [Known issues](./known-issues.md): security advisories and verification limitations.
- [Data restoration](./data-restoration.md): sanitized export and safe external restore.

## Important locations

| Area | Files / directories |
| --- | --- |
| Frontend entry points | `index.html` → `src/dashboard-main.tsx`; `calculator.html` → `src/calculator-main.tsx` |
| Dashboard orchestration | `src/app/App.tsx`: progressive startup, history, search, sort, forms, mutations, deferred analytics |
| Match editing | `src/app/MatchForm.tsx`, `MatchDialog.tsx`, `AutocompleteLookup.tsx` |
| Analytics and charts | `src/app/AnalyticsPanel.tsx`, `OperationCharts.tsx`, `OperationChart.tsx`; `src/domain/analytics.ts`, `activity.ts`, `history-view.ts` |
| Dashboard startup cache | `src/app/dashboard-snapshot.ts`: bounded localStorage snapshot, never authoritative storage |
| Calculator orchestration | `src/app/CalculatorApp.tsx`, `CalculatorWorkspace.tsx` |
| UI settings and themes | [src/app/settings/](../src/app/settings), [settings.ts](../src/domain/settings.ts), [settings-repository.ts](../src/repositories/settings-repository.ts), [Tauri settings adapter](../src/infrastructure/tauri/settings-repository.ts), [native settings](../src-tauri/src/shared_settings.rs); both entry points mount `SettingsProvider` in a separate deferred React root. Calculator rule controls read only `rulePresentation` across roots through the React-only in-memory [rule-presentation-store.ts](../src/app/settings/rule-presentation-store.ts); it is a display subscription, not persistence. The optional stat-stepper preference uses a separate cross-root [stepper-preference-store.ts](../src/app/settings/stepper-preference-store.ts) display subscription, with the authoritative nullable preference in shared settings. The legacy `layoutMode` setting remains validated and preserved for compatibility but is dormant and does not select a layout. |
| Calculator input UI | [CalculatorForms.tsx](../src/app/CalculatorForms.tsx), [CalculatorValueCombobox.tsx](../src/app/CalculatorValueCombobox.tsx), [LethalRuleControl.tsx](../src/app/LethalRuleControl.tsx), [calculator-lethal-control.ts](../src/app/calculator-lethal-control.ts), [CalculatorProfileCombobox.tsx](../src/app/CalculatorProfileCombobox.tsx), [CalculatorToggleIcon.tsx](../src/app/CalculatorToggleIcon.tsx), [calculator-rule-grid.ts](../src/app/calculator-rule-grid.ts) |
| Calculator output | `src/app/CalculatorResults.tsx`, `calculator-result-view-model.ts`; `src/domain/calculator/analytics.ts` |
| Dice comparison | `src/app/DiceProbabilityToy.tsx`, `src/domain/dice/comparison.ts` |
| Workspace persistence | `src/app/useWorkspacePersistence.ts`, `latest-save-queue.ts` |
| Window lifecycle | `src/app/calculator-window.ts`: opening/prewarming, serialized visibility-aware toggle through native close requests, retained window, geometry, save-on-close/shutdown coordination; `src/app/useCalculatorToggleShortcut.ts`: configured dashboard toggle key also closes the focused embedded calculator |
| Calculator model/contracts | `src/domain/calculator/types.ts`, `validation.ts`, `defaults.ts`, `rule-catalog.ts`, `rule-options.ts` |
| Calculator identity/helpers | `src/domain/calculator/input-key.ts`, `cache.ts`, `profile-identity.ts`, `fight-swap.ts` (atomic full-sequence Fighter/Retaliator input swap), `section-identity.ts`, `section-enabled.ts`, `section-reset.ts`, `attack-uses.ts`, `tab-title-chance.ts` |
| UI → engine mapping | `src/domain/calculator/reference-adapter.ts`: rules/settings mapping, unsupported-setting rejection, source indices/attack-use mapping |
| Calculation pipeline | `src/workers/calculator-client.ts`, `calculator-native.ts`, `calculator.worker.ts`, `calculator-wasm.ts`, `calculator-execution.ts` |
| Worker/transport contracts | `src/workers/calculator-request.ts`, `calculator-contract.ts`, `calculator-wire.ts` |
| Rust engine | `crates/calculator-engine/src/`: `model.rs`, `rolls.rs`, `shoot.rs`, `fight.rs`, sequence modules, protection/reduction, presentation, wire, cancellation/control |
| WASM wrapper | `crates/calculator-wasm/src/lib.rs`; generated asset `src/generated/calculator-engine.wasm` |
| Pure match domain | `src/domain/match.ts`, `match-form.ts`, `lookups.ts`, `configuration.ts`, `default-config.json` |
| User-editable match options | [default options template](../src/domain/lookup-options.txt), `src/domain/lookup-options.ts`: line-based team/Tac Op/Crit Op/map import, stable lookup IDs; runtime file at `%APPDATA%/com.georg.killteam-match-history/kill-team-options.txt` is add-only and merges into SQLite |
| Repository interfaces | `src/repositories/`: startup, configuration, match, lookup, calculator contracts |
| Desktop adapters | `src/infrastructure/tauri/`: database provider, SQLite repositories, repository composition roots, native configuration adapter |
| Native app | `src-tauri/src/lib.rs`, `calculator_engine.rs`, `configuration.rs`, `shared_settings.rs`, `startup_timing.rs`, `migrations.rs` |
| Native configuration | `src-tauri/tauri.conf.json`, `tauri.calculator.conf.json`, `capabilities/main.json`, `Cargo.toml` |
| SQL migrations | `src-tauri/migrations/0001_…sql` through `0009_add_battleclade_team.sql`; registered in `src-tauri/src/migrations.rs` |
| Styling | [Palette](../src/app/ui-colors.css), [visual roles](../src/app/ui-style-config.css), base/boot/dashboard styles; [calculator.css](../src/app/calculator.css) composes the [geometry](../src/app/calculator-geometry.css), [shell/navigation](../src/app/calculator-shell-navigation.css), [form/control](../src/app/calculator-form-controls.css), [results](../src/app/calculator-results.css), and [workspace structure](../src/app/calculator-structure.css) owners. Wide-fit vertical positioning is owned there via the non-scrolling `.calculator-input-alignment` wrapper and section-count spacers; [CalculatorForms.tsx](../src/app/CalculatorForms.tsx) supplies the rendered-card count. [calculator-large-screen.css](../src/app/calculator-large-screen.css) follows the composition, and [calculator-typography.css](../src/app/calculator-typography.css) is imported after it for scoped calculator readability; above 1420px it keeps reference fonts/stat widths while control height interpolates 31.04px → 37.04px and tab/results tracks grow 250/434.52px → 298.32/518.51px between 1420px and 2560px, then cap. The centered form stack stays at 574.27px until the shared 1140px `calculator-attack-inputs` fit threshold, then expands to a bounded 1140px paired unit. DMG fields match A/WS width and height; their containing group is derived from two stat-width cells plus divider/gaps. Compact Shoot/Fight profiles remain equal-width with a centered divider. Rule lines use the normal 11px vertical gap. Lethal's label/face cycles 6+ → 5+ → 4+ → 3+ → 6+ in both presentations; its numeric combobox retains direct selection, and List gives the padded editor a full-width packed row. Reduce uses one explicit grid row for vertical centering. Focused headless source/production checks cover sizing, containment, interactions and side-track growth; full native smoke checks remain pending. See [responsive layout ownership](./calculator-ui-layout.md). |
| Responsive calculator ownership | [docs/calculator-ui-layout.md](./calculator-ui-layout.md): live ownership and extension contracts; physical mobile/viewport behavior remains unverified. |
| Guided help | `src/app/GuidedHelp.tsx`, `GuidedHelpOverlay.tsx`, `help-tour-content.ts`, `guided-help.css`: background-prepared modal tours, fixed bottom-right icon toggle, icon-only X at explanation-card top-right and Previous/Next in its footer, transparent modal backdrop with outside-only spotlight tint and 3px outline, eight dashboard areas (full-border-box search/action-only and filter/calculator-only frames, extended-heading Scoring data outline with axis-independent padding and right edge capped at the history divider, separate Team performance frame), central calculator input step, results-column-safe Analytics outline, modality-aware focus return, no controls step or arrows |
| Shared interactions | `src/app/Tooltip.tsx`, `SettingTooltip.tsx`, tooltip placement helpers, `useDropdownPlacement.ts`, `useClickOutside.ts`, `useWheelStep.ts`, `middle-click.ts`; [useTouchCalculator.ts](../src/app/useTouchCalculator.ts) identifies touch-primary compact layout; [useCompactToolbarSlot.ts](../src/app/useCompactToolbarSlot.ts) bridges real toolbar slots across deferred React roots. [check-calculator-touch.mjs](../scripts/check-calculator-touch.mjs) checks touch interactions and simulated viewport resizes, not physical browser chrome. |
| Assets | `src/assets/icons/`; prefer existing SVG masks/icons and palette tokens |
| Build configuration | `package.json`, `vite.config.ts` (two entries, architectural graph checks, non-blocking size reporting, watcher exclusions), `vitest.config.ts`, `tsconfig.json` |
| GitHub Pages preview | [build-github-pages.mjs](../scripts/build-github-pages.mjs) builds a new output directory with relative asset paths and a sanitized size report; [check-github-pages.mjs](../scripts/check-github-pages.mjs) checks a repository subpath, dashboard-to-calculator navigation and browser WASM. [Deployment instructions](./github-pages-deployment.md) explain the browser persistence limits. |
| Test suites | `tests/`, `crates/calculator-engine/tests/`, native module tests |
| Seed provenance | `seed/README.md`, `seed/`; `scripts/extract-workbook.py`, `prepare-seed.ts`, `seed-sql.ts` |
| Current calculator validation | Rust engine tests, native/WASM integration, frozen fixtures, and retained legacy TypeScript compatibility tests. Native and WASM share the Rust engine; there is no independent engine oracle. |

## Architecture and implementation patterns

1. **Keep boundaries intact.** `src/domain/` is pure TypeScript: no React, Tauri, SQL, or browser APIs. Repository interfaces are platform-neutral. UI consumes injected repositories; SQL belongs in infrastructure. Platform/window integration is isolated in the existing entry points/adapters, not spread into form components.
2. **Use existing contracts.** Evolve types, Zod schemas, defaults, UI, repository serialization, and transport mapping together. Strict runtime validation applies to saved data and worker responses. Unsupported calculator settings must produce explicit errors, never silently execute a legacy engine.
3. **Keep calculation identity distinct from presentation identity.** Tab/profile names and UI metadata must not spuriously invalidate numerical results. Preserve source section/use mappings, enabled-section semantics, and completed-result snapshots. Check existing identity and attack-use tests before changing them.
4. **Preserve asynchronous ownership.** Newer input supersedes obsolete work. Retain request IDs, cancellation/disposal, stale-response protection, timeout/error distinctions, and cleanup under React StrictMode. Use the current typed-input delay/discrete-control behavior rather than indiscriminately debouncing everything.
5. **Keep features local.** Follow existing hooks, pure helper modules, and repository injection patterns. Avoid unrelated rewrites of the large workspace/forms/CSS files while adding a feature. Extend focused tests alongside behavior.

## Calculator special-rule maintenance

Special rules are exposed and mapped by role. Read [Current calculation rules and code structure](./calculation-rules.md) for behavior and implementation locations, and update it when rules change. When adding, changing, or removing one, trace the rule through the UI, saved input, adapter, active Rust engine, and tests; do not assume an option in the UI makes a rule calculable.

1. **Define behavior first.** Record which profiles can use the rule (`shootAttacker`, `shootTarget`, and/or `fightProfile`), when it applies relative to rerolls and other rules, whether it applies per roll/attack/sequence, and any interactions with other rules. Keep Shoot and Fight behavior aligned where the rule is shared; call out intentional differences.
2. **Expose and describe it.** Update `src/domain/calculator/rule-options.ts` with the id, name, applicability, and any parameter metadata. A shared rule is listed once per applicable role, using the same id. Add a matching role-specific `applicability:id` entry in `src/domain/calculator/rule-catalog.ts`; every option needs a description and explanation. Keep any rule-specific `RuleFields` tooltip in `src/app/CalculatorForms.tsx` consistent. Update `src/app/calculator-rule-grid.ts` only if its Core ordering, tile size, or Special/unavailable grouping needs to change. Add the id to `UNSUPPORTED_REFERENCE_RULES` only when it is intentionally unavailable; remove it there when support becomes active.
3. **Map the contract explicitly.** Update `src/domain/calculator/reference-adapter.ts` so each applicable role maps the rule to the Rust input fields/values. The adapter rejects unmapped rules; do not silently ignore a selected rule or execute a legacy fallback. Add/update `src/domain/calculator/validation.ts` for rule-specific parameters and `types.ts` when a rule needs a more specific typed contract. Check preset/profile summaries and defaults if the rule changes those behaviors.
4. **Implement numerical behavior in Rust only when needed.** First check whether the shared engine and adapter already support the rule; exposing an existing rule for another role may require only metadata/help and regression tests (as with Severe in Fights). `crates/calculator-engine/src/model.rs` owns shared `Rules` fields, defaults, and validation. Roll classification shared by Shoot and Fight belongs in `rolls.rs`; mode-specific action/damage behavior belongs in `shoot.rs`/`fight.rs` or the corresponding sequence module. Check `sequence.rs` and `shoot_sequence.rs` for per-attack/sequence state and repeated uses. Native and browser calculations share this engine. `src/domain/calculator/legacy/` is not the active fallback engine; do not implement the feature only there. When numerical semantics change for existing input, review `src/domain/calculator/cache.ts` and bump the engine cache version as needed so retained results are not reused under changed semantics; preserve historical saved snapshots.
5. **Handle removal safely.** Removing an option does not erase it from previously saved workspace/profile JSON. Decide whether to keep calculating old selections or reject them with a clear unsupported-rule error. Never silently strip a persisted selection or reinterpret it as no rule. Remove obsolete mapping/mechanics only after checking saved-data compatibility and remaining call sites.
6. **Test every layer changed.** Add focused tests for role availability and help, adapter mapping, parameter validation, saved-input round trips, and actual calculator results. Cover timing/interactions and both modes when applicable; add Rust engine tests for numerical behavior and native/WASM coverage when changing numerical semantics. Use Rust engine, native/WASM, and frozen-fixture coverage for numerical changes; these paths do not provide independent implementation comparison. Do not change expected results merely to bless a new Rust behavior. Rebuild WASM with `npm run build:engine` (included in `npm run build`) rather than editing generated assets. Tests using `runRustCalculator` also require a current release JSON runner: `cargo build --release --locked --manifest-path crates/calculator-engine/Cargo.toml`; rebuilding WASM or the desktop application does not refresh that test executable. Run focused suites and report checks not performed.

## Storage and lifecycle guardrails

- Never edit applied migrations. Add the next versioned SQL file and register it in `src-tauri/src/migrations.rs`; test upgrade/reapplication/rollback where relevant.
- Parameterize SQL. Writes use single statements and database triggers for atomic constraints. Do not send frontend `BEGIN`/write/`COMMIT` calls through pooled SQL-plugin connections; multi-statement transactions need one pinned native connection.
- Preserve lookup IDs, historical inactive selections, immutable source audits, and the shared scoring/date-ordering rules. Derived match scores/results are computed, not persisted as trusted inputs.
- New selectable match-history values belong in the editable options template/runtime file, not a new migration. The dashboard validates and idempotently adds file entries to SQLite; deletion from the file must not erase/deactivate historical lookups. Keep primary categories fixed because scoring contracts depend on them.
- The dashboard normally uses `%APPDATA%\com.georg.killteam-match-history\kill-team.db`. Standalone calculator uses a separate identifier/data directory. Both use `sqlite:kill-team.db`; changing identifiers or URLs can appear to lose data.
- Each WebView has its own SQL provider/pool; repository compositions share a provider only within that WebView.
- Workspace edits/autosave wait for a successful authoritative read. Loading and recoverable-error are not empty-workspace states. Preserve raw failed workspace data; archive/reset is explicit and confirmed. Do not overwrite corrupt/unsupported saved data with defaults.
- Retain the latest unsaved revision after failure, explicit retry, queue-flush rejection, and close/shutdown coordination. Failed flushes must keep the app open for recovery.
- Shared Settings refreshes keep ready controls mounted and surface background errors with retry. Preserve local revision ownership even when a read starts during a pending save; successful writes must not hide independent theme-application errors. Only changed palettes should reapply WebView/native backgrounds.
- Never run destructive tests against a user's database. Existing `--engine-test-profile` support provides a separate native QA identifier.

## Compact calculator layout contract

- Current below-reference regimes: 1180–1242px retains a 220px rail and 320px right results; 960–1179px uses compact top navigation/Settings/Help with separate input/result scrollers; ≤959px uses a centered stacked main scroller with hidden scrollbar chrome. Paired profiles are retained from 632px up; 460–631px repacks stacked profile rows. See [layout ownership](./calculator-ui-layout.md) for actual ownership and current verification limitations.
- The stat stepper setting defaults to automatic (on at ≤459px, off above) and stores an explicit on/off override across widths; [calculator-stepper-preference.css](../src/app/calculator-stepper-preference.css) owns stepper overlays and small enabled-only track reallocations for symbol spacing; toggling must retain row assignments and control reachability. Stat comboboxes (A/WS/DMG/MW/W/S) show circular bordered decrement/increment symbols over the value-field edges, with bounded clickable buttons; Target puts Obscured/Inv alongside W/S and Cover/Reduce on the next row. Fight pairs Strategy/Reduce when Strategy is present and matches Shoot's stacked inter-profile spacing, with 12px before the separator. The 460–631px List layout keeps later Fight rerolls and Reduce/Rules nonoverlapping. The Shooter A/WS/DMG/MW and Fight W/A/WS/DMG rows stay on one line down to the tested 320px viewport, aligning their outer input borders to the profile/rule rows; Target W aligns left with S following (or S aligns left when W is absent). The narrow page scroller extends 9px beyond the aligned content with matching inner padding, keeping edge-centered outer symbols visible and clickable. Buttons stay disabled for disabled shared health and do not change numerical rules or persistence. Touch-primary compact browsers use read-only numeric comboboxes (search/name fields remain editable), 3000ms stationary long-press tooltips (health probabilities remain immediate), `100dvh` and contained document overscroll; physical mobile Edge/Vivaldi browser chrome remains unverified. Settings/Help are actual toolbar children via separate-root portals. At ≤959px the result summary and its 1px separator stick below the 42px toolbar; its initial separation is 12px / 1px / 12px. Scroll padding and dropdown placement reserve the pinned summary, including stacked Fight at ≤358px; its 9px outer shadow masks scrolled symbols in the narrow gutters. Help still accounts for the top toolbar. Do not reintroduce desktop-only 24px input padding or nested gutters into the stacked compact flow. Full native/DPI and physical mobile behavior are not established; headless rendered checks are finite and do not replace that verification.

## UI and responsiveness checklist

- Reuse shared palette/visual tokens rather than hardcoding new colors and sizes. Component CSS owns layout/behavior. `npm run colors:sync` copies native background colors from `ui-colors.css` into both Tauri configurations.
- Keep controls compact and aligned across Shoot/Fight, with clear selected/enabled/disabled/loading/error states. Preserve keyboard access, visible focus, accessible names, and existing wheel/middle-click behavior.
- Review existing media queries before changing grid/overflow behavior. Calculator layout ownership, current thresholds, and named-container widths are documented in [docs/calculator-ui-layout.md](./calculator-ui-layout.md); dashboard uses 1200px/760px/480px breakpoints, with additional component-specific narrow rules. Native calculator windows default to 1280×900, are resizable/maximizable, retain a 480×360 minimum, and fit saved sizes to work areas/DPI in [calculator-window.ts](../src/app/calculator-window.ts). Responsive CSS matters at constrained native sizes; verify narrow widths and short heights when changing window geometry.
- Verify wide, medium, and narrow windows (e.g. 1600, 1100, 800px and smaller as relevant), short heights, long names, many tabs, multiple attacks, and expanded results. Essential actions must remain reachable; dropdowns/tooltips must stay on-screen and scroll regions must not trap content.
- Settings dialog code should be prepared in the background from the deferred Settings runtime so the first click does not wait for a download; keep it out of the critical entry graph.
- Dashboard page and Analytics reserve stable scrollbar gutters. Help uses viewport-width dimensions/centering so a reserved gutter does not offset or clip its modal controls. Notes span all form columns. Keep pointer-dismissed Help/Settings focus quiet without removing keyboard focus feedback.
- Respect reduced-motion settings. Do not use animation or layout shifts to mask slow work. Use rendered browser/native checks; jsdom cannot prove responsive layout or visual clarity.

## Performance guardrails

- Preserve separate dashboard/calculator entry graphs and lazy analytics/results/secondary UI. Avoid pulling engine code, full schemas, or heavy chart dependencies into critical startup paths unnecessarily.
- CPU-heavy probability work stays off the UI thread: native blocking engine jobs with cooperative cancellation, or WASM inside a dedicated browser worker.
- Keep caches bounded. Current worker cache: 8 entries / 2,000,000 estimated bytes; workspace completed-result retention: 12 entries / 4,000,000 estimated bytes. These UTF-16 JSON/key estimates are not actual retained heap measurements. Displayed results survive eviction.
- Preserve lossless version-1 DAG transport decoding/validation and complete saved snapshot compatibility. Numerical or wire changes need Rust tests, native/WASM, and fixture/regression coverage. These paths share Rust and are not independent oracle implementations.
- Numeric startup/CSS/worker/WASM size caps are not enforced. `vite.config.ts` still enforces entry-graph separation and the expected WASM asset count, and emits measured sizes in version-3 `dist/bundle-report.json` (`sizeLimitsEnforced: false`). Keep size reporting and architectural checks; evaluate performance with measurements rather than reintroducing hard byte limits.
- Opt-in tracing: add `?perf=1`, reproduce in production, export the trace. Instrumentation is bounded and off by default. Compare cold/warm starts separately; for latency use at least 30 warm runs and p50/p95 with hardware/data/cache context. jsdom timings are not release performance evidence.
- Generated build/baseline trees must stay excluded from Vite watching; watching Rust outputs previously stalled development startup.

## Commands and verification

Windows prerequisites: Node.js 24+, npm, stable Rust/MSVC, Visual Studio C++ tools, Windows SDK, and WebView2; install the `wasm32-unknown-unknown` target with rustup. See [setup and verification](./setup-and-verification.md) for the full command sequence and [known issues](./known-issues.md) for current verification boundaries.

```sh
npm ci
npm run dev                         # Browser preview, normally http://127.0.0.1:1420
npm run desktop:dev                 # Full desktop app
npm run typecheck
npm test                            # Data check, WASM + Rust runner preparation, then Vitest
npm run check                       # Full tests + typechecked frontend production build
npm run build                       # WASM + typecheck + Vite/architecture audit + size report
npm run desktop:build               # Combined dashboard + calculator executable, no installer
npm run desktop:build:calculator    # Standalone calculator release executable
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --manifest-path src-tauri/Cargo.toml --release --lib
cargo test --manifest-path crates/calculator-engine/Cargo.toml --release --locked
npm run test:engine-browser
npm run bench:engine
```

### Release build process: two executable deliverables

After implementation changes, always finish by rebuilding both release variants sequentially using the commands below. If an executable is locked, report the blocked variant and ask the user to close it; do not terminate the user's running application or report the older executable as rebuilt.

Run from the project root on Windows with the prerequisites above. Use `npm ci` for initial setup or after dependency/lockfile changes, not as a mandatory step before every incremental build. Close running release executables if Windows reports an output-file lock; do not kill processes or delete build/data directories indiscriminately.

1. Run the relevant tests (or `npm test` for the full prepared suite). Tests and builds are separate: a successful desktop build is not evidence that tests or release smoke checks passed.
2. Build the two variants **sequentially**, because both use the same `dist/` frontend output:

   ```sh
   npm run desktop:build
   npm run desktop:build:calculator
   ```

3. The final deliverables are exactly these two application executables:

   | Variant | Deliverable | Behavior |
   | --- | --- | --- |
   | Dashboard + calculator | `src-tauri/target/release/kill-team-match-history.exe` | Starts the dashboard; opens its calculator in another WebView in the same app. |
   | Standalone calculator | `calculator-target/release/kill-team-calculator.exe` | Starts only the calculator, using its separate app identifier/data directory. |

4. Both scripts synchronize native colors and invoke Tauri with `--no-bundle`. Tauri's inherited `beforeBuildCommand` runs `npm run build`: builds the Rust WASM asset, typechecks, then produces the two frontend entries with architectural auditing and non-blocking size reporting. Do not run `npm run build` separately first unless checking the frontend itself; it would repeat that work. `npm run build` alone produces no desktop executable.
5. `scripts/build-calculator.mjs` selects `src-tauri/tauri.calculator.conf.json`, explicitly builds `--bin kill-team-calculator`, and sets `CARGO_TARGET_DIR` to `calculator-target/` to isolate variant-specific compiled Tauri configuration. Keep the combined build on its default `src-tauri/target/` directory (unset an externally inherited `CARGO_TARGET_DIR` before building it). Do not replace these scripts with plain `cargo build`: it does not perform the frontend/Tauri preparation.
6. Verify both expected files exist and have current modification times, then smoke-test each variant. Do not distribute a calculator executable incidentally present under `src-tauri/target/release/`, the test-only `calculator-json.exe`, debug binaries, old archives, or installers as additional deliverables. Existing generated trees can contain extra binaries; the release requirement is two selected deliverables, not destructive cleanup of every other `.exe` in the repository. No installer is produced by these commands, and Windows still requires WebView2.
7. Report the commands actually run, failures/warnings, the two output paths, and whether runtime smoke checks were performed. Never claim that building launches or validates the application automatically. Do not change app identifiers, database paths, or copy user data between variants during a rebuild.

For focused work, `npx vitest run tests/<name>.test.ts[x]` skips npm's engine build preparation; use it only when required Rust/WASM artifacts are already current. Vitest defaults to Node with at most four workers; UI suites opt into jsdom.

Find matching tests by feature name. Important coverage includes `app-workflow`, `dashboard-progressive-state`, `repositories`, `seed-migration`, `calculator-workspace-interaction`, `calculator-persistence-lifecycle`, `latest-save-queue`, `calculator-window-close`, `calculator-dashboard-shutdown`, `calculator-wire`, `calculator-engines`, rule-specific suites, UI regression suites, and `bundle-budget`.

Native/unit tests do not replace Windows release smoke checks: latest edit saved on close, failed-save recovery, dashboard exit while calculator is open, repeated calculator reopening, standalone close, small work areas, negative monitor coordinates, disconnected monitors, and mixed DPI. Report commands actually run and any checks not performed.

## Source versus generated material

Generated output may include build products or deployment material. Preserve user data and existing deployment output; do not delete artifacts or databases as incidental cleanup. The [project reference](./project-reference.md) distinguishes active source from generated output.

Edit active source, not copies under `artifacts/`, `docs/performance/baseline-source-*/`, `remediation-backups/`, `.tmp/`, or `.test-temp/`. Treat `dist/`, Rust `target/` trees, `calculator-target/`, native generated schemas, and `src/generated/calculator-engine.wasm` as build output. Regenerate WASM with `npm run build:engine`; do not patch binary assets. Preserve lockfiles. Do not delete artifacts, archives, installer files, or user data as incidental cleanup.
