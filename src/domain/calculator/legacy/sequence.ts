import { calculateFight, fightDenominator, type FightOutcome } from './fight';
import { type DicePool, type ExactDistribution, type Weighted } from './dice-distribution';
import { calculateCriticalThroughSavesMetrics, calculateShootingAttack, type ShootingAttackOutcome } from './shooting';
import type { FightState, ShootState } from '../types';

export type ShootingSectionOutcome = {
  executed: boolean;
  healthAfter: number;
  effectiveDamage: number;
  attacker: DicePool;
  saves: DicePool;
  normalDamageDealt: boolean;
  criticalDamageDealt: boolean;
};

export type ShootingSequenceOutcome = {
  healthAfter: number;
  totalEffectiveDamage: number;
  sections: ShootingSectionOutcome[];
};

export type ShootingSequenceSummaryOutcome = {
  healthAfter: number;
  totalEffectiveDamage: number;
};

export type ShootingSequenceSummarySection = {
  executedWeight: bigint;
  killedWeight: bigint;
  attackerNormals: bigint;
  attackerCrits: bigint;
  normalSaves: bigint;
  criticalSaves: bigint;
  normalDamageDealt: bigint;
  criticalDamageDealt: bigint;
  anyDamageDealt: bigint;
  criticalThroughSaves: bigint;
  incrementalDamage: bigint;
  targetDeadAfter: bigint;
};

export type ShootingSequenceSummary = {
  distribution: ExactDistribution<ShootingSequenceSummaryOutcome>;
  sections: ShootingSequenceSummarySection[];
};

export type FightSectionOutcome = {
  executed: boolean;
  fighterHealthAfter: number;
  retaliatorHealthAfter: number;
  fighterDamage: number;
  retaliatorDamage: number;
  fighterPool: DicePool;
  retaliatorPool: DicePool;
};

export type FightSequenceOutcome = {
  fighterHealth: number;
  retaliatorHealth: number;
  sections: FightSectionOutcome[];
};

/** Compact exact output used by the worker. Section paths are not needed by
 * later fights once their weighted display metrics have been accumulated. */
export type FightSequenceSummaryOutcome = {
  fighterHealth: number;
  retaliatorHealth: number;
};

export type FightSequenceSummarySection = {
  fighterNormals: bigint;
  fighterCrits: bigint;
  retaliatorNormals: bigint;
  retaliatorCrits: bigint;
  fighterHealthAfter: bigint;
  retaliatorHealthAfter: bigint;
  fighterDamage: bigint;
  retaliatorDamage: bigint;
  fighterDeadAfter: bigint;
  retaliatorDeadAfter: bigint;
};

export type FightSequenceSummary = {
  distribution: ExactDistribution<FightSequenceSummaryOutcome>;
  sections: FightSequenceSummarySection[];
};

const emptyPool = (): DicePool => ({ failures: 0, normals: 0, crits: 0 });

function merge<T>(outcomes: Weighted<T>[], key: (value: T) => string): Weighted<T>[] {
  const merged = new Map<string, Weighted<T>>();
  for (const outcome of outcomes) {
    const existing = merged.get(key(outcome.value));
    if (existing) existing.weight += outcome.weight;
    else merged.set(key(outcome.value), { value: outcome.value, weight: outcome.weight });
  }
  return [...merged.values()];
}

function shootSectionKey(section: ShootingSectionOutcome): string {
  return `${section.executed}:${section.healthAfter}:${section.effectiveDamage}:${section.attacker.failures}:${section.attacker.normals}:${section.attacker.crits}:${section.saves.failures}:${section.saves.normals}:${section.saves.crits}:${section.normalDamageDealt ? 1 : 0}:${section.criticalDamageDealt ? 1 : 0}`;
}

function fightSectionKey(section: FightSectionOutcome): string {
  return `${section.executed}:${section.fighterHealthAfter}:${section.retaliatorHealthAfter}:${section.fighterDamage}:${section.retaliatorDamage}:${section.fighterPool.failures}:${section.fighterPool.normals}:${section.fighterPool.crits}:${section.retaliatorPool.failures}:${section.retaliatorPool.normals}:${section.retaliatorPool.crits}`;
}

