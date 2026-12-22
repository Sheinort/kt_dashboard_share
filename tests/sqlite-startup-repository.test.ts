import { mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SQLInputValue } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DATABASE_URL, SqliteStartupRepository } from '../src/infrastructure/tauri/sqlite-startup-repository';
import type { SqlConnection } from '../src/infrastructure/tauri/sqlite-startup-repository';

const migration = readFileSync(new URL('../src-tauri/migrations/0001_app_metadata.sql', import.meta.url), 'utf8');
const databases: DatabaseSync[] = [];
const directories: string[] = [];

function openDatabase(path = ':memory:') {
  const database = new DatabaseSync(path);
  databases.push(database);
  return database;
}

function connection(database: DatabaseSync): SqlConnection {
  return {
    async select<T>(query: string, values: unknown[] = []): Promise<T> {
      // sqlx binds $1 positionally; node:sqlite requires named bindings for $1.
      const bindings = Object.fromEntries(values.map((value, index) => [
        `$${index + 1}`, value as SQLInputValue,
      ]));
      return database.prepare(query).all(bindings) as T;
    },
  };
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close();
  for (const directory of directories.splice(0)) {
    unlinkSync(join(directory, 'test.db'));
    rmdirSync(directory);
  }
});

describe('SQLite startup', () => {
  it('reads migration metadata from a real database and preserves it after reopening', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'kill-team-startup-test-'));
    directories.push(directory);
    const path = join(directory, 'test.db');
    const database = openDatabase(path);
    database.exec(migration);
    const info = await new SqliteStartupRepository(async () => connection(database)).connect();

    expect(Date.parse(info.initializedAt)).not.toBeNaN();
    expect(info.sqliteVersion).toMatch(/^\d+\.\d+\.\d+$/);
    database.close();
    databases.pop();

    const reopened = openDatabase(path);
    const restored = await new SqliteStartupRepository(async () => connection(reopened)).connect();
    expect(restored).toEqual(info);
  });

  it('shares concurrent startup requests without loading the database twice', async () => {
    const database = openDatabase();
    database.exec(migration);
    const load = vi.fn(async () => connection(database));
    const repository = new SqliteStartupRepository(load);
    const [first, second] = await Promise.all([repository.connect(), repository.connect()]);
    expect(first).toEqual(second);
    expect(load).toHaveBeenCalledExactlyOnceWith(DATABASE_URL);
  });

  it('allows retry after a failed database load', async () => {
    const database = openDatabase();
    database.exec(migration);
    const load = vi.fn(async () => connection(database))
      .mockRejectedValueOnce(new Error('Database unavailable'));
    const repository = new SqliteStartupRepository(load);
    await expect(repository.connect()).rejects.toThrow('Database unavailable');
    await expect(repository.connect()).resolves.toHaveProperty('initializedAt');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('rejects missing initialization metadata instead of reporting storage ready', async () => {
    const database = openDatabase();
    database.exec(migration);
    database.exec("DELETE FROM app_metadata WHERE key = 'initialized_at'");
    const repository = new SqliteStartupRepository(async () => connection(database));
    await expect(repository.connect()).rejects.toThrow();
  });
});
