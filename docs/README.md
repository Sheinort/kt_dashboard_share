# Documentation index

Current project contracts and operational guidance are listed below. Active calculator behavior is implemented by the shared Rust engine, natively on desktop and as WASM in a browser worker. The TypeScript legacy calculator remains for regression and saved-result compatibility, not as a runtime fallback. No independent engine oracle is available; native and WASM execution share the Rust implementation.

## Start here

- [Project overview](../README.md): application surfaces and quick setup.
- [Setup and verification](./setup-and-verification.md): prerequisites, test/build commands, and native QA boundaries.
- [Known issues](./known-issues.md): dependency advisories and unverified behavior.
- [Data restoration](./data-restoration.md): included sanitized history export and safe, external restore.
- [Project reference](./project-reference.md): source map, core boundaries, and maintained tooling.
- [Agent maintenance guide](../AGENTS.md): concise engineering safeguards.

## Current engineering references

- [Detailed maintenance reference](./agent-maintenance-reference.md): implementation map and data, lifecycle, UI, and performance guardrails.
- [Architecture and development](./architecture-and-development.md): runtime surfaces, build workflow, and implementation architecture.
- [Calculation rules](./calculation-rules.md): implemented behavior, rule timing, availability, and UI-to-engine mapping.
- [SQLite storage](./storage.md): schema, migrations, transactions, and workspace recovery.
- [Settings and themes](./settings.md): shared preferences, shortcuts, theme files, and browser-session limits.
- [Calculator UI layout](./calculator-ui-layout.md): responsive layout ownership, scrolling, popup placement, and verification boundaries.
- [GitHub Pages preview](./github-pages-deployment.md): static browser calculator build and persistence limits.
- [Seed provenance](../seed/README.md): workbook-derived initial data and migration contract.

## Source-local notes

- [Domain layer](../src/domain/README.md): platform-independent validation, scoring, analytics, and calculator contracts.
- [Legacy calculator code](../src/domain/calculator/legacy/README.md): compatibility-only TypeScript calculation modules.

Treat source and tests as authoritative when details here conflict. Project status and known verification limitations are summarized in [known issues](./known-issues.md); this index is not a test report.
