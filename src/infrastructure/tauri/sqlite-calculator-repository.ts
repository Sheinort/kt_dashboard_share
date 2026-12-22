import { z } from 'zod';
import { calculatorPinSchema, calculatorRecentSchema, calculatorTargetSchema, calculatorWeaponSchema, calculatorWorkspaceSchema } from '../../domain/calculator/validation';
import type { CalculatorPin, CalculatorRecent, CalculatorTarget, CalculatorWeapon, CalculatorWorkspace } from '../../domain/calculator/types';
import type { CalculatorPinRepository, CalculatorRecentRepository, CalculatorRepository, CalculatorTargetRepository, CalculatorWeaponRepository, CalculatorWorkspaceRepository } from '../../repositories/calculator-repository';
import type { DatabaseProvider } from './database';

const workspaceRowSchema = z.object({ schema_version: z.number(), workspace_json: z.string(), pinned_panel_open: z.number(), pinned_panel_width: z.number(), window_json: z.string() });
const pinRowSchema = z.object({ id: z.string(), name: z.string(), position: z.number(), input_json: z.string(), result_json: z.string(), created_at: z.string(), updated_at: z.string() });
const recentRowSchema = z.object({ id: z.string(), fingerprint: z.string(), input_json: z.string(), created_at: z.string() });
const weaponRowSchema = z.object({ id: z.string(), mode: z.enum(['shoot', 'fight']), name: z.string(), name_key: z.string(), profile_json: z.string(), operative_health: z.number().nullable(), created_at: z.string(), updated_at: z.string() });
const targetRowSchema = z.object({ id: z.string(), name: z.string(), name_key: z.string(), target_health: z.number(), profile_json: z.string(), created_at: z.string(), updated_at: z.string() });

const json = (value: unknown): string => JSON.stringify(value);
const now = (): string => new Date().toISOString();
const newId = (): string => typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const normalizeName = (value: string): string => value.trim().toLocaleLowerCase();
function requireAffectedRows(result: { rowsAffected: number }, action: string, id: string): void {
  if (result.rowsAffected !== 1) throw new Error(`Cannot ${action} calculator record "${id}": it no longer exists.`);
}

export class SqliteCalculatorWorkspaceRepository implements CalculatorWorkspaceRepository {
  constructor(private readonly database: DatabaseProvider) {}

  async archiveAndResetWorkspace(): Promise<void> {
    const db = await this.database();
    // Migration 8 archives the complete untouched row in the same statement.
    // A failed archive aborts deletion; no pooled multi-statement transaction.
    await db.execute('DELETE FROM calculator_workspace WHERE singleton = 1');
  }

  async loadWorkspace(): Promise<CalculatorWorkspace | null> {
    const db = await this.database();
    const rows = z.array(workspaceRowSchema).parse(await db.select<unknown>('SELECT schema_version, workspace_json, pinned_panel_open, pinned_panel_width, window_json FROM calculator_workspace WHERE singleton = 1'));
    const row = rows.length ? rows[0] : null;
    if (!row) return null;
    const workspace = calculatorWorkspaceSchema.parse(JSON.parse(row.workspace_json));
    if (workspace.schemaVersion !== row.schema_version || workspace.pinnedPanelOpen !== (row.pinned_panel_open === 1) || workspace.pinnedPanelWidth !== row.pinned_panel_width || JSON.stringify(workspace.window) !== row.window_json) {
      throw new Error('Calculator workspace storage is inconsistent.');
    }
    return workspace;
  }

  async saveWorkspace(workspace: CalculatorWorkspace): Promise<void> {
    const validated = calculatorWorkspaceSchema.parse(workspace);
    const db = await this.database();
    await db.execute(`INSERT INTO calculator_workspace (singleton, schema_version, workspace_json, pinned_panel_open, pinned_panel_width, window_json, updated_at)
      VALUES (1, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(singleton) DO UPDATE SET schema_version=excluded.schema_version, workspace_json=excluded.workspace_json,
        pinned_panel_open=excluded.pinned_panel_open, pinned_panel_width=excluded.pinned_panel_width,
        window_json=excluded.window_json, updated_at=excluded.updated_at`, [validated.schemaVersion, json(validated), validated.pinnedPanelOpen ? 1 : 0, validated.pinnedPanelWidth, json(validated.window), now()]);
  }
}

export class SqliteCalculatorPinRepository implements CalculatorPinRepository {
  constructor(private readonly database: DatabaseProvider) {}

  async list(): Promise<CalculatorPin[]> {
    const db = await this.database();
    const rows = z.array(pinRowSchema).parse(await db.select<unknown>('SELECT id, name, position, input_json, result_json, created_at, updated_at FROM calculator_pins ORDER BY position, id'));
    return rows.map((row) => calculatorPinSchema.parse({ id: row.id, name: row.name, position: row.position, input: JSON.parse(row.input_json), result: JSON.parse(row.result_json), createdAt: row.created_at, updatedAt: row.updated_at }));
  }

