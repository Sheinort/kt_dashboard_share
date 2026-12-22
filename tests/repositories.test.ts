import { DatabaseSync } from 'node:sqlite';
import type { SQLInputValue } from 'node:sqlite';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDatabaseProvider } from '../src/infrastructure/tauri/database';
import type { SqlDatabase } from '../src/infrastructure/tauri/database';
import { SqliteMatchRepository } from '../src/infrastructure/tauri/sqlite-match-repository';
import { SqliteLookupRepository } from '../src/infrastructure/tauri/sqlite-lookup-repository';
import { MatchNotFoundError } from '../src/repositories/match-repository';
import { sortMatchHistory } from '../src/domain/match';
import type { MatchInput } from '../src/domain/match';
import { lookupNameKey } from '../src/domain/lookups';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const migration1 = read('../src-tauri/migrations/0001_app_metadata.sql');
const migration2 = read('../src-tauri/migrations/0002_matches_and_lookups.sql');
const fixtures = read('./fixtures/lookups.sql');
const fixtureOptions = `
[teams]
Sanctifiers
Pathfinders
Spectre Squad
[tacops]
Retrieval
[critops]
Loot
[maps]
Volkus
ITD
[primary]
Crit Op
Kill Op
Tac Op
`;
const opened = new Set<DatabaseSync>();
const temporaryDirectories: string[] = [];

function connect(path = ':memory:') {
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true });
  opened.add(db);
  return db;
}
function adapter(db: DatabaseSync): SqlDatabase {
  const bindings = (values: unknown[]) => Object.fromEntries(values.map((v, i) => [`$${i + 1}`, v as SQLInputValue]));
  return {
    async select<T>(sql: string, values: unknown[] = []) { return db.prepare(sql).all(bindings(values)) as T; },
    async execute(sql: string, values: unknown[] = []) {
      return { rowsAffected: Number(db.prepare(sql).run(bindings(values)).changes) };
    },
  };
}
function setup(readOptions: () => Promise<unknown> = async () => ({ path: 'test options', contents: fixtureOptions })) {
  const db = connect();
  db.exec(migration1 + migration2 + fixtures);
  const provider = createDatabaseProvider(async () => adapter(db));
  return { db, matches: new SqliteMatchRepository(provider), lookups: new SqliteLookupRepository(provider, readOptions) };
}
const input: MatchInput = {
  matchDate: null, yourTeamId: 'team-sanctifiers', opponentTeamId: 'team-pathfinders',
  opponentName: null, mapId: 'map-volkus', critOpId: 'crit-loot', tacOpId: 'tac-retrieval',
  critOpScore: 2, tacOpScore: 6, killOpScore: 5, opponentScore: 15,
  primaryCategory: 'tacOp', notes: '',
};

afterEach(() => {
  for (const db of opened) db.close();
  opened.clear();
  for (const directory of temporaryDirectories.splice(0)) {
    unlinkSync(join(directory, 'test.db'));
    rmdirSync(directory);
  }
});

