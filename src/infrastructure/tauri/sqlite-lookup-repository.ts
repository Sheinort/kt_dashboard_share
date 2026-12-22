import { invoke } from '@tauri-apps/api/core';
import { z } from 'zod';
import { lookupKindSchema, lookupNameKey, lookupValueSchema } from '../../domain/lookups';
import { parseLookupOptions } from '../../domain/lookup-options';
import type { LookupKind, LookupValue } from '../../domain/lookups';
import type { LookupRepository } from '../../repositories/lookup-repository';
import type { DatabaseProvider } from './database';

const rowSchema = lookupValueSchema.extend({
  active: z.union([z.literal(0), z.literal(1)]).transform(Boolean),
  isOfficial: z.union([z.literal(0), z.literal(1)]).transform(Boolean),
});
const lookupOptionsFileSchema = z.object({ path: z.string().min(1), contents: z.string() });
const columns = 'v.id, v.kind, v.name, v.active, v.is_official AS isOfficial';
const optionsPerInsert = 180; // Five bound values per option stays below SQLite's 999-variable floor.

export class SqliteLookupRepository implements LookupRepository {
  private pendingImport: Promise<void> | undefined;

  constructor(
    private readonly database: DatabaseProvider,
    private readonly readOptions: () => Promise<unknown> = () => invoke('read_lookup_options'),
  ) {}

  private async importOptions(): Promise<void> {
    const file = lookupOptionsFileSchema.parse(await this.readOptions());
    let options;
    try { options = parseLookupOptions(file.contents); }
    catch (error) {
      throw new Error(`${file.path}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const database = await this.database();
    for (let offset = 0; offset < options.length; offset += optionsPerInsert) {
      const batch = options.slice(offset, offset + optionsPerInsert);
      const parameters: unknown[] = [];
      const values = batch.map((option) => {
        const first = parameters.length + 1;
        parameters.push(option.id, option.kind, option.name, option.nameKey, Number(option.isOfficial));
        return `($${first}, $${first + 1}, $${first + 2}, $${first + 3}, 1, $${first + 4})`;
      });
      try {
        await database.execute(`INSERT INTO lookup_values (id, kind, name, name_key, active, is_official)
          VALUES ${values.join(', ')} ON CONFLICT (kind, name_key) DO NOTHING`, parameters);
      } catch (error) {
        throw new Error(`${file.path}: could not import lookup options: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  private async ensureOptionsImported(): Promise<void> {
    const pending = this.pendingImport ??= this.importOptions();
    try { await pending; }
    finally { if (this.pendingImport === pending) this.pendingImport = undefined; }
  }

  async list(kind: LookupKind, includeInactive = false): Promise<LookupValue[]> {
    lookupKindSchema.parse(kind);
    await this.ensureOptionsImported();
    const database = await this.database();
    return z.array(rowSchema).parse(await database.select<unknown>(`SELECT ${columns} FROM lookup_values v
      WHERE v.kind=$1 AND ($2=1 OR v.active=1) ORDER BY v.name_key, v.id`, [kind, includeInactive ? 1 : 0]));
  }

  async get(id: string): Promise<LookupValue | null> {
    await this.ensureOptionsImported();
    const database = await this.database();
    return z.array(rowSchema).parse(await database.select<unknown>(`SELECT ${columns} FROM lookup_values v WHERE v.id=$1`, [id]))[0] ?? null;
  }

  async resolve(kind: LookupKind, sourceName: string): Promise<LookupValue | null> {
    lookupKindSchema.parse(kind);
    await this.ensureOptionsImported();
    const database = await this.database();
    const key = lookupNameKey(sourceName);
    const rows = z.array(rowSchema).parse(await database.select<unknown>(`SELECT DISTINCT ${columns}
      FROM lookup_values v LEFT JOIN lookup_aliases a ON a.canonical_id=v.id AND a.kind=v.kind
      WHERE v.kind=$1 AND (v.name_key=$2 OR a.alias_key=$2)`, [kind, key]));
    if (rows.length > 1) throw new Error(`Ambiguous ${kind} name: ${sourceName}`);
    return rows[0] ?? null;
  }
}