function shootingOutcomeKey(outcome: ShootingSequenceOutcome): string {
  return `${outcome.healthAfter}:${outcome.totalEffectiveDamage}:${outcome.sections.map(shootSectionKey).join('|')}`;
}

function fightOutcomeKey(outcome: FightSequenceOutcome): string {
  return `${outcome.fighterHealth}:${outcome.retaliatorHealth}:${outcome.sections.map(fightSectionKey).join('|')}`;
}

function toShootingSection(outcome: ShootingAttackOutcome): ShootingSectionOutcome {
  return { executed: true, healthAfter: outcome.healthAfter, effectiveDamage: outcome.effectiveDamage, attacker: outcome.attacker, saves: outcome.saves, normalDamageDealt: outcome.normalDamageDealt, criticalDamageDealt: outcome.criticalDamageDealt };
}

function skippedShootingSection(health: number): ShootingSectionOutcome {
  return { executed: false, healthAfter: health, effectiveDamage: 0, attacker: emptyPool(), saves: emptyPool(), normalDamageDealt: false, criticalDamageDealt: false };
}

function toFightSection(outcome: FightOutcome): FightSectionOutcome {
  return { executed: true, fighterHealthAfter: outcome.fighterHealth, retaliatorHealthAfter: outcome.retaliatorHealth, fighterDamage: outcome.fighterDamage, retaliatorDamage: outcome.retaliatorDamage, fighterPool: outcome.fighterPool, retaliatorPool: outcome.retaliatorPool };
}

function skippedFightSection(fighterHealth: number, retaliatorHealth: number): FightSectionOutcome {
  return { executed: false, fighterHealthAfter: fighterHealth, retaliatorHealthAfter: retaliatorHealth, fighterDamage: 0, retaliatorDamage: 0, fighterPool: emptyPool(), retaliatorPool: emptyPool() };
}

export function calculateShootingSequence(state: ShootState): ExactDistribution<ShootingSequenceOutcome> {
  const enabled = state.attacks.filter((attack) => attack.enabled);
  if (!enabled.length) throw new Error('At least one shooting attack must be enabled.');
  const sectionDenominators = new Map<string, bigint>();
  for (const attack of enabled) sectionDenominators.set(attack.id, calculateShootingAttack(attack, 1).totalWeight);
  const attackDistributionCache = new Map<string, ReturnType<typeof calculateShootingAttack>>();
  const distributionFor = (attack: ShootState['attacks'][number], health: number, consumedTargetRules: readonly string[], consumedAttackerRules: readonly string[]) => {
    const key = `${JSON.stringify(attack)}:${health}:${consumedTargetRules.join(',')}:${consumedAttackerRules.join(',')}`;
    const cached = attackDistributionCache.get(key);
    if (cached) return cached;
    const distribution = calculateShootingAttack(attack, health, new Set(consumedTargetRules), { consumedAttackerRules: new Set(consumedAttackerRules) });
    attackDistributionCache.set(key, distribution);
    return distribution;
  };
  let current: Weighted<{ health: number; totalEffectiveDamage: number; sections: ShootingSectionOutcome[]; consumedTargetRules: string[]; consumedAttackerRules: string[] }>[] = [{ value: { health: state.targetHealth, totalEffectiveDamage: 0, sections: [], consumedTargetRules: [], consumedAttackerRules: [] }, weight: 1n }];
  for (const attack of state.attacks) {
    const denominator = attack.enabled ? sectionDenominators.get(attack.id) ?? 1n : 1n;
    const next: Weighted<{ health: number; totalEffectiveDamage: number; sections: ShootingSectionOutcome[]; consumedTargetRules: string[]; consumedAttackerRules: string[] }>[] = [];
    for (const branch of current) {
      if (!attack.enabled || branch.value.health === 0) {
        next.push({ value: { ...branch.value, sections: [...branch.value.sections, skippedShootingSection(branch.value.health)] }, weight: branch.weight * denominator });
        continue;
      }
      const attackDistribution = distributionFor(attack, branch.value.health, branch.value.consumedTargetRules, branch.value.consumedAttackerRules);
      for (const outcome of attackDistribution.outcomes) next.push({ value: { health: outcome.value.healthAfter, totalEffectiveDamage: branch.value.totalEffectiveDamage + outcome.value.effectiveDamage, sections: [...branch.value.sections, toShootingSection(outcome.value)], consumedTargetRules: outcome.value.consumedTargetRules, consumedAttackerRules: outcome.value.consumedAttackerRules }, weight: branch.weight * outcome.weight });
    }
    current = merge(next, (value) => `${value.health}:${value.totalEffectiveDamage}:${value.consumedTargetRules.join(',')}:${value.consumedAttackerRules.join(',')}:${value.sections.map(shootSectionKey).join('|')}`).map((outcome) => ({ value: outcome.value, weight: outcome.weight }));
  }
  const outcomes = merge(current.map((branch) => ({ value: { healthAfter: branch.value.health, totalEffectiveDamage: branch.value.totalEffectiveDamage, sections: branch.value.sections }, weight: branch.weight })), shootingOutcomeKey);
  const totalWeight = enabled.reduce((product, attack) => product * (sectionDenominators.get(attack.id) ?? 1n), 1n);
  return { outcomes, totalWeight };
}

