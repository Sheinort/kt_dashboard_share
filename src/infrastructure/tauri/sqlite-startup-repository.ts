import Database from '@tauri-apps/plugin-sql';
import { z } from 'zod';
import type { StartupRepository, StorageInfo } from '../../repositories/startup-repository';

import { DATABASE_URL } from './database';
import type { SqlReader as SqlConnection } from './database';
export { DATABASE_URL } from './database';
export type { SqlReader as SqlConnection } from './database';

type LoadDatabase = (url: string) => Promise<SqlConnection>;

const storageRowsSchema = z.array(z.object({
  initialized_at: z.iso.datetime(),
  sqlite_version: z.string().min(1),
})).length(1);

export class SqliteStartupRepository implements StartupRepository {
  private connection: Promise<StorageInfo> | undefined;

  constructor(private readonly loadDatabase: LoadDatabase = Database.load) {}

  connect(): Promise<StorageInfo> {
    // React StrictMode may request startup twice; share one initialization.
    this.connection ??= this.open().catch((error: unknown) => {
      this.connection = undefined;
      throw error;
    });
    return this.connection;
  }

  private async open(): Promise<StorageInfo> {
    // The SQL plugin applies registered migrations when the connection loads.
    const database = await this.loadDatabase(DATABASE_URL);
    const rows = storageRowsSchema.parse(await database.select<unknown>(
      `SELECT value AS initialized_at, sqlite_version() AS sqlite_version
       FROM app_metadata WHERE key = $1`,
      ['initialized_at'],
    ));
    const row = rows[0]!;
    return { initializedAt: row.initialized_at, sqliteVersion: row.sqlite_version };
  }
}
