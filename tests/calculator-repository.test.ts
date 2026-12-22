import { describe, expect, it } from 'vitest';
import { createDefaultShootTarget, createDefaultWorkspace } from '../src/domain/calculator/defaults';
import { SqliteCalculatorPinRepository, SqliteCalculatorTargetRepository, SqliteCalculatorWorkspaceRepository, SqliteCalculatorWeaponRepository } from '../src/infrastructure/tauri/sqlite-calculator-repository';
import type { SqlDatabase } from '../src/infrastructure/tauri/database';
import { createDesktopRepositories } from '../src/infrastructure/tauri/repositories';

class FakeDatabase implements SqlDatabase {
  selected: unknown = [];
  executions: Array<{ query: string; values?: unknown[] }> = [];
  rowsAffected = 1;
  async select<T>(_query: string, _values?: unknown[]): Promise<T> { return this.selected as T; }
  async execute(query: string, values?: unknown[]): Promise<{ rowsAffected: number }> { this.executions.push({ query, values }); return { rowsAffected: this.rowsAffected }; }
}

describe('calculator SQLite repositories', () => {
  it('round-trips a validated workspace snapshot and uses a single upsert', async () => {
    const database = new FakeDatabase();
    const repository = new SqliteCalculatorWorkspaceRepository(async () => database);
    const workspace = createDefaultWorkspace();
    await repository.saveWorkspace(workspace);
    expect(database.executions).toHaveLength(1);
    expect(database.executions[0]?.query).toContain('ON CONFLICT(singleton) DO UPDATE');
    const values = database.executions[0]?.values ?? [];
    database.selected = [{ schema_version: 1, workspace_json: values[1], pinned_panel_open: 1, pinned_panel_width: 248, window_json: values[4] }];
    await expect(repository.loadWorkspace()).resolves.toEqual(workspace);
  });

  it('rejects inconsistent or corrupt stored workspace JSON', async () => {
    const database = new FakeDatabase();
    const repository = new SqliteCalculatorWorkspaceRepository(async () => database);
    database.selected = [{ schema_version: 1, workspace_json: '{"not":"a workspace"}', pinned_panel_open: 1, pinned_panel_width: 248, window_json: '{}' }];
    await expect(repository.loadWorkspace()).rejects.toThrow();
  });

  it('normalizes weapon names before enforcing the catalog contract', async () => {
    const database = new FakeDatabase();
    const repository = new SqliteCalculatorWeaponRepository(async () => database);
    const weapon = await repository.create({ mode: 'fight', name: '  Power Fist  ', nameKey: 'ignored', profile: createDefaultWorkspace().tabs[0]!.fight.fights[0]!.fighter, operativeHealth: 8 });
    expect(weapon.nameKey).toBe('power fist');
    expect(database.executions[0]?.values?.[3]).toBe('power fist');
  });

  it('round-trips a non-default melee operative wounds value', async () => {
    const database = new FakeDatabase();
    const repository = new SqliteCalculatorWeaponRepository(async () => database);
    const created = await repository.create({ mode: 'fight', name: 'Power Fist', nameKey: 'power fist', profile: createDefaultWorkspace().tabs[0]!.fight.fights[0]!.fighter, operativeHealth: 13 });
    expect(created.operativeHealth).toBe(13);
    expect(database.executions[0]?.values?.[5]).toBe(13);
    database.selected = [{ id: created.id, mode: created.mode, name: created.name, name_key: created.nameKey, profile_json: JSON.stringify(created.profile), operative_health: created.operativeHealth, created_at: created.createdAt, updated_at: created.updatedAt }];
    await expect(repository.list('fight')).resolves.toEqual([created]);
  });

  it('normalizes and persists reusable target profiles', async () => {
    const database = new FakeDatabase();
    const repository = new SqliteCalculatorTargetRepository(async () => database);
    const target = await repository.create({ name: '  Heavy Intercessor  ', nameKey: 'ignored', targetHealth: 18, profile: { ...createDefaultShootTarget(), targetName: 'Heavy Intercessor' } });
    expect(target.nameKey).toBe('heavy intercessor');
    expect(database.executions[0]?.values?.[2]).toBe('heavy intercessor');
    expect(database.executions[0]?.values?.[3]).toBe(18);
  });

  it('rejects updates and deletes that affected no saved calculator record', async () => {
    const database = new FakeDatabase();
    database.rowsAffected = 0;
    const weaponRepository = new SqliteCalculatorWeaponRepository(async () => database);
    const weapon = await weaponRepository.create({ mode: 'fight', name: 'Power Fist', nameKey: 'power fist', profile: createDefaultWorkspace().tabs[0]!.fight.fights[0]!.fighter, operativeHealth: 8 });
    await expect(weaponRepository.update(weapon)).rejects.toThrow(/no longer exists/i);
    const targetRepository = new SqliteCalculatorTargetRepository(async () => database);
    await expect(targetRepository.delete('missing-target')).rejects.toThrow(/no longer exists/i);
  });

  it('reorders pins with one guarded statement and rejects incomplete ID sets', async () => {
    const database = new FakeDatabase();
    database.rowsAffected = 2;
    const repository = new SqliteCalculatorPinRepository(async () => database);
    await repository.reorder(['pin-a', 'pin-b']);
    expect(database.executions).toHaveLength(1);
    expect(database.executions[0]?.query).toContain('UPDATE calculator_pins SET position = CASE id');
    expect(database.executions[0]?.query).toContain('(SELECT COUNT(*) FROM calculator_pins)=?');
    expect(database.executions[0]?.query).toContain('SELECT COUNT(*) FROM calculator_pins WHERE id IN');
    await expect(repository.reorder(['pin-a', 'pin-a'])).rejects.toThrow(/unique/i);

    database.executions = [];
    database.rowsAffected = 1;
    await expect(repository.reorder(['pin-a', 'pin-b'])).rejects.toThrow(/complete saved pin list/i);
    expect(database.executions).toHaveLength(1);

    database.selected = [{ count: 1 }];
    await expect(repository.reorder([])).rejects.toThrow(/complete saved pin list/i);
  });

  it('uses the supplied database provider for both dashboard and calculator repositories', async () => {
    const database = new FakeDatabase();
    let providerCalls = 0;
    const repositories = createDesktopRepositories(async () => { providerCalls += 1; return database; });
    // Lookup listing imports the user-editable options file through the native bridge; this test only verifies shared database-provider wiring.
    await repositories.matches.list();
    await repositories.calculator.pins.list();
    expect(providerCalls).toBe(2);
    expect(database.executions).toHaveLength(0);
  });
});
