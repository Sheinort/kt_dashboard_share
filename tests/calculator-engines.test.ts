import { describe, expect, it } from 'vitest';
import { createDefaultFightProfile, createDefaultFightSection, createDefaultShootAttack } from '../src/domain/calculator/defaults';
import { calculateFight, fightDenominator, resolveFightFromPools } from '../src/domain/calculator/legacy/fight';
import type { DicePool } from '../src/domain/calculator/legacy/dice-distribution';
import { calculateCriticalThroughSavesMetrics, calculateShootingAttack, chooseOptimalSaveBlock } from '../src/domain/calculator/legacy/shooting';

describe('base shooting engine', () => {
  it('matches the specified simple-shot distribution', async () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 1;
    attack.attacker.hit = 4;
    attack.attacker.normalDamage = 3;
    attack.attacker.criticalDamage = 4;
    attack.target.defence = 1;
    attack.target.save = 6;
    attack.target.retainedNormalSaves = 0;
    attack.target.retainedCriticalSaves = 0;
    attack.target.rules = [{ id: 'reduceDamage', mode: 'all', parameters: { threshold: 3, roll: 0 } }];
    const distribution = calculateShootingAttack(attack, 4);
    const health = new Map<number, bigint>();
    for (const outcome of distribution.outcomes) health.set(outcome.value.healthAfter, (health.get(outcome.value.healthAfter) ?? 0n) + outcome.weight);
    expect(distribution.totalWeight).toBe(1296n);
    expect(health.get(1)).toBe(180n);
    expect(health.get(2)).toBe(360n);
    expect(health.get(4)).toBe(756n);
    const expectedDamageNumerator = [...distribution.outcomes].reduce((sum, outcome) => sum + BigInt(outcome.value.effectiveDamage) * outcome.weight, 0n);
    expect(Number(expectedDamageNumerator) / Number(distribution.totalWeight)).toBeCloseTo(35 / 36, 10);
  });

  it('chooses the least damaging legal save allocation', () => {
    expect(chooseOptimalSaveBlock({ failures: 0, normals: 1, crits: 1 }, { failures: 0, normals: 0, crits: 1 }, 1, 4)).toEqual({ remainingNormals: 1, remainingCrits: 0, effectiveDamage: 1 });
    expect(chooseOptimalSaveBlock({ failures: 0, normals: 0, crits: 1 }, { failures: 0, normals: 2, crits: 0 }, 1, 4)).toEqual({ remainingNormals: 0, remainingCrits: 0, effectiveDamage: 0 });
  });

  it('supports separate save-allocation objectives', () => {
    const attacker = { failures: 0, normals: 1, crits: 1 };
    const saves = { failures: 0, normals: 2, crits: 0 };
    const blockCrits = chooseOptimalSaveBlock(attacker, saves, 0, 0, undefined, undefined, 'critical');
    const blockNormals = chooseOptimalSaveBlock(attacker, saves, 0, 0, undefined, undefined, 'normal');
    expect(blockCrits.remainingCrits).toBe(0);
    expect(blockCrits.remainingNormals).toBe(1);
    expect(blockNormals.remainingCrits).toBe(1);
    expect(blockNormals.remainingNormals).toBe(0);

    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 2;
    attack.attacker.hit = 4;
    const metrics = calculateCriticalThroughSavesMetrics(attack, 8);
    expect(metrics.criticalThroughWeight).toBeLessThanOrEqual(metrics.totalWeight);
  });

  it('prioritizes keeping the target alive before blocking criticals', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 2;
    attack.attacker.accurate = 1;
    attack.attacker.hit = 6;
    attack.attacker.normalDamage = 4;
    attack.attacker.criticalDamage = 4;
    attack.target.defence = 1;
    attack.target.save = 6;
    attack.target.retainedCriticalSaves = 1;
    attack.target.rules = [{ id: 'ignoreFirstNormalDamage' }];

    const metrics = calculateCriticalThroughSavesMetrics(attack, 4);
    expect(metrics.criticalThroughWeight).toBe(0n);
  });

  it('rolls an available normal save when a critical attacker result is the only threat', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 1;
    attack.attacker.hit = 6;
    attack.attacker.normalDamage = 1;
    attack.attacker.criticalDamage = 4;
    attack.attacker.piercing = 2;
    attack.target.defence = 3;
    attack.target.save = 6;
    attack.target.retainedNormalSaves = 1;

    const dynamic = calculateShootingAttack(attack, 8);
    const rolled = calculateShootingAttack({ ...attack, target: { ...attack.target, retainedNormalSaves: 0 } }, 8);
    const expectedDamage = (distribution: ReturnType<typeof calculateShootingAttack>) => {
      const numerator = distribution.outcomes.reduce((sum, outcome) => sum + BigInt(outcome.value.effectiveDamage) * outcome.weight, 0n);
      return Number(numerator) / Number(distribution.totalWeight);
    };

    expect(expectedDamage(dynamic)).toBeCloseTo(expectedDamage(rolled), 10);
    expect(dynamic.outcomes.some((outcome) => outcome.value.attacker.crits === 1 && outcome.value.saves.crits === 1)).toBe(true);
    expect(dynamic.outcomes.some((outcome) => outcome.value.attacker.crits === 1 && outcome.value.saves.normals === 1)).toBe(false);
  });

  it('retains a normal save when it is the lower-damage choice', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 1;
    attack.attacker.accurate = 1;
    attack.attacker.hit = 6;
    attack.attacker.normalDamage = 1;
    attack.target.defence = 1;
    attack.target.save = 6;
    attack.target.retainedNormalSaves = 1;

    const distribution = calculateShootingAttack(attack, 8);

    expect(distribution.outcomes).toHaveLength(1);
    expect(distribution.outcomes[0]?.value.attacker.normals).toBe(1);
    expect(distribution.outcomes[0]?.value.saves.normals).toBe(1);
    expect(distribution.outcomes[0]?.value.effectiveDamage).toBe(0);
  });
});

