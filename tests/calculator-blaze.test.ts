import { describe, expect, it } from 'vitest';
import { createDefaultCalculatorTab } from '../src/domain/calculator/defaults';
import { toReferenceRequest } from '../src/domain/calculator/reference-adapter';
import { calculateCalculatorRequest, clearCalculatorWorkerCache } from '../src/workers/calculator.worker';
import { runRustCalculator } from '../scripts/rust-calculator-service';

describe('Sanctifiers Blaze through the calculator boundary', () => {
  it.each([false, true])('triggers only once across the whole sequence, separate rows=%s', async separate => {
    clearCalculatorWorkerCache();
    const tab = createDefaultCalculatorTab('blaze');
    tab.shoot.targetHealth = 20;
    const attack = tab.shoot.attacks[0]!;
    Object.assign(attack.attacker, { attack: 1, accurate: 1, accurateMode: 'criticalAccurate', piercing: 2, criticalDamage: 3, rules: [{ id: 'sanctifiersBlaze' }] });
    attack.target.rules = [];
    attack.target.retainedNormalSaves = 1;
    if (separate) tab.shoot.attacks = [attack, { ...structuredClone(attack), id: 'second' }, { ...structuredClone(attack), id: 'third' }];
    else attack.useCount = 3;
    expect((toReferenceRequest(tab).data.Attackers as Array<{ rules: { sanctifiersBlaze: boolean } }>).every(a => a.rules.sanctifiersBlaze)).toBe(true);
    const result = await calculateCalculatorRequest({ requestId: 'blaze', tab }, runRustCalculator);
    if (result.display?.mode !== 'shoot') throw new Error('Expected a shooting result');
    expect(result.display?.expectedDamage).toBeCloseTo(11, 10);
    expect(result.display?.sections).toHaveLength(3);
    expect(result.display?.health).toEqual([[8, 1 / 3], [9, 1 / 3], [10, 1 / 3]]);
    const combined = result.referenceResult as { attacks: Array<{ expectedDamageThisAttack: number }> };
    expect(combined.attacks.map(a => a.expectedDamageThisAttack)).toEqual([5, 3, 3]);
  });
});