/**
 * Calculates shooting sequences using only the state needed by later attacks.
 *
 * A full path contains every prior section, so retaining those paths creates a
 * Cartesian-product explosion as attacks are added. The UI only needs the
 * ending-health distribution and weighted per-section metrics, so this version
 * merges equivalent future states while preserving those exact aggregates.
 */
export function calculateShootingSequenceSummary(state: ShootState): ShootingSequenceSummary {
  const enabled = state.attacks.filter((attack) => attack.enabled);
  if (!enabled.length) throw new Error('At least one shooting attack must be enabled.');

  const sectionDenominators = new Map<string, bigint>();
  for (const attack of enabled) sectionDenominators.set(attack.id, calculateShootingAttack(attack, 1).totalWeight);
  const futureDenominators = Array<bigint>(state.attacks.length + 1).fill(1n);
  for (let index = state.attacks.length - 1; index >= 0; index -= 1) {
    const attack = state.attacks[index];
    futureDenominators[index] = (futureDenominators[index + 1] ?? 1n) * (attack?.enabled ? sectionDenominators.get(attack.id) ?? 1n : 1n);
  }

  type SequenceState = { health: number; consumedTargetRules: string[]; consumedAttackerRules: string[] };
  type WeightedState = { value: SequenceState; weight: bigint };
  const stateKey = (value: SequenceState) => `${value.health}:${value.consumedTargetRules.join(',')}:${value.consumedAttackerRules.join(',')}`;
  const currentByKey = new Map<string, WeightedState>([['start', { value: { health: state.targetHealth, consumedTargetRules: [], consumedAttackerRules: [] }, weight: 1n }]]);
  const sectionMetrics = state.attacks.map<ShootingSequenceSummarySection>(() => ({ executedWeight: 0n, killedWeight: 0n, attackerNormals: 0n, attackerCrits: 0n, normalSaves: 0n, criticalSaves: 0n, normalDamageDealt: 0n, criticalDamageDealt: 0n, anyDamageDealt: 0n, criticalThroughSaves: 0n, incrementalDamage: 0n, targetDeadAfter: 0n }));

  const attackDistributionCache = new Map<string, ReturnType<typeof calculateShootingAttack>>();
  const distributionFor = (attack: ShootState['attacks'][number], health: number, consumedTargetRules: readonly string[], consumedAttackerRules: readonly string[]) => {
    const key = `${JSON.stringify(attack)}:${health}:${consumedTargetRules.join(',')}:${consumedAttackerRules.join(',')}`;
    const cached = attackDistributionCache.get(key);
    if (cached) return cached;
    const distribution = calculateShootingAttack(attack, health, new Set(consumedTargetRules), { consumedAttackerRules: new Set(consumedAttackerRules) });
    attackDistributionCache.set(key, distribution);
    return distribution;
  };
  const criticalThroughSavesCache = new Map<string, ReturnType<typeof calculateCriticalThroughSavesMetrics>>();
  const criticalThroughSavesFor = (attack: ShootState['attacks'][number], health: number, consumedTargetRules: readonly string[], consumedAttackerRules: readonly string[]) => {
    const key = `${JSON.stringify(attack)}:${health}:${consumedTargetRules.join(',')}:${consumedAttackerRules.join(',')}`;
    const cached = criticalThroughSavesCache.get(key);
    if (cached) return cached;
    const metrics = calculateCriticalThroughSavesMetrics(attack, health, new Set(consumedTargetRules), new Set(consumedAttackerRules));
    criticalThroughSavesCache.set(key, metrics);
    return metrics;
  };

  for (let index = 0; index < state.attacks.length; index += 1) {
    const attack = state.attacks[index];
    if (!attack) continue;
    const denominator = attack.enabled ? sectionDenominators.get(attack.id) ?? 1n : 1n;
    const nextByKey = new Map<string, WeightedState>();
    const futureDenominator = futureDenominators[index + 1] ?? 1n;
    const addState = (value: SequenceState, weight: bigint) => {
      const key = stateKey(value);
      const existing = nextByKey.get(key);
      if (existing) existing.weight += weight;
      else nextByKey.set(key, { value, weight });
    };
    const addMetrics = (outcome: ShootingSectionOutcome, weight: bigint) => {
      const metrics = sectionMetrics[index];
      if (!metrics) return;
      const fullWeight = weight * futureDenominator;
      if (outcome.executed) {
        metrics.executedWeight += fullWeight;
        if (outcome.healthAfter === 0) metrics.killedWeight += fullWeight;
      }
      metrics.attackerNormals += BigInt(outcome.attacker.normals) * fullWeight;
      metrics.attackerCrits += BigInt(outcome.attacker.crits) * fullWeight;
      metrics.normalSaves += BigInt(outcome.saves.normals) * fullWeight;
      metrics.criticalSaves += BigInt(outcome.saves.crits) * fullWeight;
      if (outcome.normalDamageDealt) metrics.normalDamageDealt += fullWeight;
      if (outcome.criticalDamageDealt) metrics.criticalDamageDealt += fullWeight;
      if (outcome.normalDamageDealt || outcome.criticalDamageDealt) metrics.anyDamageDealt += fullWeight;
      metrics.incrementalDamage += BigInt(outcome.effectiveDamage) * fullWeight;
      if (outcome.healthAfter === 0) metrics.targetDeadAfter += fullWeight;
    };

    for (const branch of currentByKey.values()) {
      if (!attack.enabled || branch.value.health === 0) {
        const skipped = skippedShootingSection(branch.value.health);
        const weight = branch.weight * denominator;
        addMetrics(skipped, weight);
        addState({ ...branch.value }, weight);
        continue;
      }
      const attackDistribution = distributionFor(attack, branch.value.health, branch.value.consumedTargetRules, branch.value.consumedAttackerRules);
      const criticalThroughSaves = criticalThroughSavesFor(attack, branch.value.health, branch.value.consumedTargetRules, branch.value.consumedAttackerRules);
      const metrics = sectionMetrics[index];
      if (metrics) {
        const metricWeight = branch.weight * futureDenominator;
        metrics.criticalThroughSaves += metricWeight * criticalThroughSaves.criticalThroughWeight;
      }
      for (const outcome of attackDistribution.outcomes) {
        const value = toShootingSection(outcome.value);
        const weight = branch.weight * outcome.weight;
        addMetrics(value, weight);
        addState({ health: outcome.value.healthAfter, consumedTargetRules: outcome.value.consumedTargetRules, consumedAttackerRules: outcome.value.consumedAttackerRules }, weight);
      }
    }
    currentByKey.clear();
    for (const [key, value] of nextByKey) currentByKey.set(key, value);
  }

  const endingHealth = new Map<number, bigint>();
  for (const branch of currentByKey.values()) endingHealth.set(branch.value.health, (endingHealth.get(branch.value.health) ?? 0n) + branch.weight);
  const totalWeight = futureDenominators[0] ?? 1n;
  const outcomes = [...endingHealth.entries()].sort(([left], [right]) => left - right).map(([healthAfter, weight]) => ({ value: { healthAfter, totalEffectiveDamage: state.targetHealth - healthAfter }, weight }));
  return { distribution: { outcomes, totalWeight }, sections: sectionMetrics };
}

