# SQLite storage

The desktop composition root, `createDesktopRepositories`, passes one lazily
loaded database provider to its dashboard and calculator repositories. Within
each WebView, repositories share the provider and Tauri SQL pool. A second
calculator WebView has its own frontend provider; providers cannot be shared
across that boundary. React uses repository contracts and does not issue SQL.
The database remains
`%APPDATA%/com.georg.killteam-match-history/kill-team.db` on Windows.

## Migrations and transactions

`src-tauri/src/migrations.rs` registers versioned SQL files with the Tauri plugin.
Migration 1 initializes application metadata. Migration 2 adds match storage and
lookups. Applied migrations must remain unchanged; later corrections use new
migrations. The SQLx migration ledger prevents successful migrations from being
reapplied. Native tests exercise upgrade, repeat application, and failed-migration
rollback using the registered SQL and SQLx runner.

Each repository write is a single parameterized SQL statement. Active-choice
validation runs inside database triggers so it cannot race with the write.
Do not implement multi-statement transactions using separate frontend `BEGIN`,
write, and `COMMIT` calls: the SQL plugin pools connections. The workbook seed
runs in registered migration 3. Later multi-statement runtime work must use a
native transaction pinned to one connection.

SQLx enables foreign keys per connection. Native tests check multiple concurrent
pool connections, and the shared frontend provider checks the flag on startup.
SQLite `STRICT` tables, foreign keys, score bounds, date checks, and lookup-kind
triggers also protect direct SQL writes.

## Tables

| Table | Purpose |
| --- | --- |
| `app_metadata` | Existing application initialization metadata |
| `lookup_values` | Stable IDs, kind, canonical name, normalized name key, active flag, official flag |
| `lookup_aliases` | Original alias spelling and normalized key, linked to a canonical ID of the same kind |
| `matches` | User-entered match inputs, optional date/name, notes, and timestamps |
| `seed_batches` | Identity and provenance of completed seed batches |
| `match_sources` | Original source values and row identity, kept separately from editable match fields |
| `calculator_workspace` | Versioned calculator tabs, active state, and window/pinned settings |
| `calculator_workspace_recovery` | Untouched workspace rows archived before an explicit reset |
| `calculator_pins` | Named calculator input/result snapshots and order |
| `calculator_recent` | The ten latest unique calculator input fingerprints |
| `calculator_weapons` | Reusable shooting and fighting weapon profiles |
| `calculator_targets` | Reusable target profiles |

The shared lookup registry supports `team`, `map`, `critOp`, `tacOp`, and `primary`.
The three primary categories are structural data initialized by migration 2.
Teams, maps, objectives, and aliases arrive with the workbook seed in migration 3
and the additive user-editable options import below.
Test fixtures are isolated under `tests/fixtures` and never populate the app.

## User-editable match options

The dashboard creates `%APPDATA%/com.georg.killteam-match-history/kill-team-options.txt`
on first lookup load. The file has `[teams]`, `[tacops]`, `[critops]`, `[maps]`,
and `[primary]` sections; add one value per line under the matching section,
then restart the dashboard to use it. The default template is
[`src/domain/lookup-options.txt`](../src/domain/lookup-options.txt). Both the
combined app and standalone calculator share this options file even though their
SQLite databases remain separate.

On lookup reads, the dashboard validates the complete file and idempotently
inserts its entries into authoritative SQLite storage. Generated IDs and
normalized keys are stable; names are passed as SQL parameters. The import is
additive: removing a line does not delete or retire a database value, preserving
historical references. Existing inactive values stay inactive. If the file is
invalid or cannot be read, the lookup error includes its path and no fallback
options are substituted. `primary` is fixed to Crit Op, Kill Op, and Tac Op
because those categories are part of match scoring.

## Repository contracts

`MatchRepository` provides `list`, `get`, `create`, `update`, `delete`, and
`getSource`. Read results contain the validated stored inputs and a `calculated`
object produced by the shared scoring function. Derived scores, results, and
margins are not stored. Missing reads return null; missing updates throw
`MatchNotFoundError`; deletion returns whether a row was removed.

