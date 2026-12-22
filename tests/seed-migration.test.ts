import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import source from '../seed/workbook-source.json';
import catalog from '../seed/catalog.json';
import maps from '../seed/maps.json';
import { prepareSeed } from '../scripts/prepare-seed';
import { seedSql } from '../scripts/seed-sql';

const read = (name: string) => readFileSync(new URL(`../src-tauri/migrations/${name}.sql`, import.meta.url), 'utf8');
const sql = read('0003_workbook_seed');
it('ships exactly the validated generated seed', () => {
  expect(sql).toBe(seedSql(prepareSeed(source, catalog, maps)));
});
it('seeds once and preserves edits, deletions, and original source audit on raw reapplication', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(read('0001_app_metadata') + read('0002_matches_and_lookups'));
    db.exec(`BEGIN;${sql}COMMIT;`);
    expect(db.prepare('SELECT count(*) n FROM matches').get()?.n).toBe(11);
    expect(db.prepare("SELECT map_id,count(*) n FROM matches GROUP BY map_id ORDER BY map_id").all()).toEqual([
      { map_id: 'map-tomb-world', n: 5 }, { map_id: 'map-volkus', n: 4 }, { map_id: 'map-wtc', n: 2 },
    ]);
    db.exec("UPDATE matches SET notes='edited' WHERE id='workbook-v1-row-2'; DELETE FROM matches WHERE id='workbook-v1-row-3';");
    db.exec(`BEGIN;${sql}COMMIT;`);
    expect(db.prepare('SELECT count(*) n FROM matches').get()?.n).toBe(10);
    expect(db.prepare("SELECT notes FROM matches WHERE id='workbook-v1-row-2'").get()?.notes).toBe('edited');
    expect(db.prepare('SELECT match_id FROM match_sources WHERE source_row=3').get()?.match_id).toBeNull();
    expect(db.prepare('SELECT count(*) n FROM match_sources').get()?.n).toBe(11);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  } finally { db.close(); }
});
it('rolls back a failed seed without partial data or a completion marker', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(read('0001_app_metadata') + read('0002_matches_and_lookups'));
    db.exec('BEGIN');
    expect(() => db.exec(sql.replace('DROP TABLE workbook_seed_gate;', 'INSERT INTO missing_table VALUES (1);'))).toThrow();
    db.exec('ROLLBACK');
    expect(db.prepare('SELECT count(*) n FROM matches').get()?.n).toBe(0);
    expect(db.prepare('SELECT count(*) n FROM seed_batches').get()?.n).toBe(0);
    db.exec(`BEGIN;${sql}COMMIT;`);
    expect(db.prepare('SELECT count(*) n FROM matches').get()?.n).toBe(11);
  } finally { db.close(); }
});
