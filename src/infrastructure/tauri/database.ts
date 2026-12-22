import Database from '@tauri-apps/plugin-sql';
import { z } from 'zod';
import { performanceMark, performanceMeasure } from '../performance';

export const DATABASE_URL = 'sqlite:kill-team.db';
export interface SqlReader {
  select<T>(query: string, bindValues?: unknown[]): Promise<T>;
}
export interface SqlDatabase extends SqlReader {
  execute(query: string, bindValues?: unknown[]): Promise<{ rowsAffected: number }>;
}
export type DatabaseProvider = () => Promise<SqlDatabase>;

/** All repositories share one plugin load/pool; never issue BEGIN via pooled calls. */
export function createDatabaseProvider(
  load: (url: string) => Promise<SqlDatabase> = Database.load,
): DatabaseProvider {
  let pending: Promise<SqlDatabase> | undefined;
  return () => pending ??= (async () => {
    performanceMark('database-load-start');
    const database = await load(DATABASE_URL);
    // sqlx enables foreign_keys on each SQLite connection by default. Fail closed
    // if the driver configuration changes; PRAGMA ON on one pooled call is unsafe.
    const flags = z.array(z.object({ foreign_keys: z.literal(1) })).length(1);
    flags.parse(await database.select<unknown>('PRAGMA foreign_keys'));
    performanceMark('database-ready');
    performanceMeasure('database-load', 'database-load-start', 'database-ready');
    return database;
  })().catch((error: unknown) => { performanceMark('database-load-error'); pending = undefined; throw error; });
}
