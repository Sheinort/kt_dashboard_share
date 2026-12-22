# Project reference

## Directory map

| Location | Responsibility |
| --- | --- |
| `src/app/` | React dashboard and calculator interfaces, UI orchestration, window-facing behavior, and styling. |
| `src/domain/` | Platform-independent match, analytics, settings, calculator types, validation, and adapters. |
| `src/repositories/` | Platform-neutral persistence and data-access contracts. |
| `src/infrastructure/tauri/` | Desktop SQLite and native repository implementations. |
| `src/workers/` | Calculator execution clients, worker transport, and browser WASM integration. |
| `src/domain/calculator/legacy/` | Compatibility-only TypeScript calculator code; not a runtime fallback. |
| `crates/calculator-engine/` | Shared Rust probability engine used by native and WASM execution. |
| `crates/calculator-wasm/` | Rust/WASM wrapper. The generated WASM asset is build output. |
| `src-tauri/` | Tauri desktop shell, Rust commands, SQLite migrations, and native lifecycle code. |
| `tests/` | TypeScript/Vitest tests and fixtures. |
| `seed/` | Workbook-derived seed material and provenance notes. |
| `data/match-history/` | Sanitized match-history export and validation report. |
| `scripts/` | Build, test, environment, data-restore, and QA tooling. |
| `docs/` | Current architecture, maintenance, rule, UI, storage, and setup references. |
| `team-rules/`, `team-pdfs/` | Rule reference material; review licensing before redistribution. |

`dist/`, Rust target directories, generated schemas, and the generated engine WASM are build outputs. Edit active source and preserve source data, migrations, lockfiles, and user data.

## Runtime boundaries

The dashboard is the SQLite-backed match-history application. Its calculator can open in a separate WebView within the same desktop application. The standalone calculator is a separate desktop release with its own application identifier and data directory. The browser preview uses Rust/WASM in a Web Worker and has no desktop SQLite persistence.

The shared calculation implementation is Rust. The native and browser paths exercise the same engine, so their agreement is not independent-oracle evidence. Legacy TypeScript remains available to its regression and compatibility tests and must not be used as a fallback for unsupported Rust inputs.

SQLite is authoritative for persisted match history and calculator workspaces. Dashboard startup snapshots are bounded caches, not the source of truth. Workspace editing waits for a successful authoritative read; failed reads and saves remain visible and recoverable.

## Tool roles

- `scripts/check-environment.ts` is invoked by `npm run doctor` and reports prerequisites without launching applications.
- `scripts/verify-project.ts` is invoked by `npm run verify:project`; `-- --releases` adds sequential builds of both native variants after its automated checks.
- `scripts/verify-native.mjs` is invoked by `npm run verify:native`; its dry-run does not launch windows, while headed checks use isolated QA profiles.
- `scripts/restore-match-history.mjs` verifies the sanitized export or writes a fresh database to a new external directory. It does not import into application data.

Run the project checks from the repository root. Refer to [setup and verification](./setup-and-verification.md) for exact commands, [known issues](./known-issues.md) for open validation limits, and [data restoration](./data-restoration.md) for export contents and safety rules.