describe('Match repository on real SQLite', () => {
  it('creates, reads, edits, and deletes a game with recalculated results', async () => {
    const { matches } = setup();
    expect(await matches.list()).toEqual([]);
    const created = await matches.create(input);
    expect(created.calculated).toEqual({ yourScore: 16, primaryScore: 3, margin: 1, result: 'WIN' });
    expect(await matches.get(created.id)).toEqual(created);
    expect(created.matchDate).toBeNull();
    const updated = await matches.update(created.id, { ...input, opponentScore: 16, notes: 'First line\nSecond line', opponentName: 'Alex', matchDate: '2026-09-11' });
    expect(updated).toMatchObject({ createdAt: created.createdAt, notes: 'First line\nSecond line', opponentName: 'Alex', matchDate: '2026-09-11', calculated: { result: 'DRAW', margin: 0 } });
    expect(updated.updatedAt >= created.updatedAt).toBe(true);
    const loss = await matches.update(created.id, { ...input, opponentScore: 21 });
    expect(loss.calculated).toMatchObject({ result: 'LOSS', margin: -5 });
    expect(await matches.delete(created.id)).toBe(true);
    expect(await matches.get(created.id)).toBeNull();
    expect(await matches.delete(created.id)).toBe(false);
    await expect(matches.update(created.id, input)).rejects.toBeInstanceOf(MatchNotFoundError);
  });

  it('parameterizes names, notes, and identifiers instead of executing them', async () => {
    const { matches } = setup();
    const notes = "O'Brien'); DROP TABLE matches; --\n漢字 🛡️";
    const match = await matches.create({ ...input, notes, opponentName: "D'Angelo" });
    expect((await matches.get(match.id))?.notes).toBe(notes);
    expect(await matches.get("' OR 1=1 --")).toBeNull();
    expect(await matches.delete("' OR 1=1 --")).toBe(false);
    expect(await matches.list()).toHaveLength(1);
  });

  it.each([
    { critOpScore: 7 }, { tacOpScore: 0.5 }, { killOpScore: -1 }, { opponentScore: 22 },
    { matchDate: '2026-02-29' }, { yourTeamId: '' },
  ])('rejects invalid inputs before writing: %j', async (invalid) => {
    const { matches } = setup();
    await expect(matches.create({ ...input, ...invalid })).rejects.toThrow();
    expect(await matches.list()).toHaveLength(0);
  });

  it.each([
    { yourTeamId: 'map-volkus' }, { opponentTeamId: 'missing' }, { mapId: 'team-sanctifiers' },
    { critOpId: 'tac-retrieval' }, { tacOpId: 'crit-loot' }, { tacOpId: 'tac-legacy' },
  ])('enforces lookup kinds, existence, and active choices: %j', async (invalid) => {
    const { matches } = setup();
    await expect(matches.create({ ...input, ...invalid })).rejects.toThrow();
    const existing = await matches.create(input);
    await expect(matches.update(existing.id, { ...input, ...invalid })).rejects.toThrow();
    expect(await matches.get(existing.id)).toEqual(existing);
  });

  it('retains retired references on historical edits but refuses new selections', async () => {
    const { db, matches, lookups } = setup();
    const created = await matches.create(input);
    db.exec("UPDATE lookup_values SET active=0 WHERE id='team-sanctifiers'");
    expect((await lookups.list('team')).map(({ id }) => id)).not.toContain('team-sanctifiers');
    expect(await lookups.get('team-sanctifiers')).toMatchObject({ active: false });
    await expect(matches.update(created.id, { ...input, notes: 'Retained historical team' })).resolves.toMatchObject({ notes: 'Retained historical team' });
    await expect(matches.create(input)).rejects.toThrow(/active team/);
    const replacement = await matches.update(created.id, { ...input, yourTeamId: 'team-spectre' });
    await expect(matches.update(replacement.id, input)).rejects.toThrow(/active team/);
    expect(() => db.exec("DELETE FROM lookup_values WHERE id='map-volkus'")).toThrow(/FOREIGN KEY/);
  });

  it('matches the domain history ordering without altering unknown dates', async () => {
    const { db, matches } = setup();
    const entries = [
      ['a', null, '2026-09-10T10:00:00.000Z'], ['b', null, '2026-09-10T10:00:00.000Z'],
      ['c', '2026-09-01', '2026-09-30T10:00:00.000Z'], ['d', '2026-09-11', '2026-09-09T10:00:00.000Z'],
    ];
    for (const [id, date, timestamp] of entries) {
      db.prepare(`INSERT INTO matches (id,match_date,created_at,updated_at,your_team_id,opponent_team_id,map_id,crit_op_id,tac_op_id,primary_category,crit_op_score,tac_op_score,kill_op_score,opponent_score)
        VALUES (?,?,?,?,'team-sanctifiers','team-pathfinders','map-volkus','crit-loot','tac-retrieval','tacOp',2,6,5,15)`)
        .run(id!, date!, timestamp!, timestamp!);
    }
    const list = await matches.list();
    expect(list.map(({ id }) => id)).toEqual(['d', 'a', 'b', 'c']);
    expect(sortMatchHistory(list).map(({ id }) => id)).toEqual(list.map(({ id }) => id));
    expect(list.find(({ id }) => id === 'a')?.matchDate).toBeNull();
  });

  it('persists notes and optional fields across a file close/reopen', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'kill-team-repository-test-'));
    temporaryDirectories.push(directory);
    const path = join(directory, 'test.db');
    const db = connect(path);
    db.exec(migration1 + migration2 + fixtures);
    const first = new SqliteMatchRepository(createDatabaseProvider(async () => adapter(db)));
    const created = await first.create({ ...input, opponentName: 'Sam', notes: 'Keep this\nAfter restart' });
    db.close(); opened.delete(db);
    const reopened = connect(path);
    const second = new SqliteMatchRepository(createDatabaseProvider(async () => adapter(reopened)));
    expect(await second.get(created.id)).toEqual(created);
  });

  it('preserves original source audit through edits, renames, and deletion', async () => {
    const { db, matches } = setup();
    const created = await matches.create(input);
    expect(await matches.getSource(created.id)).toBeNull();
    db.exec("INSERT INTO seed_batches (id,source_label) VALUES ('test-seed','Match History')");
    const original = { yourTeam: 'Spect Squad', map: 'Volkuz', tacOp: 'Retrival' };
    db.prepare('INSERT INTO match_sources VALUES (?,?,?,?)').run('test-seed', 2, created.id, JSON.stringify(original));
    await matches.update(created.id, { ...input, notes: 'edited' });
    db.exec("UPDATE lookup_values SET name='Volkus revised',name_key='volkus revised' WHERE id='map-volkus'");
    expect(await matches.getSource(created.id)).toEqual({ seedBatchId: 'test-seed', sourceRow: 2, originalValues: original });
    expect(() => db.exec("UPDATE match_sources SET original_values='{}'")).toThrow(/audit/);
    await matches.delete(created.id);
    const row = db.prepare('SELECT match_id,original_values FROM match_sources').get();
    expect(row?.match_id).toBeNull();
    expect(JSON.parse(String(row?.original_values))).toEqual(original);
    expect(() => db.prepare('INSERT INTO match_sources VALUES (?,?,?,?)').run('test-seed', 2, null, '{}')).toThrow(/UNIQUE/);
  });
});

