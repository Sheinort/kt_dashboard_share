import { describe, expect, it } from 'vitest';
import { createDefaultCalculatorTab } from '../src/domain/calculator/defaults';
import { rulesFor } from '../src/domain/calculator/rule-catalog';
import { toReferenceRequest } from '../src/domain/calculator/reference-adapter';
import { calculateCalculatorRequest, clearCalculatorWorkerCache } from '../src/workers/calculator.worker';
import { runRustCalculator } from '../scripts/rust-calculator-service';

describe('Severe in Fights', () => {
  it('offers Severe for Fight profiles and maps it for both fighters', () => {
    for (const applicability of ['shootAttacker', 'fightProfile'] as const) {
      const severe = rulesFor(applicability).filter((rule) => rule.id === 'severe');
      expect(severe).toHaveLength(1);
      expect(severe[0]?.description).toContain('turn one normal success into a critical');
    }

    const tab = createDefaultCalculatorTab('severe-fight-map');
    tab.mode = 'fight';
    tab.fight.fights[0]!.fighter.rules = [{ id: 'severe' }];
    tab.fight.fights[0]!.retaliator.rules = [{ id: 'severe' }];
    expect(toReferenceRequest(tab).data).toMatchObject({
      Attacker: { rules: { severe: true } },
      Defender: { rules: { severe: true } },
    });
  });

  it('converts a normal success to a critical in the Fight calculation', async () => {
    clearCalculatorWorkerCache();
    const tab = createDefaultCalculatorTab('severe-fight-result');
    tab.mode = 'fight';
    tab.fight.fighterHealth = 10;
    tab.fight.retaliatorHealth = 10;
    tab.fight.fighterStrategy = 'allStrike';
    tab.fight.retaliatorStrategy = 'allStrike';
    const fight = tab.fight.fights[0]!;
    Object.assign(fight.fighter, { attack: 1, hit: 4, normalDamage: 1, criticalDamage: 3, rules: [] });
    Object.assign(fight.retaliator, { attack: 1, hit: 6, normalDamage: 0, criticalDamage: 0, rules: [] });

    const before = await calculateCalculatorRequest({ requestId: 'severe-fight-before', tab }, runRustCalculator);
    fight.fighter.rules = [{ id: 'severe' }];
    const after = await calculateCalculatorRequest({ requestId: 'severe-fight-after', tab }, runRustCalculator);
    if (before.display?.mode !== 'fight' || after.display?.mode !== 'fight') throw new Error('Expected Fight results');

    const expectedRetaliatorDamage = (health: Array<[number, number]>) =>
      health.reduce((sum, [remaining, probability]) => sum + (10 - remaining) * probability, 0);
    expect(expectedRetaliatorDamage(before.display.retaliatorHealth)).toBeCloseTo(5 / 6, 10);
    expect(expectedRetaliatorDamage(after.display.retaliatorHealth)).toBeCloseTo(1.5, 10);
  });
});
