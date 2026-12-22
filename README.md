# Kill Team Match History

A local, single-user desktop app for Kill Team match history, analytics, and shooting/fighting probability calculations.

## Application

The dashboard stores match history in SQLite and provides match editing, search, and analytics. Its calculator runs in a separate WebView in the same desktop application. A second release variant is a standalone calculator executable with its own application identifier and data directory.

Desktop and browser calculations use the shared Rust probability engine. Desktop calls it through Tauri; browser preview runs its WASM build in a Web Worker. Browser preview calculations work, but the browser has no SQLite access and does not substitute browser or mock persistence.

For architecture, persistence, calculation behavior, and responsive layout, see the [documentation index](./docs/README.md). The [storage guide](./docs/storage.md) documents database and recovery behavior.

## Run the Windows applications

The ready-built Windows x64 applications are in [release](./release/):

- [Dashboard and calculator](./release/kill-team-match-history.exe)
- [Standalone calculator](./release/kill-team-calculator.exe)

Run the appropriate executable directly. Microsoft Edge WebView2 Runtime is required; Node.js, Rust, and .NET are not needed to run these builds. These are application executables, not installers, and the frontend assets are embedded.

Application data is stored in the normal Windows application-data directories, not beside the executables. Running on a computer with an existing installation uses that installation's data. To load the included 34-match dataset with empty Notes on a fresh profile, follow [data restoration](./docs/data-restoration.md); do not overwrite an existing database.

Executables are ignored by Git. To distribute built applications through GitHub, attach them as release assets; pushing source commits alone does not upload them.

## Windows development setup

Install Node.js 24 or newer, npm, Rust stable with the MSVC target, Visual Studio C++ build tools, Windows SDK, and the Microsoft Edge WebView2 Runtime. The WASM build also needs the `wasm32-unknown-unknown` Rust target. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

From the project root:

```powershell
npm ci
rustup target add wasm32-unknown-unknown
npm run qa:install
npm run doctor
npm run desktop:dev
```

Use `npm run dev` for the browser preview (normally `http://127.0.0.1:1420`). It includes Rust/WASM calculator calculations, but not desktop SQLite persistence. The [setup and verification guide](./docs/setup-and-verification.md) lists automated checks and native smoke-check limitations.

The two release variants share frontend output and must be built sequentially. Use `npm run verify:project -- --releases` for the documented test-and-release sequence, or run the build commands directly, one at a time:

```powershell
npm run desktop:build
npm run desktop:build:calculator
```

These commands use `--no-bundle` and do not produce an installer. Building does not perform runtime smoke checks. Current limitations—including security advisories and unverified native/DPI behavior—are listed in [known issues](./docs/known-issues.md).

The dashboard database is normally under `%APPDATA%\com.georg.killteam-match-history\kill-team.db`. Avoid changing its application identifier or database URL casually, as that can point the app at a different data location. The included sanitized match-history export and its safe restore procedure are documented in [data restoration](./docs/data-restoration.md).
