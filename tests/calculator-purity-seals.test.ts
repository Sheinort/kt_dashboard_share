import { describe, expect, it } from 'vitest';
import { createDefaultCalculatorTab } from '../src/domain/calculator/defaults';
import { toReferenceRequest } from '../src/domain/calculator/reference-adapter';
import { calculateCalculatorRequest, clearCalculatorWorkerCache } from '../src/workers/calculator.worker';
import { runRustCalculator } from '../scripts/rust-calculator-service';
import { rulesFor } from '../src/domain/calculator/rule-catalog';

describe('Purity Seals calculator integration', () => {
  it('offers and maps Purity Seals for shooting and both fighters', () => {
    for (const role of ['shootAttacker', 'fightProfile'] as const) {
      expect(rulesFor(role).filter(r => r.id === 'puritySeals')).toHaveLength(1);
      expect(rulesFor(role).find(r => r.id === 'puritySeals')?.description).toContain('After rerolls');
    }
    const tab = createDefaultCalculatorTab('purity');
    tab.shoot.attacks[0]!.attacker.rules = [{ id: 'puritySeals' }];
    expect(toReferenceRequest(tab).data.Attackers).toEqual(expect.arrayContaining([expect.objectContaining({ rules: expect.objectContaining({ puritySeals: true }) })]));
    tab.mode = 'fight';
    for (const profile of [tab.fight.fights[0]!.fighter, tab.fight.fights[0]!.retaliator]) profile.rules = [{ id: 'puritySeals' }];
    expect(toReferenceRequest(tab).data).toMatchObject({ Attacker: { rules: { puritySeals: true } }, Defender: { rules: { puritySeals: true } } });
  });

  it('includes the converted hit in damage and health probabilities', async () => {
    clearCalculatorWorkerCache();
    const tab = createDefaultCalculatorTab('purity-damage');
    tab.shoot.targetHealth = 20;
    const attack = tab.shoot.attacks[0]!;
    Object.assign(attack.attacker, { attack: 2, hit: 6, normalDamage: 3, criticalDamage: 3, piercing: 2, rules: [] });
    attack.target.rules = [];
    attack.target.save = 6;
    const before = await calculateCalculatorRequest({ requestId: 'before', tab }, runRustCalculator);
    attack.attacker.rules = [{ id: 'puritySeals' }];
    const after = await calculateCalculatorRequest({ requestId: 'after', tab }, runRustCalculator);
    if (before.display?.mode !== 'shoot' || after.display?.mode !== 'shoot') throw new Error('Expected shooting results');
    expect(after.display.expectedDamage - before.display.expectedDamage).toBeCloseTo(125 / 72, 10);
    expect(after.display.health.reduce((sum, [, p]) => sum + p, 0)).toBeCloseTo(1, 10);
  });
});
