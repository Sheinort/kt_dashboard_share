import { describe, expect, it } from 'vitest';
import { createDefaultShootAttack } from '../src/domain/calculator/defaults';
import { calculateShootingAttack } from '../src/domain/calculator/legacy/shooting';
import { calculateShootingSequence } from '../src/domain/calculator/legacy/sequence';
import { legalFightActions } from '../src/domain/calculator/legacy/strategies';
import { resolveFightFromPools } from '../src/domain/calculator/legacy/fight';
import { createDefaultFightProfile, createDefaultShootState } from '../src/domain/calculator/defaults';

describe('shooting rule timing', () => {
  it('applies Punishing only to a pre-existing critical plus a failure', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 2;
    attack.attacker.rules = [{ id: 'punishing' }];
    const distribution = calculateShootingAttack(attack, 8);
    expect(distribution.outcomes.some(({ value }) => value.attacker.crits === 1 && value.attacker.normals === 1 && value.attacker.failures === 0)).toBe(true);
  });

  it('applies Severe only when no critical exists and does not activate Punishing', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 1;
    attack.attacker.hit = 4;
    attack.attacker.rules = [{ id: 'severe' }, { id: 'punishing' }];
    const distribution = calculateShootingAttack(attack, 8);
    expect(distribution.outcomes.some(({ value }) => value.attacker.crits === 1 && value.attacker.normals === 0 && value.attacker.failures === 0)).toBe(true);
  });

  it('makes Obscured suppress critical rules and discard one normal success', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 1;
    attack.attacker.mortalWounds = 4;
    attack.attacker.rules = [{ id: 'severe' }, { id: 'punishing' }];
    attack.target.obscured = true;
    const distribution = calculateShootingAttack(attack, 8);
    expect(distribution.outcomes.every(({ value }) => value.attacker.crits === 0 && value.attacker.normals === 0)).toBe(true);
  });

  it('deals Mortal Wounds before saves and stops at zero Health', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 1;
    attack.attacker.hit = 6;
    attack.attacker.mortalWounds = 2;
    const distribution = calculateShootingAttack(attack, 2);
    const lethal = distribution.outcomes.find(({ value }) => value.healthAfter === 0);
    expect(lethal?.value.effectiveDamage).toBe(2);
    expect(lethal?.value.saves).toEqual({ failures: 0, normals: 0, crits: 0 });
  });

  it('activates Piercing Crits only on a critical result and Ignore Piercing preserves Defence', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 1;
    attack.attacker.hit = 6;
    attack.attacker.piercing = 1;
    attack.attacker.piercingMode = 'piercingCrits';
    const pierced = calculateShootingAttack(attack, 8);
    expect(pierced.outcomes.filter(({ value }) => value.attacker.crits === 1).every(({ value }) => value.saves.failures + value.saves.normals + value.saves.crits === 2)).toBe(true);
    expect(pierced.outcomes.filter(({ value }) => value.attacker.crits === 0).every(({ value }) => value.saves.failures + value.saves.normals + value.saves.crits === 3)).toBe(true);
    attack.target.rules = [{ id: 'ignorePiercing' }];
    const ignored = calculateShootingAttack(attack, 8);
    expect(ignored.outcomes.every(({ value }) => value.saves.failures + value.saves.normals + value.saves.crits === 3)).toBe(true);
  });

  it('applies the whole Piercing value to a roll only when Piercing Crits sees a critical', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 2;
    attack.attacker.hit = 4;
    attack.attacker.piercing = 2;
    attack.attacker.piercingMode = 'piercingCrits';
    attack.target.defence = 3;
    attack.target.save = 6;

    const distribution = calculateShootingAttack(attack, 8);
    const saveCount = (value: (typeof distribution.outcomes)[number]['value']) => value.saves.failures + value.saves.normals + value.saves.crits;
    const normalOnly = distribution.outcomes.find(({ value }) => value.attacker.crits === 0 && value.attacker.normals > 0);
    const withCritical = distribution.outcomes.find(({ value }) => value.attacker.crits > 0);

    expect(normalOnly).toBeDefined();
    expect(withCritical).toBeDefined();
    expect(saveCount(normalOnly!.value)).toBe(3);
    expect(saveCount(withCritical!.value)).toBe(1);
  });

  it('reduces each blocked-resolution damage value using base damage', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 1;
    attack.attacker.hit = 4;
    attack.attacker.normalDamage = 3;
    attack.target.defence = 1;
    attack.target.save = 6;
    attack.target.rules = [{ id: 'reduceDamage', parameters: { threshold: 3 } }];
    const distribution = calculateShootingAttack(attack, 8);
    const normalOutcome = distribution.outcomes.find(({ value }) => value.attacker.normals === 1 && value.attacker.crits === 0 && value.saves.failures === 1);
    expect(normalOutcome?.value.effectiveDamage).toBe(2);
  });

  it('reduces only normal damage when Reduce-Norm is selected', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 1;
    attack.attacker.hit = 4;
    attack.attacker.normalDamage = 3;
    attack.attacker.criticalDamage = 4;
    attack.target.defence = 1;
    attack.target.save = 6;
    attack.target.rules = [{ id: 'reduceDamage', mode: 'normal', parameters: { threshold: 3 } }];
    const distribution = calculateShootingAttack(attack, 8);
    const normalOutcome = distribution.outcomes.find(({ value }) => value.attacker.normals === 1 && value.attacker.crits === 0 && value.saves.failures === 1);
    const criticalOutcome = distribution.outcomes.find(({ value }) => value.attacker.normals === 0 && value.attacker.crits === 1 && value.saves.failures === 1);
    expect(normalOutcome?.value.effectiveDamage).toBe(2);
    expect(criticalOutcome?.value.effectiveDamage).toBe(4);
  });

  it('rolls an independent reduction die for each qualifying damage die', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 1;
    attack.attacker.hit = 4;
    attack.attacker.normalDamage = 3;
    attack.target.defence = 0;
    attack.target.rules = [{ id: 'reduceDamage', mode: 'normal', parameters: { threshold: 3, roll: 4 } }];
    const distribution = calculateShootingAttack(attack, 8);
    const reduced = distribution.outcomes.find(({ value }) => value.attacker.normals === 1 && value.effectiveDamage === 2);
    const unreduced = distribution.outcomes.find(({ value }) => value.attacker.normals === 1 && value.effectiveDamage === 3);
    expect(reduced?.weight).toBe(36n);
    expect(unreduced?.weight).toBe(36n);
    expect(distribution.totalWeight).toBe(216n);
  });

  it('orders shooting damage as critical successes before normal successes', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 1;
    attack.attacker.hit = 4;
    attack.attacker.normalDamage = 3;
    attack.attacker.criticalDamage = 4;
    attack.target.defence = 1;
    attack.target.save = 6;
    attack.target.rules = [{ id: 'ignoreFirstNormalDamage' }, { id: 'halveFirstReceivedDamage' }];
    const distribution = calculateShootingAttack(attack, 8);
    const normal = distribution.outcomes.find(({ value }) => value.attacker.normals === 1 && value.attacker.crits === 0 && value.saves.failures === 1);
    const critical = distribution.outcomes.find(({ value }) => value.attacker.crits === 1 && value.saves.failures === 1);
    expect(normal?.value.effectiveDamage).toBe(0);
    expect(normal?.value.consumedTargetRules).toEqual(['ignoreFirstNormalDamage']);
    expect(critical?.value.effectiveDamage).toBe(2);
    expect(critical?.value.consumedTargetRules).toEqual(['halveFirstReceivedDamage']);
  });

  it('applies first-received damage rules to critical damage before normal damage', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 2;
    attack.attacker.hit = 4;
    attack.attacker.normalDamage = 4;
    attack.attacker.criticalDamage = 8;
    attack.target.defence = 0;
    attack.target.rules = [{ id: 'halveFirstReceivedDamage' }];
    const distribution = calculateShootingAttack(attack, 20);
    const mixed = distribution.outcomes.find(({ value }) => value.attacker.normals === 1 && value.attacker.crits === 1);
    expect(mixed?.value.effectiveDamage).toBe(8);
  });
});