Creation generates a UUID and database timestamps. Updates preserve ID and
creation time and update the modification timestamp without moving it backward.
History ordering matches the domain contract: played day or UTC creation day
descending, creation timestamp descending, then ID ascending. Unknown dates stay
null. Mirror matches, notes with line breaks, and optional opponent names persist.

`LookupRepository` provides active choices by kind, optional inclusion of retired
choices, direct ID reads, and exact canonical/alias resolution. Name keys use
Unicode NFKC, trimmed/collapsed whitespace, and lowercase. Seed generation must
use the same `lookupNameKey` function. No fuzzy matching is performed. Unknown
names return null. Resolution can return inactive values with `active: false`
for historical audit; these are not valid new selections.

There are no user-facing lookup mutation methods in v1. New selectable values
can be added through the user-editable options file above; name corrections,
aliases, and retirement still require a data migration. Canonical names and
aliases cannot ambiguously name different values in the same kind. Lookup IDs
and kinds are immutable. Referenced lookups cannot be deleted; deactivate them
instead.

An existing match may retain an unchanged inactive reference while its notes,
scores, or other fields are edited. A new match, or a changed selection, must use
an active lookup of the correct kind. This preserves historical records without
offering retired values as new choices.

## Calculator workspace recovery (migration 8)

The calculator has its own `calculator_workspace`, `calculator_pins`,
`calculator_recent`, `calculator_weapons`, and `calculator_targets` tables,
introduced in migrations 5–7. Migration 8 adds `calculator_workspace_recovery`
and a `BEFORE DELETE` trigger on the singleton workspace. Migrations 1–7 remain
unchanged. The standalone calculator retains its separate application identifier
and database directory; both applications still use `sqlite:kill-team.db`.

Workspace hydration is explicitly loading, ready-existing, ready-empty, or
recoverable-error. Editing waits for a successful read. A failed read never
enables autosave; Retry workspace load reads the authoritative row again. An
unchanged successfully loaded workspace is not rewritten. Failed saves retain
the latest unsaved revision for explicit retry or a later edit, without an
automatic retry loop. A replacement repository waits for an already-started
workspace write before reading. Unmount cancels scheduled writes, but cannot
cancel a database statement already sent across the bridge.

After a load error, **Archive and reset workspace** requires confirmation. Its
single DELETE statement archives all original fields before removing the row.
The trigger copies JSON text without parsing or normalizing it, preserving
corrupt and unsupported payloads. If archival fails, deletion rolls back. The
UI then reads again and saves defaults only after a confirmed-empty read. If
that new save fails, the original archive remains available and Retry workspace
save can persist the new defaults. Pins, presets, recent entries, and match
history are unaffected. Archives have no automatic retention limit or purge.

For manual recovery, first back up the application's complete database using a
SQLite-aware backup workflow. Inspect `calculator_workspace_recovery` ordered
by `id DESC`; it contains `schema_version`, `workspace_json`, `window_json`, both
pinned-panel fields, the original `updated_at`, and `archived_at`. Keep the raw
archive intact while repairing a copy and validating it against the current
workspace schema before restoring. There is no automatic legacy-schema upgrade
or archive restoration UI in this slice.

Migration 5's `calculator_recent_keep_ten` insert trigger removes rows beyond
the ten newest entries. The normal UI append path therefore does not issue a
second trim statement after each insert. Pin reorder uses one guarded `UPDATE`
with a `CASE` expression; its row-count condition prevents incomplete ID sets
from changing the existing order.

Queue flush rejects on failure, but that alone does not establish durability
during native process exit. Test save-on-close, failed-save recovery,
retained-window reopening, and parent shutdown through native smoke checks.

## Match source audit and deletion

`match_sources` uniquely identifies a source row within a seed batch and keeps
its original JSON values immutable. Normal match edits and lookup renames do not
rewrite this JSON. Deleting a match sets its source link to null while preserving
the source-row identity and audit. The seed migration must not restore a deleted
game. Seed-batch and source-row uniqueness provide an additional safeguard;
the existing seed migration/repository tests cover its idempotent lifecycle.
