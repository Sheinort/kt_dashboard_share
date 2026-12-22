import { describe, expect, it } from 'vitest';
import { createDefaultCalculatorTab } from '../src/domain/calculator/defaults';
import { calculatorTabSchema, rerollStateSchema } from '../src/domain/calculator/validation';
import { toReferenceRequest } from '../src/domain/calculator/reference-adapter';
import { calculateCalculatorRequest, clearCalculatorWorkerCache } from '../src/workers/calculator.worker';
import { runRustCalculator } from '../scripts/rust-calculator-service';
import { generateDiceDistribution } from '../src/domain/calculator/legacy/dice-distribution';
import { weaponDisplayName } from '../src/domain/calculator/profile-identity';
import { formatRerollDetails } from '../src/app/calculator-preset-formatting';

describe('Crit Fish Relentless', () => {
  it('loads older reroll states as disabled and preserves saved selection', () => {
    expect(rerollStateSchema.parse({ balanced: false, ceaseless: false, relentless: false, basic: 0 }).critFishRelentless).toBe(false);
    const tab = createDefaultCalculatorTab('fish-save');
    tab.shoot.attacks[0]!.attacker.rerolls.critFishRelentless = true;
    expect(calculatorTabSchema.parse(JSON.parse(JSON.stringify(tab))).shoot.attacks[0]!.attacker.rerolls.critFishRelentless).toBe(true);
    expect(formatRerollDetails(tab.shoot.attacks[0]!.attacker.rerolls)).toBe('Crit Fish Relentless');
    const profile = tab.shoot.attacks[0]!.attacker;
    profile.weaponName = 'Bolt';
    const saved = structuredClone(profile); delete saved.rerolls.critFishRelentless;
    const origin = { weaponId: 'bolt', name: 'Bolt', mode: 'shoot' as const, profile: saved };
    expect(weaponDisplayName(profile, origin)).toBe('Bolt*');
    profile.rerolls.critFishRelentless = false;
    expect(weaponDisplayName(profile, origin)).toBe('Bolt');
  });

  it('maps the rule for shooting attacks, saves, and both fighters', () => {
    const tab = createDefaultCalculatorTab('fish-map');
    tab.shoot.attacks[0]!.attacker.rerolls.critFishRelentless = true;
    tab.shoot.attacks[0]!.target.rerolls.critFishRelentless = true;
    expect(toReferenceRequest(tab).data).toMatchObject({ Attackers: [{ rules: { critFishRelentless: true } }], Defender: { rules: { critFishRelentless: true } } });
    tab.mode = 'fight';
    for (const side of ['fighter', 'retaliator'] as const) tab.fight.fights[0]![side].rerolls.critFishRelentless = true;
    expect(toReferenceRequest(tab).data).toMatchObject({ Attacker: { rules: { critFishRelentless: true } }, Defender: { rules: { critFishRelentless: true } } });
  });

  it.each([6, 5, 4, 3])('matches exact two-die enumeration for Lethal %s with no second rerolls', async lethal => {
    const rerolls = { balanced: true, ceaseless: true, relentless: true, critFishRelentless: true, basic: 3 };
    const exact = generateDiceDistribution(2, 4, rerolls, { lethalThreshold: lethal });
    const result = await runRustCalculator({ mode: 'shoot', sourceIndices: [0], data: {
      Attackers: [{ attack: 2, hit: 4, dmgN: 1, dmgC: 10, rules: { ...rerolls, basicRerolls: 3, lethal } }],
      Defender: { defence: 0, hit: 4, wound: 100 },
    } }) as { display: { health: Array<[number, number]> } };
    const expected = new Map<number, number>();
    for (const outcome of exact.outcomes) {
      const health = 100 - outcome.value.normals - outcome.value.crits * 10;
      expected.set(health, (expected.get(health) ?? 0) + Number(outcome.weight) / Number(exact.totalWeight));
    }
    expect(result.display.health).toHaveLength(expected.size);
    for (const [health, probability] of result.display.health) expect(probability).toBeCloseTo(expected.get(health)!, 10);
  });

  it('changes live calculation results and invalidates the previous cached input', async () => {
    clearCalculatorWorkerCache();
    const tab = createDefaultCalculatorTab('fish-damage');
    tab.shoot.targetHealth = 20;
    const attack = tab.shoot.attacks[0]!;
    Object.assign(attack.attacker, { attack: 1, hit: 4, normalDamage: 3, criticalDamage: 4, piercing: 2 });
    attack.target.rules = []; attack.target.save = 6;
    const before = await calculateCalculatorRequest({ requestId: 'before', tab }, runRustCalculator);
    attack.attacker.rerolls.critFishRelentless = true;
    const after = await calculateCalculatorRequest({ requestId: 'after', tab }, runRustCalculator);
    if (before.display?.mode !== 'shoot' || after.display?.mode !== 'shoot') throw new Error('Expected shooting results');
    expect(after.display.expectedDamage).toBeGreaterThan(before.display.expectedDamage);
    expect(after.display.health.reduce((sum, [, p]) => sum + p, 0)).toBeCloseTo(1, 10);
  });
});