describe('fixed defence and piercing invariants', () => {
  it('uses the fixed three-die defence pool and applies unconditional Piercing monotonically', () => {
    const attacks = [0, 1, 2].map((piercing) => {
      const attack = createDefaultShootAttack(`attack-${piercing + 1}`);
      attack.attacker.attack = 2;
      attack.attacker.hit = 4;
      attack.attacker.piercing = piercing;
      attack.attacker.piercingMode = 'piercing';
      attack.target.defence = 3;
      attack.target.save = 6;
      return calculateShootingAttack(attack, 8);
    });
    expect(attacks.map((distribution) => new Set(distribution.outcomes.map(({ value }) => value.saves.failures + value.saves.normals + value.saves.crits)))).toEqual([new Set([3]), new Set([2]), new Set([1])]);
    const metrics = attacks.map((distribution) => {
      const total = Number(distribution.totalWeight);
      return {
        kill: Number(distribution.outcomes.filter(({ value }) => value.healthAfter === 0).reduce((sum, outcome) => sum + outcome.weight, 0n)) / total,
        damage: Number(distribution.outcomes.reduce((sum, outcome) => sum + BigInt(outcome.value.effectiveDamage) * outcome.weight, 0n)) / total,
      };
    });
    expect(metrics[1]!.kill).toBeGreaterThanOrEqual(metrics[0]!.kill);
    expect(metrics[2]!.kill).toBeGreaterThanOrEqual(metrics[1]!.kill);
    expect(metrics[1]!.damage).toBeGreaterThanOrEqual(metrics[0]!.damage);
    expect(metrics[2]!.damage).toBeGreaterThanOrEqual(metrics[1]!.damage);
  });
});

