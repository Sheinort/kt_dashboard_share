import { describe, expect, it } from 'vitest';
import { createDefaultCalculatorTab } from '../src/domain/calculator/defaults';
import { rulesFor } from '../src/domain/calculator/rule-catalog';
import { calculatorTabSchema } from '../src/domain/calculator/validation';
import { toReferenceRequest } from '../src/domain/calculator/reference-adapter';
import { calculateCalculatorRequest, clearCalculatorWorkerCache } from '../src/workers/calculator.worker';
import { runRustCalculator } from '../scripts/rust-calculator-service';

describe('Guidance', () => {
  it('describes and maps Guidance for Shoot and both Fight profiles only', () => {
    for (const role of ['shootAttacker', 'fightProfile'] as const) {
      const guidance = rulesFor(role).filter(rule => rule.id === 'guidance');
      expect(guidance).toHaveLength(1);
      expect(guidance[0]?.description).toContain('After all rerolls');
      expect(guidance[0]?.explanation).toContain('before Punishing');
    }

    const tab = createDefaultCalculatorTab('guidance-map');
    tab.shoot.attacks[0]!.attacker.rules = [{ id: 'guidance' }];
    expect(toReferenceRequest(tab).data.Attackers).toEqual(expect.arrayContaining([
      expect.objectContaining({ rules: expect.objectContaining({ guidance: true }) }),
    ]));

    tab.mode = 'fight';
    tab.fight.fights[0]!.fighter.rules = [{ id: 'guidance' }];
    tab.fight.fights[0]!.retaliator.rules = [{ id: 'guidance' }];
    expect(toReferenceRequest(tab).data).toMatchObject({
      Attacker: { rules: { guidance: true } },
      Defender: { rules: { guidance: true } },
    });
    const restored = calculatorTabSchema.parse(JSON.parse(JSON.stringify(tab)));
    expect(restored.fight.fights[0]!.fighter.rules).toContainEqual({ id: 'guidance' });
    expect(restored.fight.fights[0]!.retaliator.rules).toContainEqual({ id: 'guidance' });

    tab.mode = 'shoot';
    tab.shoot.attacks[0]!.target.rules = [{ id: 'guidance' }];
    expect(() => toReferenceRequest(tab)).toThrow(/rule guidance on shootTarget/);
  });

  it('improves shooting damage by converting post-reroll misses into hits', async () => {
    clearCalculatorWorkerCache();
    const tab = createDefaultCalculatorTab('guidance-result');
    tab.shoot.targetHealth = 20;
    const attack = tab.shoot.attacks[0]!;
    Object.assign(attack.attacker, {
      attack: 1,
      hit: 6,
      normalDamage: 1,
      criticalDamage: 3,
      piercing: 2,
      rules: [],
    });
    attack.target.save = 6;
    attack.target.rules = [];

    const before = await calculateCalculatorRequest({ requestId: 'guidance-before', tab }, runRustCalculator);
    attack.attacker.rules = [{ id: 'guidance' }];
    const after = await calculateCalculatorRequest({ requestId: 'guidance-after', tab }, runRustCalculator);
    if (before.display?.mode !== 'shoot' || after.display?.mode !== 'shoot') throw new Error('Expected shooting results');
    expect(before.display.expectedDamage).toBeCloseTo(5 / 12, 10);
    expect(after.display.expectedDamage).toBeCloseTo(10 / 9, 10);
  });
});