export function calculateFightSequence(state: FightState): ExactDistribution<FightSequenceOutcome> {
  const enabled = state.fights.filter((fight) => fight.enabled);
  if (!enabled.length) throw new Error('At least one fight must be enabled.');
  const sectionDenominators = new Map<string, bigint>();
  for (const fight of enabled) sectionDenominators.set(fight.id, fightDenominator(fight));
  let current: Weighted<{ fighterHealth: number; retaliatorHealth: number; sections: FightSectionOutcome[]; consumed: { fighter: string[]; retaliator: string[] } }>[] = [{ value: { fighterHealth: state.fighterHealth, retaliatorHealth: state.retaliatorHealth, sections: [], consumed: { fighter: [], retaliator: [] } }, weight: 1n }];
  for (const fight of state.fights) {
    const denominator = fight.enabled ? sectionDenominators.get(fight.id) ?? 1n : 1n;
    const next: Weighted<{ fighterHealth: number; retaliatorHealth: number; sections: FightSectionOutcome[]; consumed: { fighter: string[]; retaliator: string[] } }>[] = [];
    for (const branch of current) {
      if (!fight.enabled || branch.value.fighterHealth === 0 || branch.value.retaliatorHealth === 0) {
        next.push({ value: { ...branch.value, sections: [...branch.value.sections, skippedFightSection(branch.value.fighterHealth, branch.value.retaliatorHealth)] }, weight: branch.weight * denominator });
        continue;
      }
      const fightDistribution = calculateFight(fight, branch.value.fighterHealth, branch.value.retaliatorHealth, state.fighterStrategy, state.retaliatorStrategy, branch.value.consumed);
      for (const outcome of fightDistribution.outcomes) next.push({ value: { fighterHealth: outcome.value.fighterHealth, retaliatorHealth: outcome.value.retaliatorHealth, sections: [...branch.value.sections, toFightSection(outcome.value)], consumed: { fighter: outcome.value.fighterConsumedRules, retaliator: outcome.value.retaliatorConsumedRules } }, weight: branch.weight * outcome.weight });
    }
    current = merge(next, (value) => `${value.fighterHealth}:${value.retaliatorHealth}:${value.consumed.fighter.join(',')}:${value.consumed.retaliator.join(',')}:${value.sections.map(fightSectionKey).join('|')}`).map((outcome) => ({ value: outcome.value, weight: outcome.weight }));
  }
  const outcomes = merge(current.map((branch) => ({ value: { fighterHealth: branch.value.fighterHealth, retaliatorHealth: branch.value.retaliatorHealth, sections: branch.value.sections }, weight: branch.weight })), fightOutcomeKey);
  const totalWeight = enabled.reduce((product, fight) => product * (sectionDenominators.get(fight.id) ?? 1n), 1n);
  return { outcomes, totalWeight };
}

