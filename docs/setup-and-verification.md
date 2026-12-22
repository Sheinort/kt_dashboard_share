# Setup and verification

## Prerequisites

The supported native development environment is Windows x64 with:

- Node.js 24 or newer and npm. `.node-version` selects the tested Node line; `package-lock.json` pins JavaScript dependencies.
- Rust stable with the `x86_64-pc-windows-msvc` target and the `wasm32-unknown-unknown` target. `rust-toolchain.toml` selects stable and requests `rustfmt`.
- Visual Studio C++ build tools and the Windows SDK.
- Microsoft Edge WebView2 Runtime for desktop applications.
- The matching local Playwright Chromium browser for browser QA. It is installed separately from npm packages.

The recorded tested tool versions and selection policy are in [toolchain-versions.json](./toolchain-versions.json). Rust stable can advance, so record `rustc --version` when diagnosing a build or test difference.

## Standard commands

Run commands from the project root. Start with a clean dependency install and prerequisite report:

```sh
npm ci
npm run qa:install
npm run doctor
```

`doctor` is a read-only prerequisite report. It does not launch an application or install missing tools. `qa:install` installs the Chromium version associated with the locked Playwright dependency.

Run the automated test suite and verify the included dataset:

```sh
npm test
npm run data:check
npm run test:data
```

`npm test` validates the data first, builds the Rust/WASM engine artifacts and Rust JSON runner needed by tests, then runs Vitest. `data:check` verifies the included export in memory without creating a database. `test:data` runs restore-tool safety tests.

For the documented full verification including both release builds, run:

```sh
npm run verify:project -- --releases
```

This command runs `npm test`, Rust formatting and native/engine Rust tests, then builds the dashboard-plus-calculator and standalone-calculator releases sequentially. It writes a verification report outside the source directories by default. A successful automated run does not establish native UI, persistence, DPI, or multi-monitor behavior.

For a default automated run without release binaries, use `npm run verify:project`. Use `npm run typecheck` or `npm run build` for focused frontend checks; `build` prepares WASM, typechecks, and produces the browser bundles but no desktop executable.

## Desktop build variants

The two release commands share frontend output and must not be run in parallel:

```sh
npm run desktop:build
npm run desktop:build:calculator
```

The first builds the dashboard with its embedded calculator window; the second builds the standalone calculator. The scripts use Tauri `--no-bundle`; no installer is produced. Tauri performs the frontend build as part of each release build. The application should be closed before replacing a binary that Windows has locked. Do not kill a running user process or treat an older output as a fresh build.

After a release build, verify the expected executable files and timestamps, then perform appropriate native smoke checks. Builds alone do not launch or validate the application. Native visible-window checks use isolated QA profiles; preserve any pre-existing QA profile and never test against production user data. Browser preview supports WASM calculations but has no desktop SQLite persistence.

## Browser and native checks

Use `npm run dev` for the local browser preview. Use `npm run desktop:dev` for the full desktop application. Headless browser checks can test rendered layout and interactions, but jsdom is not layout evidence and headless checks do not verify physical mobile browser chrome, display scaling, or native lifecycle behavior.

`npm run verify:native -- --dry-run` describes the native smoke workflow without opening a window. `npm run verify:native -- --headed` launches visible native QA windows on Windows and uses isolated QA data. It performs no build. When an AI tool is driving visible windows, the interaction must use the configured computer-use tool and remain in the foreground until cleanup completes.

See [known issues](./known-issues.md) for unresolved verification boundaries and security advisories, and [data restoration](./data-restoration.md) for the safe external database restore process.
