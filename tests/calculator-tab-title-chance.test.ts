import { describe, expect, it } from 'vitest';
import { createDefaultCalculatorTab, createDefaultWorkspace } from '../src/domain/calculator/defaults';
import { SqliteCalculatorWorkspaceRepository } from '../src/infrastructure/tauri/sqlite-calculator-repository';
import { calculatorTabSchema } from '../src/domain/calculator/validation';
import { calculatorInputKey } from '../src/domain/calculator/input-key';
import { rememberTabChance, savedTabChance } from '../src/domain/calculator/tab-title-chance';

describe('persisted tab title percentages', () => {
  it('retains edited Shoot and Fight percentages through the desktop repository save/load path', async () => {
    const workspace = createDefaultWorkspace();
    const shoot = workspace.tabs[0]!;
    shoot.shoot.attacks[0]!.target.rules = [{ id: 'reduceDamage', parameters: { roll: 4, threshold: 3 }, mode: 'all' }];
    workspace.tabs[0] = rememberTabChance(shoot, 'shoot', calculatorInputKey(shoot), 0.42);
    const fight = createDefaultCalculatorTab('fight'); fight.mode = 'fight';
    fight.fight.fights[0]!.retaliator.rules = [{ id: 'reduceDamage', parameters: { roll: 4, threshold: 3 }, mode: 'all' }];
    workspace.tabs.push(rememberTabChance(fight, 'fight', calculatorInputKey(fight), 0.17));
    let rows: unknown[] = [];
    const repository = new SqliteCalculatorWorkspaceRepository(async () => ({
      select: async <T,>() => rows as T,
      execute: async (_query: string, values?: unknown[]) => {
        const [schema_version, workspace_json, pinned_panel_open, pinned_panel_width, window_json] = values!;
        rows = [{ schema_version, workspace_json, pinned_panel_open, pinned_panel_width, window_json }];
        return { rowsAffected: 1 };
      },
    }));
    await repository.saveWorkspace(workspace);
    const loaded = await repository.loadWorkspace();
    expect(loaded!.tabs.map(savedTabChance)).toEqual([0.42, 0.17]);
  });
  it('restores percentages when edited rule property order changes during storage validation', () => {
    const tab = createDefaultCalculatorTab('edited');
    tab.shoot.attacks[0]!.target.rules = [{ id: 'reduceDamage', parameters: { roll: 4, threshold: 3 }, mode: 'all' }];
    const saved = rememberTabChance(tab, 'shoot', calculatorInputKey(tab), 0.42);
    const loaded = calculatorTabSchema.parse(JSON.parse(JSON.stringify(saved)));
    expect(savedTabChance(loaded)).toBe(0.42);
  });
  it('restores percentages from older insertion-order keys without accepting changed inputs', () => {
    const tab = createDefaultCalculatorTab('old-key');
    tab.shoot.attacks[0]!.target.rules = [{ id: 'reduceDamage', parameters: { roll: 4, threshold: 3 }, mode: 'all' }];
    const inputKey = `shoot:${JSON.stringify(tab.shoot, (key, value) => key === 'weaponName' || key === 'targetName' ? undefined : key === 'attacks' ? value.map(({ id: _id, ...attack }: { id: string }) => attack) : value)}`;
    tab.titleChances = { shoot: { inputKey, probability: 0.42 } };
    const loaded = calculatorTabSchema.parse(JSON.parse(JSON.stringify(tab)));
    expect(savedTabChance(loaded)).toBe(0.42);
    loaded.shoot.attacks[0]!.target.rules[0]!.parameters!.roll = 5;
    expect(savedTabChance(loaded)).toBeUndefined();
    loaded.titleChances!.shoot!.inputKey = 'shoot:invalid';
    expect(savedTabChance(loaded)).toBeUndefined();
  });
  it.each(['shoot', 'fight'] as const)('restores a %s percentage after saving and loading', mode => {
    const tab = createDefaultCalculatorTab('chance'); tab.mode = mode;
    const saved = rememberTabChance(tab, mode, calculatorInputKey(tab), 0.42);
    const loaded = calculatorTabSchema.parse(JSON.parse(JSON.stringify(saved)));
    expect(savedTabChance(loaded)).toBe(0.42);
    expect(rememberTabChance(loaded, mode, calculatorInputKey(loaded), 0.42)).toBe(loaded);
    loaded.name = 'Custom title'; loaded.shoot.attacks[0]!.attacker.weaponName = 'New name';
    expect(savedTabChance(loaded)).toBe(0.42);
    if (mode === 'shoot') loaded.shoot.targetHealth += 1;
    else loaded.fight.fighterHealth += 1;
    expect(savedTabChance(loaded)).toBeUndefined();
  });
  it('preserves zero, keeps separate mode snapshots, and rejects stale completions', () => {
    let tab = createDefaultCalculatorTab('zero');
    const key = calculatorInputKey(tab);
    tab = rememberTabChance(tab, 'shoot', key, 0);
    expect(savedTabChance(tab)).toBe(0);
    tab.mode = 'fight';
    expect(savedTabChance(tab)).toBeUndefined();
    expect(rememberTabChance(tab, 'shoot', key, 1)).toBe(tab);
    tab = rememberTabChance(tab, 'fight', calculatorInputKey(tab), 1);
    expect(savedTabChance(tab)).toBe(1);
    tab.mode = 'shoot'; expect(savedTabChance(tab)).toBe(0);
    expect(rememberTabChance(tab, 'shoot', 'stale-key', 0.5)).toBe(tab);
  });
});