  async create(input: Omit<CalculatorPin, 'id' | 'createdAt' | 'updatedAt'>): Promise<CalculatorPin> {
    const timestamp = now();
    const pin = calculatorPinSchema.parse({ ...input, id: newId(), createdAt: timestamp, updatedAt: timestamp });
    const db = await this.database();
    await db.execute('INSERT INTO calculator_pins (id, name, position, input_json, result_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [pin.id, pin.name, pin.position, json(pin.input), json(pin.result), pin.createdAt, pin.updatedAt]);
    return pin;
  }

  async update(input: CalculatorPin): Promise<CalculatorPin> {
    const pin = calculatorPinSchema.parse({ ...input, updatedAt: now() });
    const db = await this.database();
    requireAffectedRows(await db.execute('UPDATE calculator_pins SET name=?, position=?, input_json=?, result_json=?, updated_at=? WHERE id=?', [pin.name, pin.position, json(pin.input), json(pin.result), pin.updatedAt, pin.id]), 'update', pin.id);
    return pin;
  }

  async delete(id: string): Promise<void> {
    const db = await this.database();
    requireAffectedRows(await db.execute('DELETE FROM calculator_pins WHERE id=?', [id]), 'delete', id);
  }

  async reorder(ids: string[]): Promise<void> {
    if (new Set(ids).size !== ids.length || ids.some((id) => !id.trim())) throw new Error('Pin reorder requires unique, non-empty IDs.');
    const db = await this.database();
    if (ids.length === 0) {
      const rows = z.array(z.object({ count: z.number().int().nonnegative() })).length(1).parse(await db.select<unknown>('SELECT COUNT(*) AS count FROM calculator_pins'));
      if (rows[0]!.count !== 0) throw new Error('Pin reorder did not match the complete saved pin list; no order was changed.');
      return;
    }
    const cases = ids.map(() => 'WHEN ? THEN ?').join(' ');
    const placeholders = ids.map(() => '?').join(', ');
    const bindings = ids.flatMap((id, position) => [id, position]);
    const timestamp = now();
    const result = await db.execute(`UPDATE calculator_pins SET position = CASE id ${cases} ELSE position END, updated_at=? WHERE id IN (${placeholders}) AND (SELECT COUNT(*) FROM calculator_pins WHERE id IN (${placeholders}))=? AND (SELECT COUNT(*) FROM calculator_pins)=?`, [...bindings, timestamp, ...ids, ...ids, ids.length, ids.length]);
    if (result.rowsAffected !== ids.length) throw new Error('Pin reorder did not match the complete saved pin list; no order was changed.');
  }
}

export class SqliteCalculatorRecentRepository implements CalculatorRecentRepository {
  constructor(private readonly database: DatabaseProvider) {}

  async list(): Promise<CalculatorRecent[]> {
    const db = await this.database();
    const rows = z.array(recentRowSchema).parse(await db.select<unknown>('SELECT id, fingerprint, input_json, created_at FROM calculator_recent ORDER BY created_at DESC, id DESC LIMIT 10'));
    return rows.map((row) => calculatorRecentSchema.parse({ id: row.id, fingerprint: row.fingerprint, input: JSON.parse(row.input_json), createdAt: row.created_at }));
  }

  async append(input: Omit<CalculatorRecent, 'id' | 'createdAt'>): Promise<CalculatorRecent> {
    const recent = calculatorRecentSchema.parse({ ...input, id: newId(), createdAt: now() });
    const db = await this.database();
    await db.execute('INSERT INTO calculator_recent (id, fingerprint, input_json, created_at) VALUES (?, ?, ?, ?)', [recent.id, recent.fingerprint, json(recent.input), recent.createdAt]);
    return recent;
  }

  async trim(limit: number): Promise<void> {
    if (!Number.isInteger(limit) || limit < 0) throw new Error('Recent limit must be a non-negative integer.');
    const db = await this.database();
    await db.execute('DELETE FROM calculator_recent WHERE id NOT IN (SELECT id FROM calculator_recent ORDER BY created_at DESC, id DESC LIMIT ?)', [limit]);
  }
}

export class SqliteCalculatorWeaponRepository implements CalculatorWeaponRepository {
  constructor(private readonly database: DatabaseProvider) {}

