# Domain layer

This directory contains platform-independent TypeScript rules and contracts. It
must not import React, Tauri, SQLite, or browser APIs; persistence and native or
browser execution belong to repository, infrastructure, and worker layers.

- `match.ts` and `match-form.ts`: match and scoring validation, score
  calculation, form-string parsing, and stable history ordering.
- `analytics.ts`, `activity.ts`, and `history-view.ts`: analytics calculations
  and history/activity view transformations.
- `configuration.ts`: strict application-configuration parsing and validation;
  `default-config.json` supplies defaults.
- `lookups.ts` and `lookup-options.ts`: stable lookup IDs and parsing/validation
  for the editable lookup-options file.
- `settings*.ts` and `settings/`: settings defaults, schemas, and shortcut
  helpers.
- `calculator/`: calculator input types, validation, identity helpers, and
  mapping to the shared Rust engine request contract. See the current
  [calculation rules and code structure](../../docs/calculation-rules.md).

`calculator/legacy/` retains older TypeScript calculation functions used by
legacy-focused tests and some result type declarations. They are not the active
runtime calculation engine; the shared Rust engine serves desktop and browser
WASM execution. See the [legacy calculator note](./calculator/legacy/README.md)
and [architecture runbook](../../docs/architecture-and-development.md).
