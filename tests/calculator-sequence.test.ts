import { describe, expect, it } from 'vitest';
import { createDefaultFightSection, createDefaultFightState, createDefaultShootAttack, createDefaultShootState } from '../src/domain/calculator/defaults';
import { calculateFightSequence, calculateFightSequenceSummary, calculateShootingSequence, calculateShootingSequenceSummary } from '../src/domain/calculator/legacy/sequence';

describe('calculator sequences', () => {
  it('skips disabled middle shooting sections while executing later enabled sections', () => {
    const first = createDefaultShootAttack('attack-1');
    first.attacker.normalDamage = 0;
    first.attacker.criticalDamage = 0;
    const middle = { ...createDefaultShootAttack('attack-2'), enabled: false };
    const later = createDefaultShootAttack('attack-3');
    later.attacker.normalDamage = 0;
    later.attacker.criticalDamage = 0;
    const state = { ...createDefaultShootState(), attacks: [first, middle, later] };
    const distribution = calculateShootingSequence(state);
    expect(distribution.outcomes.length).toBeGreaterThan(0);
    expect(distribution.outcomes.every((outcome) => outcome.value.sections[1]?.executed === false)).toBe(true);
    expect(distribution.outcomes.every((outcome) => outcome.value.sections[2]?.executed === true)).toBe(true);
    expect(distribution.outcomes.reduce((sum, outcome) => sum + outcome.weight, 0n)).toBe(distribution.totalWeight);
  });

  it('stops later shooting sections after Health reaches zero', () => {
    const lethal = createDefaultShootAttack('attack-1');
    lethal.attacker.attack = 1;
    lethal.attacker.hit = 2;
    lethal.attacker.normalDamage = 8;
    lethal.attacker.criticalDamage = 8;
    lethal.target.defence = 1;
    lethal.target.save = 6;
    const later = createDefaultShootAttack('attack-2');
    const state = { targetHealth: 1, attacks: [lethal, later] };
    const distribution = calculateShootingSequence(state);
    expect(distribution.outcomes.some((outcome) => outcome.value.healthAfter === 0 && outcome.value.sections[1]?.executed === false)).toBe(true);
  });

  it('preserves exact shooting metrics while merging equivalent future states', () => {
    const state = createDefaultShootState();
    state.attacks = [1, 2, 3].map((index) => {
      const attack = createDefaultShootAttack(`attack-${index}`);
      attack.attacker.attack = 1;
      return attack;
    });
    const full = calculateShootingSequence(state);
    const summary = calculateShootingSequenceSummary(state);
    expect(summary.distribution.totalWeight).toBe(full.totalWeight);
    const endingHealth = full.outcomes.reduce((health, outcome) => {
      const current = health.get(outcome.value.healthAfter) ?? 0n;
      health.set(outcome.value.healthAfter, current + outcome.weight);
      return health;
    }, new Map<number, bigint>());
    expect(summary.distribution.outcomes).toEqual([...endingHealth.entries()].map(([healthAfter, weight]) => ({ value: { healthAfter, totalEffectiveDamage: state.targetHealth - healthAfter }, weight })).sort((left, right) => left.value.healthAfter - right.value.healthAfter));
    for (const [index, section] of summary.sections.entries()) {
      const fullSection = full.outcomes.reduce((metrics, outcome) => {
        const source = outcome.value.sections[index];
        if (!source) return metrics;
        if (source.executed) metrics.executedWeight += outcome.weight;
        if (source.executed && source.healthAfter === 0) metrics.killedWeight += outcome.weight;
        metrics.attackerNormals += BigInt(source.attacker.normals) * outcome.weight;
        metrics.attackerCrits += BigInt(source.attacker.crits) * outcome.weight;
        metrics.normalSaves += BigInt(source.saves.normals) * outcome.weight;
        metrics.criticalSaves += BigInt(source.saves.crits) * outcome.weight;
        if (source.normalDamageDealt) metrics.normalDamageDealt += outcome.weight;
        if (source.criticalDamageDealt) metrics.criticalDamageDealt += outcome.weight;
        if (source.normalDamageDealt || source.criticalDamageDealt) metrics.anyDamageDealt += outcome.weight;
        metrics.incrementalDamage += BigInt(source.effectiveDamage) * outcome.weight;
        if (source.healthAfter === 0) metrics.targetDeadAfter += outcome.weight;
        return metrics;
      }, { executedWeight: 0n, killedWeight: 0n, attackerNormals: 0n, attackerCrits: 0n, normalSaves: 0n, criticalSaves: 0n, normalDamageDealt: 0n, criticalDamageDealt: 0n, anyDamageDealt: 0n, criticalThroughSaves: 0n, incrementalDamage: 0n, targetDeadAfter: 0n });
      const expectedExistingMetrics = { ...fullSection };
      const actualExistingMetrics = { ...section };
      const criticalThroughSaves = actualExistingMetrics.criticalThroughSaves;
      Reflect.deleteProperty(expectedExistingMetrics, 'criticalThroughSaves');
      Reflect.deleteProperty(actualExistingMetrics, 'criticalThroughSaves');
      expect(actualExistingMetrics).toEqual(expectedExistingMetrics);
      expect(criticalThroughSaves).toBeGreaterThanOrEqual(0n);
      expect(criticalThroughSaves).toBeLessThanOrEqual(section.executedWeight);
    }
  });

  it('is deterministic while later identical attacks include only surviving branches', () => {
    const first = createDefaultShootAttack('attack-1');
    first.attacker.attack = 1;
    first.attacker.hit = 2;
    first.attacker.normalDamage = 8;
    first.attacker.criticalDamage = 8;
    first.target.defence = 1;
    first.target.save = 6;
    const second = { ...first, id: 'attack-2', attacker: { ...first.attacker, rerolls: { ...first.attacker.rerolls }, rules: [...first.attacker.rules] }, target: { ...first.target, rerolls: { ...first.target.rerolls }, rules: first.target.rules.map((rule) => ({ ...rule, parameters: rule.parameters ? { ...rule.parameters } : undefined })) } };
    const state = { targetHealth: 1, attacks: [first, second] };

    const result = calculateShootingSequenceSummary(state);
    const repeated = calculateShootingSequenceSummary(state);

    expect(repeated).toEqual(result);
    expect(result.sections[1]?.attackerNormals).toBeLessThan(result.sections[0]?.attackerNormals ?? 0n);
    expect(result.sections[1]?.incrementalDamage).toBeLessThan(result.sections[0]?.incrementalDamage ?? 0n);
  });

  it('skips later fights after either operative dies and conserves probability', () => {
    const first = createDefaultFightSection('fight-1');
    first.fighter.attack = 1;
    first.fighter.hit = 2;
    first.fighter.normalDamage = 8;
    first.fighter.criticalDamage = 8;
    first.retaliator.attack = 1;
    first.retaliator.hit = 6;
    first.retaliator.rules = [];
    const later = createDefaultFightSection('fight-2');
    const state = { ...createDefaultFightState(), fights: [first, later] };
    const distribution = calculateFightSequence(state);
    expect(distribution.outcomes.reduce((sum, outcome) => sum + outcome.weight, 0n)).toBe(distribution.totalWeight);
    expect(distribution.outcomes.some((outcome) => outcome.value.retaliatorHealth === 0 && outcome.value.sections[1]?.executed === false)).toBe(true);
  });

  it('keeps compact fight summaries exactly equivalent to full section paths', () => {
    const state = createDefaultFightState();
    state.fighterStrategy = 'mitigationPriority';
    state.retaliatorStrategy = 'parryWhenPossible';
    state.fights = [1, 2].map((index) => {
      const fight = createDefaultFightSection(`fight-${index}`);
      fight.fighter.attack = 1;
      fight.retaliator.attack = 1;
      fight.fighter.rerolls.balanced = true;
      fight.retaliator.rerolls.basic = 1;
      fight.fighter.rules = [{ id: 'fightFirst' }, { id: 'plusOneFirstStrikeDamage' }];
      fight.retaliator.rules = [{ id: 'parryFirst' }, { id: 'halveFirstReceivedDamage' }];
      return fight;
    });
    const full = calculateFightSequence(state);
    const summary = calculateFightSequenceSummary(state);
    const ending = new Map<string, bigint>();
    for (const outcome of full.outcomes) {
      const key = `${outcome.value.fighterHealth}:${outcome.value.retaliatorHealth}`;
      ending.set(key, (ending.get(key) ?? 0n) + outcome.weight);
    }
    expect(summary.distribution.totalWeight).toBe(full.totalWeight);
    expect(summary.distribution.outcomes.map((outcome) => [`${outcome.value.fighterHealth}:${outcome.value.retaliatorHealth}`, outcome.weight]).sort(([left], [right]) => String(left).localeCompare(String(right)))).toEqual([...ending.entries()].sort(([left], [right]) => left.localeCompare(right)));
    for (const [index, section] of summary.sections.entries()) {
      const expected = full.outcomes.reduce((metrics, outcome) => {
        const source = outcome.value.sections[index];
        if (!source) return metrics;
        metrics.fighterNormals += BigInt(source.fighterPool.normals) * outcome.weight;
        metrics.fighterCrits += BigInt(source.fighterPool.crits) * outcome.weight;
        metrics.retaliatorNormals += BigInt(source.retaliatorPool.normals) * outcome.weight;
        metrics.retaliatorCrits += BigInt(source.retaliatorPool.crits) * outcome.weight;
        metrics.fighterHealthAfter += BigInt(source.fighterHealthAfter) * outcome.weight;
        metrics.retaliatorHealthAfter += BigInt(source.retaliatorHealthAfter) * outcome.weight;
        metrics.fighterDamage += BigInt(source.fighterDamage) * outcome.weight;
        metrics.retaliatorDamage += BigInt(source.retaliatorDamage) * outcome.weight;
        if (source.fighterHealthAfter === 0) metrics.fighterDeadAfter += outcome.weight;
        if (source.retaliatorHealthAfter === 0) metrics.retaliatorDeadAfter += outcome.weight;
        return metrics;
      }, { fighterNormals: 0n, fighterCrits: 0n, retaliatorNormals: 0n, retaliatorCrits: 0n, fighterHealthAfter: 0n, retaliatorHealthAfter: 0n, fighterDamage: 0n, retaliatorDamage: 0n, fighterDeadAfter: 0n, retaliatorDeadAfter: 0n });
      expect(section).toEqual(expected);
    }
  });
});
