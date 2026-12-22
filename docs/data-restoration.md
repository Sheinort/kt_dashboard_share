# Match-history data restoration

## Included dataset

The project includes a sanitized, match-history-only export under `data/match-history/`:

- `match-history.sql`: schema/data restore statements.
- `match-history.json`: structured table data used to verify the SQL export.
- `export-report.json`: counts, checksums, schema identity, and sanitization summary.

It contains **34 matches**. Every match Notes field is empty; 11 non-empty Notes values were cleared. Other match fields were retained, including opponent names, dates, scores, IDs, and timestamps. Lookup values and aliases, seed-batch data, source rows, and remaining provenance are also retained. The export contains no live SQLite database, calculator workspaces, pins, recents, profiles, recovery archives, shared settings, options file, browser cache, screenshots, or backups.

The export report records a successful SQLite integrity check, no foreign-key violations, unchanged non-note match fields, and verified migration checksums. These checks establish dataset consistency, not desktop runtime behavior or privacy/licensing status. Treat the retained fields as real match history.

## Preserve exact export and migration bytes

The export's size/hash checks and the applied-migration ledger depend on exact file bytes. The repository's `.gitattributes` keeps the exported SQL/JSON and SQL migrations at LF line endings even when Windows Git is configured for CRLF. Keep that policy in a checkout. Do not reformat, reserialize, or manually convert these files before verification, and do not edit an applied migration or replace expected hashes just to bypass a mismatch. GitHub source archives preserve the committed LF bytes.

## Verify or restore to a fresh external directory

From the project root, check the export entirely in memory:

```sh
npm run data:check
```

The same command is available directly as `node scripts/restore-match-history.mjs --verify-only`. To create a new SQLite database outside the project and outside application-data directories, choose a directory that does not already exist:

```sh
node scripts/restore-match-history.mjs --output-dir ../NEW-HISTORY
```

The script refuses an output inside the project, an output in `%APPDATA%` or `%LOCALAPPDATA%`, an unsupported path through a symlink/junction parent, and any existing output directory. It checks the export checksums, schema, data, integrity, foreign keys, and migration ledger before and after writing. On success it creates `../NEW-HISTORY/kill-team.db` and `RESTORE-VERIFIED.json`. If a write fails, it leaves a `RESTORE-FAILED.txt` marker in the new output; do not use that partial output. Retry only with another fresh directory.

The tool creates a separate database only. It does not install or automatically import data into an application's live database. Do not replace an existing database as part of this procedure; the live database remains authoritative and should be protected with a SQLite-aware backup process.

## Browser persistence

Browser preview can run calculations but does not provide desktop SQLite persistence. It does not automatically import this match-history export, and it is not a recovery route for the desktop database. See [SQLite storage](./storage.md) for application database locations and workspace recovery contracts.