  async list(mode?: CalculatorWeapon['mode']): Promise<CalculatorWeapon[]> {
    const db = await this.database();
    const rows = z.array(weaponRowSchema).parse(await db.select<unknown>(mode ? 'SELECT id, mode, name, name_key, profile_json, operative_health, created_at, updated_at FROM calculator_weapons WHERE mode=? ORDER BY name_key, id' : 'SELECT id, mode, name, name_key, profile_json, operative_health, created_at, updated_at FROM calculator_weapons ORDER BY mode, name_key, id', mode ? [mode] : undefined));
    return rows.map((row) => calculatorWeaponSchema.parse({ id: row.id, mode: row.mode, name: row.name, nameKey: row.name_key, profile: JSON.parse(row.profile_json), operativeHealth: row.operative_health, createdAt: row.created_at, updatedAt: row.updated_at }));
  }

  async create(input: Omit<CalculatorWeapon, 'id' | 'createdAt' | 'updatedAt'>): Promise<CalculatorWeapon> {
    const timestamp = now();
    const weapon = calculatorWeaponSchema.parse({ ...input, name: input.name.trim(), nameKey: normalizeName(input.name), id: newId(), createdAt: timestamp, updatedAt: timestamp });
    const db = await this.database();
    await db.execute('INSERT INTO calculator_weapons (id, mode, name, name_key, profile_json, operative_health, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [weapon.id, weapon.mode, weapon.name, weapon.nameKey, json(weapon.profile), weapon.mode === 'fight' ? weapon.operativeHealth : null, weapon.createdAt, weapon.updatedAt]);
    return weapon;
  }

  async update(input: CalculatorWeapon): Promise<CalculatorWeapon> {
    const weapon = calculatorWeaponSchema.parse({ ...input, name: input.name.trim(), nameKey: normalizeName(input.name), updatedAt: now() });
    const db = await this.database();
    requireAffectedRows(await db.execute('UPDATE calculator_weapons SET mode=?, name=?, name_key=?, profile_json=?, operative_health=?, updated_at=? WHERE id=?', [weapon.mode, weapon.name, weapon.nameKey, json(weapon.profile), weapon.mode === 'fight' ? weapon.operativeHealth : null, weapon.updatedAt, weapon.id]), 'update', weapon.id);
    return weapon;
  }

  async delete(id: string): Promise<void> {
    const db = await this.database();
    requireAffectedRows(await db.execute('DELETE FROM calculator_weapons WHERE id=?', [id]), 'delete', id);
  }
}

export class SqliteCalculatorTargetRepository implements CalculatorTargetRepository {
  constructor(private readonly database: DatabaseProvider) {}

  async list(): Promise<CalculatorTarget[]> {
    const db = await this.database();
    const rows = z.array(targetRowSchema).parse(await db.select<unknown>('SELECT id, name, name_key, target_health, profile_json, created_at, updated_at FROM calculator_targets ORDER BY name_key, id'));
    return rows.map((row) => calculatorTargetSchema.parse({ id: row.id, name: row.name, nameKey: row.name_key, targetHealth: row.target_health, profile: JSON.parse(row.profile_json), createdAt: row.created_at, updatedAt: row.updated_at }));
  }

  async create(input: Omit<CalculatorTarget, 'id' | 'createdAt' | 'updatedAt'>): Promise<CalculatorTarget> {
    const timestamp = now();
    const target = calculatorTargetSchema.parse({ ...input, name: input.name.trim(), nameKey: normalizeName(input.name), id: newId(), createdAt: timestamp, updatedAt: timestamp });
    const db = await this.database();
    await db.execute('INSERT INTO calculator_targets (id, name, name_key, target_health, profile_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [target.id, target.name, target.nameKey, target.targetHealth, json(target.profile), target.createdAt, target.updatedAt]);
    return target;
  }

  async update(input: CalculatorTarget): Promise<CalculatorTarget> {
    const target = calculatorTargetSchema.parse({ ...input, name: input.name.trim(), nameKey: normalizeName(input.name), updatedAt: now() });
    const db = await this.database();
    requireAffectedRows(await db.execute('UPDATE calculator_targets SET name=?, name_key=?, target_health=?, profile_json=?, updated_at=? WHERE id=?', [target.name, target.nameKey, target.targetHealth, json(target.profile), target.updatedAt, target.id]), 'update', target.id);
    return target;
  }

  async delete(id: string): Promise<void> {
    const db = await this.database();
    requireAffectedRows(await db.execute('DELETE FROM calculator_targets WHERE id=?', [id]), 'delete', id);
  }
}

export function createSqliteCalculatorRepository(database: DatabaseProvider): CalculatorRepository {
  return { workspace: new SqliteCalculatorWorkspaceRepository(database), pins: new SqliteCalculatorPinRepository(database), recent: new SqliteCalculatorRecentRepository(database), weapons: new SqliteCalculatorWeaponRepository(database), targets: new SqliteCalculatorTargetRepository(database) };
}