describe('photo weapon rules', () => {
  it('classifies successful Lethal X+ faces as critical successes', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 1;
    attack.attacker.hit = 4;
    attack.attacker.rules = [{ id: 'lethal', parameters: { threshold: 5 } }];
    const distribution = calculateShootingAttack(attack, 8);
    const criticalWeight = distribution.outcomes.filter(({ value }) => value.attacker.crits === 1).reduce((sum, outcome) => sum + outcome.weight, 0n);
    const normalWeight = distribution.outcomes.filter(({ value }) => value.attacker.normals === 1).reduce((sum, outcome) => sum + outcome.weight, 0n);
    expect(Number(criticalWeight) / Number(distribution.totalWeight)).toBeCloseTo(1 / 3, 10);
    expect(Number(normalWeight) / Number(distribution.totalWeight)).toBeCloseTo(1 / 6, 10);
  });

  it('turns one normal success into a critical success with Rending', () => {
    const attack = createDefaultShootAttack('attack-1');
    attack.attacker.attack = 2;
    attack.attacker.hit = 4;
    attack.attacker.rules = [{ id: 'rending' }];
    const distribution = calculateShootingAttack(attack, 8);
    expect(distribution.outcomes.some(({ value }) => value.attacker.normals === 0 && value.attacker.crits === 2)).toBe(true);
  });

  it('makes normal parries illegal against a Brutal weapon', () => {
    const state = { fighterHealth: 8, retaliatorHealth: 8, fighterPool: { failures: 0, normals: 1, crits: 0 }, retaliatorPool: { failures: 0, normals: 1, crits: 0 }, turn: 'fighter' as const, fighterDamage: 0, retaliatorDamage: 0 };
    expect(legalFightActions(state, 'retaliator', [{ id: 'brutal' }])).not.toContainEqual({ kind: 'parry', die: 'normal', removes: 'normal' });
    expect(legalFightActions(state, 'retaliator')).toContainEqual({ kind: 'parry', die: 'normal', removes: 'normal' });
  });

  it('discards an opponent success on the first critical Shock strike', () => {
    const fighter = createDefaultFightProfile();
    const retaliator = createDefaultFightProfile();
    fighter.rules = [{ id: 'shock' }];
    fighter.criticalDamage = 1;
    retaliator.normalDamage = 3;
    const withShock = resolveFightFromPools({ failures: 0, normals: 0, crits: 1 }, { failures: 0, normals: 1, crits: 0 }, 8, 8, 'allStrike', 'allStrike', fighter, retaliator);
    const withoutShock = resolveFightFromPools({ failures: 0, normals: 0, crits: 1 }, { failures: 0, normals: 1, crits: 0 }, 8, 8, 'allStrike', 'allStrike', { ...fighter, rules: [] }, retaliator);
    expect(withShock.fighterHealth).toBe(8);
    expect(withoutShock.fighterHealth).toBe(5);
  });

  it('allows Strike on Death to use remaining dice after incapacitation', () => {
    const fighter = createDefaultFightProfile();
    fighter.criticalDamage = 8;
    const retaliator = createDefaultFightProfile();
    retaliator.normalDamage = 3;
    retaliator.rules = [{ id: 'strikeOnDeath' }];
    const withRule = resolveFightFromPools({ failures: 0, normals: 0, crits: 1 }, { failures: 0, normals: 1, crits: 0 }, 8, 8, 'killPriority', 'damagePriority', fighter, retaliator);
    const withoutRule = resolveFightFromPools({ failures: 0, normals: 0, crits: 1 }, { failures: 0, normals: 1, crits: 0 }, 8, 8, 'killPriority', 'damagePriority', fighter, { ...retaliator, rules: [] });
    expect(withRule.retaliatorHealth).toBe(0);
    expect(withRule.fighterHealth).toBe(5);
    expect(withoutRule.fighterHealth).toBe(8);
  });

  it('adds Save Parry actions for a normal-versus-critical parry and a two-die critical parry', () => {
    const state = { fighterHealth: 8, retaliatorHealth: 8, fighterPool: { failures: 0, normals: 1, crits: 1 }, retaliatorPool: { failures: 0, normals: 1, crits: 1 }, turn: 'fighter' as const, fighterDamage: 0, retaliatorDamage: 0 };
    const actions = legalFightActions(state, 'fighter', [], [{ id: 'saveParry' }]);
    expect(actions).toContainEqual({ kind: 'parry', die: 'normal', removes: 'critical' });
    expect(actions).toContainEqual({ kind: 'parry', die: 'critical', removes: 'normal', additionalRemoves: 'critical' });
  });

  it('applies Plagues Poison once after a shooting attack resolves', () => {
    const withoutPoison = createDefaultShootState().attacks[0]!;
    withoutPoison.attacker.attack = 1;
    withoutPoison.attacker.hit = 4;
    withoutPoison.attacker.normalDamage = 3;
    withoutPoison.target.defence = 0;
    const withPoison = { ...withoutPoison, attacker: { ...withoutPoison.attacker, rules: [{ id: 'plaguesPoison' }] } };
    const average = (distribution: ReturnType<typeof calculateShootingAttack>) => Number(distribution.outcomes.reduce((sum, outcome) => sum + BigInt(outcome.value.effectiveDamage) * outcome.weight, 0n)) / Number(distribution.totalWeight);
    expect(average(calculateShootingAttack(withPoison, 8)) - average(calculateShootingAttack(withoutPoison, 8))).toBeCloseTo(0.5, 10);
  });

  it('rolls Sanctifiers Blaze as d3 after a damaging critical and consumes it once per shooting sequence', () => {
    const attack = createDefaultShootState().attacks[0]!;
    attack.attacker.attack = 1;
    attack.attacker.hit = 6;
    attack.attacker.normalDamage = 0;
    attack.attacker.criticalDamage = 3;
    attack.target.defence = 0;
    attack.attacker.rules = [{ id: 'sanctifiersBlaze' }];
    const single = calculateShootingAttack(attack, 8);
    expect(single.totalWeight).toBe(108n);
    expect(single.outcomes.map(({ value }) => value.effectiveDamage).sort((a, b) => a - b)).toEqual([0, 4, 5, 6]);

    const state = createDefaultShootState();
    state.targetHealth = 100;
    state.attacks = [{ ...attack, id: 'attack-1' }, { ...attack, id: 'attack-2' }];
    const sequence = calculateShootingSequence(state);
    const expectedSequenceDamage = Number(sequence.outcomes.reduce((sum, outcome) => sum + BigInt(outcome.value.totalEffectiveDamage) * outcome.weight, 0n)) / Number(sequence.totalWeight);
    expect(expectedSequenceDamage).toBeCloseTo(29 / 18, 10);

    state.attacks[0] = { ...state.attacks[0]!, attacker: { ...state.attacks[0]!.attacker, criticalDamage: 0 } };
    const laterTrigger = calculateShootingSequence(state);
    const laterTriggerDamage = Number(laterTrigger.outcomes.reduce((sum, outcome) => sum + BigInt(outcome.value.totalEffectiveDamage) * outcome.weight, 0n)) / Number(laterTrigger.totalWeight);
    expect(laterTriggerDamage).toBeCloseTo(5 / 6, 10);
  });

  it('applies Plagues Poison after all fight dice resolve', () => {
    const fighter = createDefaultFightProfile();
    fighter.normalDamage = 3;
    fighter.rules = [{ id: 'plaguesPoison' }];
    const retaliator = createDefaultFightProfile();
    const withPoison = resolveFightFromPools({ failures: 0, normals: 1, crits: 0 }, { failures: 0, normals: 0, crits: 0 }, 8, 8, 'allStrike', 'allStrike', fighter, retaliator);
    const withoutPoison = resolveFightFromPools({ failures: 0, normals: 1, crits: 0 }, { failures: 0, normals: 0, crits: 0 }, 8, 8, 'allStrike', 'allStrike', { ...fighter, rules: [] }, retaliator);
    expect(withPoison.fighterDamage).toBe(4);
    expect(withPoison.retaliatorHealth).toBe(4);
    expect(withoutPoison.fighterDamage).toBe(3);
  });
});
