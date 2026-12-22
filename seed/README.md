# Workbook seed preparation

`workbook-source.json` is a read-only snapshot of the 11 populated Match History rows and the explicit Sheet2 lookup ranges. It retains original cell values, formula text, cached results, and the source file SHA-256. Stats and pivot summaries are excluded.

`catalog.json` is the reviewed normalization whitelist. Surveillance is retained as inactive; Track Enemy Movement is an active choice. Exodites maps to Exodite Dragon Masters, as named in the [official team overview](https://www.warhammer-community.com/en-gb/articles/sjakqi0j/how-do-exodite-dragon-masters-fight-in-kill-team/).

`maps.json` contains the user's assignments, keyed by workbook row number: Tomb World for rows 2, 3, 5, 10, 11; Volkus for 4, 8, 9, 12; WTC for 6, 7. Missing played dates and opponent names remain null; notes remain empty.

To extract again, run `scripts/extract-workbook.py WORKBOOK seed/workbook-source.json` with Python and openpyxl. The script never saves the workbook. To validate and prepare, run `node scripts/prepare-seed.ts` with Node 24 from the project root. The command fails until all maps are supplied. It uses the application scoring and input validation, compares each saved result and total, and checks the overall 7–0–4 record.

`prepared-seed.json` and migration `0003_workbook_seed.sql` are generated together. SQLx applies the migration transactionally on desktop startup. A batch gate makes even raw SQL reapplication a no-op after completion, preserving edits, deleted-match audit tombstones, and lookup changes. The released app does not read the workbook or run these development scripts. Keep this migration immutable; subsequent data corrections require a new migration.