describe('base fight engine', () => {
  const fighter = { ...createDefaultFightProfile(), rules: [{ id: 'reduceDamage', mode: 'all' as const, parameters: { threshold: 3, roll: 0 } }] };
  const retaliator = { ...createDefaultFightProfile(), rules: [{ id: 'reduceDamage', mode: 'all' as const, parameters: { threshold: 3, roll: 0 } }] };
  const normal: DicePool = { failures: 0, normals: 3, crits: 0 };
  const oneNormal: DicePool = { failures: 0, normals: 1, crits: 0 };

  it('uses Kill Priority to parry before killing when that preserves more Fighter Health', () => {
    const outcome = resolveFightFromPools(normal, oneNormal, 8, 8, 'killPriority', 'damagePriority', { ...fighter, normalDamage: 4 }, { ...retaliator, normalDamage: 4 });
    expect(outcome.retaliatorHealth).toBe(2);
    expect(outcome.fighterHealth).toBe(8);
  });

  it('applies formal Retaliator Damage Priority as survival-first', () => {
    const outcome = resolveFightFromPools(normal, oneNormal, 8, 10, 'killPriority', 'damagePriority', { ...fighter, normalDamage: 4 }, { ...retaliator, normalDamage: 4 });
    expect(outcome.retaliatorHealth).toBe(1);
    expect(outcome.fighterHealth).toBe(5);
    expect(outcome.retaliatorDamage).toBe(3);
  });

  it('conserves probability for generated fight pools', () => {
    const distribution = calculateFight(createDefaultFightSection('fight-1'), 8, 8, 'killPriority', 'damagePriority');
    expect(distribution.outcomes.reduce((sum, outcome) => sum + outcome.weight, 0n)).toBe(distribution.totalWeight);
  });

  it('includes independent reduction rolls in fight probabilities', () => {
    const section = createDefaultFightSection('fight-1');
    section.fighter.attack = 1;
    section.retaliator.attack = 1;
    section.fighter.rules = [{ id: 'reduceDamage', mode: 'all', parameters: { threshold: 3, roll: 4 } }];
    section.retaliator.rules = [{ id: 'reduceDamage', mode: 'all', parameters: { threshold: 3, roll: 4 } }];
    const distribution = calculateFight(section, 8, 8, 'allStrike', 'allStrike');
    expect(distribution.totalWeight).toBe(46656n);
    expect(distribution.outcomes.reduce((sum, outcome) => sum + outcome.weight, 0n)).toBe(distribution.totalWeight);
  });

  it('computes the sequence denominator without resolving all fight branches', () => {
    const ordinary = createDefaultFightSection('ordinary-denominator');
    expect(fightDenominator(ordinary)).toBe(calculateFight(ordinary, 1, 1, 'killPriority', 'damagePriority').totalWeight);
    const reduced = createDefaultFightSection('reduced-denominator');
    reduced.fighter.attack = 1;
    reduced.retaliator.attack = 1;
    reduced.fighter.rules = [{ id: 'reduceDamage', mode: 'all', parameters: { threshold: 3, roll: 4 } }];
    reduced.retaliator.rules = [{ id: 'reduceDamage', mode: 'all', parameters: { threshold: 3, roll: 4 } }];
    expect(fightDenominator(reduced)).toBe(46656n);
    expect(fightDenominator(reduced)).toBe(calculateFight(reduced, 1, 1, 'allStrike', 'allStrike').totalWeight);
  });

  it('resolves Fighter Fight First before normal alternating order', () => {
    const fighterWithFirst = { ...fighter, attack: 2, normalDamage: 4, rules: [{ id: 'fightFirst' }] };
    const fighterWithoutFirst = { ...fighterWithFirst, rules: [] };
    const withFirst = resolveFightFromPools({ failures: 0, normals: 2, crits: 0 }, oneNormal, 8, 8, 'allStrike', 'allStrike', fighterWithFirst, { ...retaliator, normalDamage: 4 });
    const withoutFirst = resolveFightFromPools({ failures: 0, normals: 2, crits: 0 }, oneNormal, 8, 8, 'allStrike', 'allStrike', fighterWithoutFirst, { ...retaliator, normalDamage: 4 });
    expect(withFirst.retaliatorHealth).toBe(2);
    expect(withFirst.fighterHealth).toBe(4);
    expect(withoutFirst.fighterHealth).toBe(4);
  });

  it('checks reduction against base strike damage before applying first-strike +1', () => {
    const fighterWithRules = { ...fighter, normalDamage: 3, rules: [{ id: 'plusOneFirstStrikeDamage' }] };
    const retaliatorWithReduction = { ...retaliator, rules: [{ id: 'reduceDamage', parameters: { threshold: 3 } }] };
    const outcome = resolveFightFromPools({ failures: 0, normals: 1, crits: 0 }, { failures: 0, normals: 0, crits: 0 }, 8, 8, 'allStrike', 'allStrike', fighterWithRules, retaliatorWithReduction);
    expect(outcome.fighterDamage).toBe(3);
  });

  it('orders fight strikes by whether the opponent can parry a critical', () => {
    const fighterWithTwoDice = { ...fighter, normalDamage: 3, criticalDamage: 4 };
    const retaliatorWithRule = { ...retaliator, normalDamage: 0, criticalDamage: 0, rules: [{ id: 'halveFirstReceivedDamage' }] };
    const critCanBeParried = resolveFightFromPools({ failures: 0, normals: 1, crits: 1 }, { failures: 0, normals: 0, crits: 1 }, 8, 10, 'allStrike', 'allStrike', fighterWithTwoDice, retaliatorWithRule);
    const critCannotBeParried = resolveFightFromPools({ failures: 0, normals: 1, crits: 1 }, { failures: 0, normals: 0, crits: 0 }, 8, 10, 'allStrike', 'allStrike', fighterWithTwoDice, retaliatorWithRule);
    expect(critCanBeParried.fighterDamage).toBe(5);
    expect(critCannotBeParried.fighterDamage).toBe(6);
  });
});