describe('Lookup repository and database constraints', () => {
  it('imports user-file options idempotently and coalesces concurrent reads', async () => {
    const contents = fixtureOptions.replace('Spectre Squad\n', "Spectre Squad\nBattleclade\nO'Brien's Raiders\n");
    const readOptions = vi.fn(async () => ({ path: 'kill-team-options.txt', contents }));
    const { db, lookups } = setup(readOptions);
    const [teams, maps] = await Promise.all([lookups.list('team'), lookups.list('map')]);
    expect(readOptions).toHaveBeenCalledTimes(1);
    expect(teams.map(({ name }) => name)).toContain('Battleclade');
    expect(await lookups.resolve('team', "O'Brien's Raiders")).toMatchObject({ id: 'team-o-brien-s-raiders', active: true, isOfficial: true });
    expect(db.prepare("SELECT count(*) AS count FROM lookup_values WHERE kind='team' AND name_key='battleclade'").get()?.count).toBe(1);
    expect(maps.map(({ name }) => name)).toEqual(['ITD', 'Volkus']);
    expect(await lookups.resolve('tacOp', 'Surveillance')).toMatchObject({ active: false });
    expect(readOptions).toHaveBeenCalledTimes(3);
  });

  it('surfaces malformed option files and imports nothing until they are fixed', async () => {
    let contents = fixtureOptions.replace('[teams]', '[unknown]');
    const { db, lookups } = setup(async () => ({ path: 'broken/kill-team-options.txt', contents }));
    await expect(lookups.list('team')).rejects.toThrow(/broken\/kill-team-options\.txt: Line 2: unknown lookup section/);
    expect(db.prepare("SELECT count(*) AS count FROM lookup_values WHERE id='team-battleclade'").get()?.count).toBe(0);
    contents = fixtureOptions.replace('Spectre Squad\n', 'Spectre Squad\nBattleclade\n');
    await expect(lookups.list('team')).resolves.toEqual(expect.arrayContaining([expect.objectContaining({ id: 'team-battleclade', active: true })]));
  });

  it('resolves exact canonical names and aliases, reports unknown values, and includes legacy status', async () => {
    const { lookups } = setup();
    expect(await lookups.resolve('team', '  SPECT   SQUAD ')).toMatchObject({ id: 'team-spectre', name: 'Spectre Squad' });
    expect(await lookups.resolve('team', 'Ｓｐｅｃｔｒｅ Squad')).toMatchObject({ id: 'team-spectre' });
    expect(await lookups.resolve('map', 'Volkuz')).toMatchObject({ name: 'Volkus' });
    expect(await lookups.resolve('tacOp', 'Retrival')).toMatchObject({ name: 'Retrieval' });
    expect(await lookups.resolve('tacOp', 'Surveillance')).toMatchObject({ active: false });
    expect(await lookups.resolve('critOp', 'Retrival')).toBeNull();
    expect(await lookups.resolve('team', 'Spectr Squad')).toBeNull();
    expect((await lookups.list('tacOp')).map(({ name }) => name)).toEqual(['Retrieval']);
    expect(await lookups.list('tacOp', true)).toHaveLength(2);
    expect(await lookups.list('primary')).toHaveLength(3);
    expect(lookupNameKey(' Ｓｐｅｃｔ   Squad ')).toBe('spect squad');
  });

  it('prevents duplicate names, ambiguous aliases, mismatched kinds, and changing lookup identity', () => {
    const { db } = setup();
    expect(() => db.exec("INSERT INTO lookup_values(id,kind,name,name_key) VALUES ('duplicate','team','Sanctifiers','sanctifiers')")).toThrow(/UNIQUE/);
    expect(() => db.exec("INSERT INTO lookup_aliases VALUES ('team','Sanctifiers','sanctifiers','team-spectre')")).toThrow(/conflicts/);
    expect(() => db.exec("INSERT INTO lookup_aliases VALUES ('map','Wrong','wrong','team-spectre')")).toThrow(/FOREIGN KEY/);
    expect(() => db.exec("INSERT INTO lookup_values(id,kind,name,name_key) VALUES ('duplicate','team','Spect Squad','spect squad')")).toThrow(/conflicts/);
    expect(() => db.exec("UPDATE lookup_values SET kind='map' WHERE id='team-spectre'")).toThrow(/cannot change/);
  });

  it.each([
    'crit_op_score=7', 'tac_op_score=1.5', 'kill_op_score=-1', 'opponent_score=22',
    "match_date='2026-02-29'", "match_date='bad'", "created_at='bad'", "updated_at='bad'",
  ])('enforces constraints even for raw SQL: %s', async (assignment) => {
    const { db, matches } = setup();
    await matches.create(input);
    expect(() => db.exec(`UPDATE matches SET ${assignment}`)).toThrow();
  });

  it('upgrades an existing v1 database without overwriting metadata', () => {
    const db = connect();
    db.exec(migration1);
    const before = db.prepare('SELECT * FROM app_metadata').all();
    db.exec(migration2);
    expect(db.prepare('SELECT * FROM app_metadata').all()).toEqual(before);
    expect(db.prepare('SELECT COUNT(*) AS total FROM matches').get()?.total).toBe(0);
  });
});

describe('Shared database provider', () => {
  it('loads once for concurrent callers and retries a failed connection', async () => {
    const db = connect();
    const load = vi.fn(async () => adapter(db)).mockRejectedValueOnce(new Error('locked'));
    const provider = createDatabaseProvider(load);
    await expect(provider()).rejects.toThrow('locked');
    const [first, second] = await Promise.all([provider(), provider()]);
    expect(first).toBe(second);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it('refuses a database connection with disabled foreign keys', async () => {
    const db = connect();
    db.exec('PRAGMA foreign_keys=OFF');
    await expect(createDatabaseProvider(async () => adapter(db))()).rejects.toThrow();
  });
});