/**
 * Exact fight sequencing with a compact state.  The full sequence above is
 * intentionally retained as a reference implementation for equivalence
 * tests and for callers that need every section path.  This version only
 * keeps health and one-time rule consumption in the live state, while
 * accumulating each displayed section statistic in the full integer weight
 * space.
 */
export function calculateFightSequenceSummary(state: FightState): FightSequenceSummary {
  const enabled = state.fights.filter((fight) => fight.enabled);
  if (!enabled.length) throw new Error('At least one fight must be enabled.');

  const sectionDenominators = new Map<string, bigint>();
  for (const fight of enabled) sectionDenominators.set(fight.id, fightDenominator(fight));

  const futureDenominators = Array<bigint>(state.fights.length + 1).fill(1n);
  for (let index = state.fights.length - 1; index >= 0; index -= 1) {
    const fight = state.fights[index];
    futureDenominators[index] = (futureDenominators[index + 1] ?? 1n) * (fight?.enabled ? sectionDenominators.get(fight.id) ?? 1n : 1n);
  }

  type SequenceState = { fighterHealth: number; retaliatorHealth: number; consumed: { fighter: string[]; retaliator: string[] } };
  type WeightedState = { value: SequenceState; weight: bigint };
  const stateKey = (value: SequenceState) => `${value.fighterHealth}:${value.retaliatorHealth}:${value.consumed.fighter.join(',')}:${value.consumed.retaliator.join(',')}`;
  let currentByKey = new Map<string, WeightedState>([['start', { value: { fighterHealth: state.fighterHealth, retaliatorHealth: state.retaliatorHealth, consumed: { fighter: [], retaliator: [] } }, weight: 1n }]]);
  const sectionMetrics = state.fights.map<FightSequenceSummarySection>(() => ({ fighterNormals: 0n, fighterCrits: 0n, retaliatorNormals: 0n, retaliatorCrits: 0n, fighterHealthAfter: 0n, retaliatorHealthAfter: 0n, fighterDamage: 0n, retaliatorDamage: 0n, fighterDeadAfter: 0n, retaliatorDeadAfter: 0n }));

  for (let index = 0; index < state.fights.length; index += 1) {
    const fight = state.fights[index];
    if (!fight) continue;
    const denominator = fight.enabled ? sectionDenominators.get(fight.id) ?? 1n : 1n;
    const futureDenominator = futureDenominators[index + 1] ?? 1n;
    const nextByKey = new Map<string, WeightedState>();
    const addState = (value: SequenceState, weight: bigint) => {
      const key = stateKey(value);
      const existing = nextByKey.get(key);
      if (existing) existing.weight += weight;
      else nextByKey.set(key, { value, weight });
    };
    const addMetrics = (outcome: FightSectionOutcome, weight: bigint) => {
      const metrics = sectionMetrics[index];
      if (!metrics) return;
      const fullWeight = weight * futureDenominator;
      metrics.fighterNormals += BigInt(outcome.fighterPool.normals) * fullWeight;
      metrics.fighterCrits += BigInt(outcome.fighterPool.crits) * fullWeight;
      metrics.retaliatorNormals += BigInt(outcome.retaliatorPool.normals) * fullWeight;
      metrics.retaliatorCrits += BigInt(outcome.retaliatorPool.crits) * fullWeight;
      metrics.fighterHealthAfter += BigInt(outcome.fighterHealthAfter) * fullWeight;
      metrics.retaliatorHealthAfter += BigInt(outcome.retaliatorHealthAfter) * fullWeight;
      metrics.fighterDamage += BigInt(outcome.fighterDamage) * fullWeight;
      metrics.retaliatorDamage += BigInt(outcome.retaliatorDamage) * fullWeight;
      if (outcome.fighterHealthAfter === 0) metrics.fighterDeadAfter += fullWeight;
      if (outcome.retaliatorHealthAfter === 0) metrics.retaliatorDeadAfter += fullWeight;
    };

    for (const branch of currentByKey.values()) {
      if (!fight.enabled || branch.value.fighterHealth === 0 || branch.value.retaliatorHealth === 0) {
        const skipped = skippedFightSection(branch.value.fighterHealth, branch.value.retaliatorHealth);
        const weight = branch.weight * denominator;
        addMetrics(skipped, weight);
        addState({ ...branch.value }, weight);
        continue;
      }

      const distribution = calculateFight(fight, branch.value.fighterHealth, branch.value.retaliatorHealth, state.fighterStrategy, state.retaliatorStrategy, branch.value.consumed);
      for (const outcome of distribution.outcomes) {
        const value = toFightSection(outcome.value);
        const weight = branch.weight * outcome.weight;
        addMetrics(value, weight);
        addState({ fighterHealth: outcome.value.fighterHealth, retaliatorHealth: outcome.value.retaliatorHealth, consumed: { fighter: outcome.value.fighterConsumedRules, retaliator: outcome.value.retaliatorConsumedRules } }, weight);
      }
    }
    currentByKey = nextByKey;
  }

  const endingHealth = new Map<string, WeightedState>();
  for (const branch of currentByKey.values()) {
    const key = `${branch.value.fighterHealth}:${branch.value.retaliatorHealth}`;
    const existing = endingHealth.get(key);
    if (existing) existing.weight += branch.weight;
    else endingHealth.set(key, branch);
  }
  const outcomes = [...endingHealth.values()]
    .sort((left, right) => left.value.fighterHealth - right.value.fighterHealth || left.value.retaliatorHealth - right.value.retaliatorHealth)
    .map((branch) => ({ value: { fighterHealth: branch.value.fighterHealth, retaliatorHealth: branch.value.retaliatorHealth }, weight: branch.weight }));
  return { distribution: { outcomes, totalWeight: futureDenominators[0] ?? 1n }, sections: sectionMetrics };
}
