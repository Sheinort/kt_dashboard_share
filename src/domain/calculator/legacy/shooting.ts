import { generateDiceDistribution, type DicePool, type ExactDistribution, type Weighted } from './dice-distribution';
import { hasRule } from '../rule-options';
import type { ShootAttack } from '../types';
import { applyPostRollWeaponRules, lethalThresholdFor } from './weapon-rules';

export type SaveBlockResult = {
  remainingNormals: number;
  remainingCrits: number;
  effectiveDamage: number;
  consumedTargetRules?: string[];
  damageResolution?: DamageResolution;
};

type DamageResolutionOutcome = { effectiveDamage: number; consumedTargetRules: string[]; normalDamageDealt: boolean; criticalDamageDealt: boolean };
type DamageResolution = {
  outcomes: Weighted<DamageResolutionOutcome>[];
  totalWeight: bigint;
  expectedDamageNumerator: bigint;
  expectedDamageDenominator: bigint;
  reductionRollCount: number;
};
type DamageResolverResult = DamageResolution & { effectiveDamage: number; consumedTargetRules?: string[] };
type DamageScore = { numerator: bigint; denominator: bigint };

export type ShootingAttackOutcome = {
  healthAfter: number;
  effectiveDamage: number;
  attacker: DicePool;
  saves: DicePool;
  consumedTargetRules: string[];
  consumedAttackerRules: string[];
  normalDamageDealt: boolean;
  criticalDamageDealt: boolean;
};

type SaveRetentionPlan = {
  normal: number;
  critical: number;
};

type SaveRetentionEvaluation = {
  outcomes: Weighted<ShootingAttackOutcome>[];
  totalWeight: bigint;
  damageNumerator: bigint;
  retainedCount: number;
};

export type SaveBlockObjective = 'damage' | 'critical' | 'normal';

export type CriticalThroughSavesMetrics = {
  criticalThroughWeight: bigint;
  totalWeight: bigint;
};

type SaveBlockComparator = (candidate: SaveBlockResult, current: SaveBlockResult | undefined) => boolean;

export type ShootingCalculationOptions = {
  capDamageAtHealth?: boolean;
  consumedAttackerRules?: ReadonlySet<string>;
};

function poolKey(pool: DicePool): string {
  return `${pool.failures}:${pool.normals}:${pool.crits}`;
}

function addPostResolutionDamage(healthAfter: number, effectiveDamage: number, bonus: number, capDamageAtHealth: boolean): { healthAfter: number; effectiveDamage: number } {
  const applied = capDamageAtHealth ? Math.min(healthAfter, bonus) : bonus;
  return { healthAfter: Math.max(0, healthAfter - applied), effectiveDamage: effectiveDamage + applied };
}

type PostResolutionDamageOutcome = { healthAfter: number; effectiveDamage: number; consumedAttackerRules: string[]; weight: bigint };

function resolvePostResolutionDamage(damageOutcome: DamageResolutionOutcome, mortalWounds: number, healthAfterMortal: number, targetHealth: number, capDamageAtHealth: boolean, consumedAttackerRules: ReadonlySet<string>, hasBlaze: boolean, blazeAvailable: boolean, hasPoison: boolean): PostResolutionDamageOutcome[] {
  const damage = mortalWounds + damageOutcome.effectiveDamage;
  const base = { healthAfter: Math.max(0, healthAfterMortal - damageOutcome.effectiveDamage), effectiveDamage: capDamageAtHealth ? Math.min(targetHealth, damage) : damage };
  const blazeWeightScale = hasBlaze ? 3n : 1n;
  const blazeOutcomes = blazeAvailable && damageOutcome.criticalDamageDealt
    ? [1, 2, 3].map((bonus) => ({ bonus, weight: 1n, consumed: [...consumedAttackerRules, 'sanctifiersBlaze'].sort() }))
    : [{ bonus: 0, weight: blazeWeightScale, consumed: [...consumedAttackerRules].sort() }];
  return blazeOutcomes.map((blaze) => {
    const withBlaze = addPostResolutionDamage(base.healthAfter, base.effectiveDamage, blaze.bonus, capDamageAtHealth);
    const post = addPostResolutionDamage(withBlaze.healthAfter, withBlaze.effectiveDamage, hasPoison && damage > 0 ? 1 : 0, capDamageAtHealth);
    return { healthAfter: post.healthAfter, effectiveDamage: post.effectiveDamage, consumedAttackerRules: blaze.consumed, weight: blaze.weight };
  });
}

function mergeOutcomes(outcomes: Weighted<ShootingAttackOutcome>[]): Weighted<ShootingAttackOutcome>[] {
  const merged = new Map<string, Weighted<ShootingAttackOutcome>>();
  for (const outcome of outcomes) {
    const key = `${outcome.value.healthAfter}:${outcome.value.effectiveDamage}:${poolKey(outcome.value.attacker)}:${poolKey(outcome.value.saves)}:${outcome.value.consumedTargetRules.join(',')}:${outcome.value.consumedAttackerRules.join(',')}:${outcome.value.normalDamageDealt ? 1 : 0}:${outcome.value.criticalDamageDealt ? 1 : 0}`;
    const existing = merged.get(key);
    if (existing) existing.weight += outcome.weight;
    else merged.set(key, { value: outcome.value, weight: outcome.weight });
  }
  return [...merged.values()];
}

function ruleIds(rules: ShootAttack['target']['rules']): Set<string> {
  return new Set(rules.map((rule) => rule.id));
}

function piercingForRoll(attack: ShootAttack, attacker: DicePool, ignoresPiercing: boolean): number {
  if (ignoresPiercing || attack.attacker.piercing <= 0) return 0;
  if (attack.attacker.piercingMode === 'piercingCrits' && attacker.crits === 0) return 0;
  return attack.attacker.piercing;
}

function canReduceDamage(baseDamage: number, kind: 'normal' | 'critical', reduction: ShootAttack['target']['rules'][number] | undefined): boolean {
  const threshold = reduction?.parameters?.threshold;
  return reduction?.mode !== 'none' && threshold !== undefined && baseDamage > 0 && baseDamage >= threshold && (kind === 'normal' || reduction?.mode !== 'normal');
}

function resolveDamageEvents(remainingNormals: number, remainingCrits: number, normalDamage: number, criticalDamage: number, targetRules: ShootAttack['target']['rules'], consumedTargetRules: ReadonlySet<string>, remainingHealth: number, capDamageAtHealth: boolean): DamageResolverResult {
  const reduction = targetRules.find((rule) => rule.id === 'reduceDamage');
  const reductionRoll = reduction?.mode === 'none' ? 0 : reduction?.parameters?.roll ?? 0;
  const events: Array<{ kind: 'normal' | 'critical'; baseDamage: number }> = [
    ...Array.from({ length: remainingCrits }, () => ({ kind: 'critical' as const, baseDamage: criticalDamage })),
    ...Array.from({ length: remainingNormals }, () => ({ kind: 'normal' as const, baseDamage: normalDamage })),
  ];
  const reductionRollCount = events.filter((event) => canReduceDamage(event.baseDamage, event.kind, reduction)).length;
  const outcomes: Weighted<DamageResolutionOutcome>[] = [];
  const visit = (index: number, health: number, effectiveDamage: number, consumedTargetRulesForBranch: ReadonlySet<string>, normalDamageDealt: boolean, criticalDamageDealt: boolean, weight: bigint) => {
    if (index >= events.length || (capDamageAtHealth && health <= 0)) {
      const remainingRolls = reductionRoll >= 2 ? events.slice(index).filter((event) => canReduceDamage(event.baseDamage, event.kind, reduction)).length : 0;
      outcomes.push({ value: { effectiveDamage, consumedTargetRules: [...consumedTargetRulesForBranch].sort(), normalDamageDealt, criticalDamageDealt }, weight: weight * (remainingRolls ? 6n ** BigInt(remainingRolls) : 1n) });
      return;
    }

    const event = events[index]!;
    const reductionCandidate = canReduceDamage(event.baseDamage, event.kind, reduction);
    const next = (damage: number, nextWeight: bigint, nextConsumed: ReadonlySet<string>) => {
      const applied = capDamageAtHealth ? Math.min(health, Math.max(0, damage)) : Math.max(0, damage);
      visit(index + 1, health - applied, effectiveDamage + applied, nextConsumed, normalDamageDealt || (event.kind === 'normal' && applied > 0), criticalDamageDealt || (event.kind === 'critical' && applied > 0), weight * nextWeight);
    };
    const consumed = new Set(consumedTargetRulesForBranch);
    if (event.kind === 'normal' && hasRule(targetRules, 'ignoreFirstNormalDamage') && !consumed.has('ignoreFirstNormalDamage')) {
      consumed.add('ignoreFirstNormalDamage');
      next(0, reductionRoll >= 2 && reductionCandidate ? 6n : 1n, consumed);
      return;
    }
    if (hasRule(targetRules, 'halveFirstReceivedDamage') && !consumed.has('halveFirstReceivedDamage')) {
      consumed.add('halveFirstReceivedDamage');
    }
    const halved = consumed.has('halveFirstReceivedDamage') && !new Set(consumedTargetRulesForBranch).has('halveFirstReceivedDamage');
    const applyModifiers = (baseDamage: number, nextWeight: bigint) => next(halved ? Math.ceil(baseDamage / 2) : baseDamage, nextWeight, consumed);
    if (reductionCandidate && reductionRoll >= 2) {
      applyModifiers(event.baseDamage - 1, BigInt(7 - reductionRoll));
      applyModifiers(event.baseDamage, BigInt(reductionRoll - 1));
      return;
    }
    applyModifiers(reductionCandidate && reductionRoll === 0 ? event.baseDamage - 1 : event.baseDamage, 1n);
  };
  visit(0, remainingHealth, 0, new Set(consumedTargetRules), false, false, 1n);
  const totalWeight = outcomes.reduce((sum, outcome) => sum + outcome.weight, 0n);
  const expectedDamageNumerator = outcomes.reduce((sum, outcome) => sum + BigInt(outcome.value.effectiveDamage) * outcome.weight, 0n);
  const first = outcomes[0]?.value;
  return { effectiveDamage: first?.effectiveDamage ?? 0, consumedTargetRules: first?.consumedTargetRules ?? [...consumedTargetRules].sort(), outcomes, totalWeight, expectedDamageNumerator, expectedDamageDenominator: totalWeight, reductionRollCount };
}

function applyAttackerRules(pool: DicePool, attack: ShootAttack): DicePool {
  return applyPostRollWeaponRules(pool, attack.attacker.rules, attack.target.obscured);
}

function applyObscuredDiscard(pool: DicePool, obscured: boolean): DicePool {
  if (!obscured || pool.normals === 0) return pool;
  return { ...pool, normals: pool.normals - 1 };
}

function enumerateSaveRetentionPlans(effectiveDefence: number, retainedNormalSaves: number, retainedCriticalSaves: number): SaveRetentionPlan[] {
  const plans: SaveRetentionPlan[] = [];
  const maxNormal = Math.min(retainedNormalSaves, effectiveDefence);
  const maxCritical = Math.min(retainedCriticalSaves, effectiveDefence);
  for (let critical = 0; critical <= maxCritical; critical += 1) {
    for (let normal = 0; normal <= Math.min(maxNormal, effectiveDefence - critical); normal += 1) {
      plans.push({ normal, critical });
    }
  }
  return plans;
}

function isBetterSaveRetentionPlan(candidate: SaveRetentionEvaluation, current: SaveRetentionEvaluation | undefined): boolean {
  if (!current) return true;
  const candidateDamage = candidate.damageNumerator * current.totalWeight;
  const currentDamage = current.damageNumerator * candidate.totalWeight;
  if (candidateDamage !== currentDamage) return candidateDamage < currentDamage;
  return candidate.retainedCount > current.retainedCount;
}

/** Enumerates all legal save allocations and returns the best line for the requested objective. */
export function chooseOptimalSaveBlock(attacker: DicePool, saves: DicePool, normalDamage: number, criticalDamage: number, damageResolver?: (remainingNormals: number, remainingCrits: number) => DamageResolverResult, damageScoreResolver?: (resolved: DamageResolverResult) => DamageScore, objective: SaveBlockObjective = 'damage', saveBlockComparator?: SaveBlockComparator): SaveBlockResult {
  let best: SaveBlockResult | undefined;
  let bestScore: { numerator: bigint; denominator: bigint } | undefined;
  for (let criticalSaveToNormal = 0; criticalSaveToNormal <= Math.min(saves.crits, attacker.normals); criticalSaveToNormal += 1) {
    for (let criticalSaveToCritical = 0; criticalSaveToCritical <= Math.min(saves.crits - criticalSaveToNormal, attacker.crits); criticalSaveToCritical += 1) {
      const normalsAfterCriticalSaves = attacker.normals - criticalSaveToNormal;
      const critsAfterCriticalSaves = attacker.crits - criticalSaveToCritical;
      for (let normalSaveToNormal = 0; normalSaveToNormal <= Math.min(saves.normals, normalsAfterCriticalSaves); normalSaveToNormal += 1) {
        const normalSavesRemaining = saves.normals - normalSaveToNormal;
        for (let normalSaveToCritical = 0; normalSaveToCritical <= Math.min(Math.floor(normalSavesRemaining / 2), critsAfterCriticalSaves); normalSaveToCritical += 1) {
          const remainingNormals = normalsAfterCriticalSaves - normalSaveToNormal;
          const remainingCrits = critsAfterCriticalSaves - normalSaveToCritical;
          const resolved = damageResolver ? damageResolver(remainingNormals, remainingCrits) : undefined;
          const effectiveDamage = resolved?.effectiveDamage ?? (remainingNormals * normalDamage + remainingCrits * criticalDamage);
          const candidate: SaveBlockResult = { remainingNormals, remainingCrits, effectiveDamage };
          if (resolved?.consumedTargetRules) candidate.consumedTargetRules = resolved.consumedTargetRules;
          if (resolved) candidate.damageResolution = resolved;
          const score = objective === 'critical'
            ? { numerator: remainingCrits > 0 ? 1n : 0n, denominator: 1n }
            : objective === 'normal'
              ? { numerator: remainingNormals > 0 ? 1n : 0n, denominator: 1n }
              : resolved && damageScoreResolver ? damageScoreResolver(resolved) : undefined;
          const scoreNumerator = score?.numerator ?? resolved?.expectedDamageNumerator ?? BigInt(effectiveDamage);
          const scoreDenominator = score?.denominator ?? resolved?.expectedDamageDenominator ?? 1n;
          const isBetter = saveBlockComparator
            ? saveBlockComparator(candidate, best)
            : !best || !bestScore || scoreNumerator * bestScore.denominator < bestScore.numerator * scoreDenominator;
          if (isBetter) {
            best = candidate;
            bestScore = { numerator: scoreNumerator, denominator: scoreDenominator };
          }
        }
      }
    }
  }
  return best ?? { remainingNormals: attacker.normals, remainingCrits: attacker.crits, effectiveDamage: attacker.normals * normalDamage + attacker.crits * criticalDamage };
}

type SurvivalCriticalPlanEvaluation = {
  survivalWeight: bigint;
  criticalThroughWeight: bigint;
  damageNumerator: bigint;
  totalWeight: bigint;
  retainedCount: number;
};

function compareRatio(leftNumerator: bigint, leftDenominator: bigint, rightNumerator: bigint, rightDenominator: bigint): number {
  const left = leftNumerator * rightDenominator;
  const right = rightNumerator * leftDenominator;
  return left === right ? 0 : left < right ? -1 : 1;
}

function isBetterSurvivalCriticalPlan(candidate: SurvivalCriticalPlanEvaluation, current: SurvivalCriticalPlanEvaluation | undefined): boolean {
  if (!current) return true;
  const survivalComparison = compareRatio(candidate.survivalWeight, candidate.totalWeight, current.survivalWeight, current.totalWeight);
  if (survivalComparison !== 0) return survivalComparison > 0;
  const criticalComparison = compareRatio(candidate.criticalThroughWeight, candidate.totalWeight, current.criticalThroughWeight, current.totalWeight);
  if (criticalComparison !== 0) return criticalComparison < 0;
  const damageComparison = compareRatio(candidate.damageNumerator, candidate.totalWeight, current.damageNumerator, current.totalWeight);
  if (damageComparison !== 0) return damageComparison < 0;
  return candidate.retainedCount > current.retainedCount;
}

function criticalThroughSavesForSurvivalFirst(attack: ShootAttack, targetHealth: number, consumedTargetRules: ReadonlySet<string>, consumedAttackerRules: ReadonlySet<string>): { criticalThroughWeight: bigint; totalWeight: bigint } {
  const attackerDistribution = attackPoolDistribution(attack);
  const targetRules = ruleIds(attack.target.rules);
  const ignoresPiercing = targetRules.has('ignorePiercing');
  const hasMortalWounds = attack.attacker.mortalWounds > 0;
  const normalDamage = attack.attacker.normalDamage;
  const criticalDamage = attack.attacker.criticalDamage;
  const reductionRule = attack.target.rules.find((rule) => rule.id === 'reduceDamage');
  const reductionRoll = reductionRule?.mode === 'none' ? 0 : reductionRule?.parameters?.roll ?? 0;
  const reductionWeightScale = reductionRoll >= 2 ? 6n ** BigInt(attack.attacker.attack) : 1n;
  const hasBlaze = hasRule(attack.attacker.rules, 'sanctifiersBlaze');
  const blazeAvailable = hasBlaze && !consumedAttackerRules.has('sanctifiersBlaze');
  const hasPoison = hasRule(attack.attacker.rules, 'plaguesPoison');
  let criticalThroughWeight = 0n;
  let totalWeight = 0n;

  for (const attackerOutcome of attackerDistribution.outcomes) {
    const attackerPool = attackerOutcome.value;
    const piercing = piercingForRoll(attack, attackerPool, ignoresPiercing);
    const effectiveDefence = Math.max(0, attack.target.defence - piercing);
    const mortalWounds = hasMortalWounds ? attackerPool.crits * attack.attacker.mortalWounds : 0;
    const healthAfterMortal = Math.max(0, targetHealth - mortalWounds);
    const retainedNormalSaves = attack.target.retainedNormalSaves;
    const retainedCriticalSaves = attack.target.retainedCriticalSaves;
    let bestPlan: SurvivalCriticalPlanEvaluation | undefined;

    for (const plan of enumerateSaveRetentionPlans(effectiveDefence, retainedNormalSaves, retainedCriticalSaves)) {
      const rolledDefence = effectiveDefence - plan.normal - plan.critical;
      const saveDistribution = generateDiceDistribution(rolledDefence, attack.target.save, attack.target.rerolls);
      const retainedWeightScale = 6n ** BigInt((plan.normal + plan.critical) * 2);
      let planSurvivalWeight = 0n;
      let planCriticalThroughWeight = 0n;
      let planDamageNumerator = 0n;
      let planTotalWeight = 0n;
      for (const rolledSaves of saveDistribution.outcomes) {
        const saves: DicePool = { failures: rolledSaves.value.failures, normals: rolledSaves.value.normals + plan.normal, crits: rolledSaves.value.crits + plan.critical };
        const saveWeight = rolledSaves.weight * retainedWeightScale;
        if (healthAfterMortal === 0) {
          const mortalOutcome: DamageResolutionOutcome = { effectiveDamage: 0, consumedTargetRules: [...consumedTargetRules], normalDamageDealt: false, criticalDamageDealt: mortalWounds > 0 && attackerPool.crits > 0 };
          for (const post of resolvePostResolutionDamage(mortalOutcome, mortalWounds, healthAfterMortal, targetHealth, true, consumedAttackerRules, hasBlaze, blazeAvailable, hasPoison)) {
            const weight = saveWeight * reductionWeightScale * post.weight;
            planTotalWeight += weight;
            planDamageNumerator += BigInt(post.effectiveDamage) * weight;
          }
          continue;
        }

        const scoreCandidate = (candidate: SaveBlockResult): SurvivalCriticalPlanEvaluation => {
          const resolution = candidate.damageResolution;
          if (!resolution) return { survivalWeight: 0n, criticalThroughWeight: candidate.remainingCrits > 0 ? 1n : 0n, damageNumerator: BigInt(candidate.effectiveDamage), totalWeight: 1n, retainedCount: 0 };
          const resolutionPadding = reductionRoll >= 2 ? 6n ** BigInt(attack.attacker.attack - resolution.reductionRollCount) : 1n;
          let survivalWeight = 0n;
          let criticalWeight = 0n;
          let damageNumerator = 0n;
          let totalWeight = 0n;
          for (const damageOutcome of resolution.outcomes) {
            for (const post of resolvePostResolutionDamage(damageOutcome.value, mortalWounds, healthAfterMortal, targetHealth, true, consumedAttackerRules, hasBlaze, blazeAvailable, hasPoison)) {
              const weight = damageOutcome.weight * resolutionPadding * post.weight;
              totalWeight += weight;
              if (post.healthAfter > 0) survivalWeight += weight;
              if (candidate.remainingCrits > 0) criticalWeight += weight;
              damageNumerator += BigInt(post.effectiveDamage) * weight;
            }
          }
          return { survivalWeight, criticalThroughWeight: criticalWeight, damageNumerator, totalWeight, retainedCount: 0 };
        };
        const objectiveBlocked = chooseOptimalSaveBlock(
          attackerPool,
          saves,
          normalDamage,
          criticalDamage,
          (remainingNormals, remainingCrits) => resolveDamageEvents(remainingNormals, remainingCrits, normalDamage, criticalDamage, attack.target.rules, consumedTargetRules, healthAfterMortal, true),
          undefined,
          'damage',
          (candidate, current) => {
            if (!current) return true;
            const candidateScore = scoreCandidate(candidate);
            const currentScore = scoreCandidate(current);
            const survivalComparison = compareRatio(candidateScore.survivalWeight, candidateScore.totalWeight, currentScore.survivalWeight, currentScore.totalWeight);
            if (survivalComparison !== 0) return survivalComparison > 0;
            const criticalComparison = compareRatio(candidateScore.criticalThroughWeight, candidateScore.totalWeight, currentScore.criticalThroughWeight, currentScore.totalWeight);
            if (criticalComparison !== 0) return criticalComparison < 0;
            return compareRatio(candidateScore.damageNumerator, candidateScore.totalWeight, currentScore.damageNumerator, currentScore.totalWeight) < 0;
          },
        );
        const score = scoreCandidate(objectiveBlocked);
        planSurvivalWeight += saveWeight * score.survivalWeight;
        planCriticalThroughWeight += saveWeight * score.criticalThroughWeight;
        planDamageNumerator += saveWeight * score.damageNumerator;
        planTotalWeight += saveWeight * score.totalWeight;
      }
      const candidate = { survivalWeight: planSurvivalWeight, criticalThroughWeight: planCriticalThroughWeight, damageNumerator: planDamageNumerator, totalWeight: planTotalWeight, retainedCount: plan.normal + plan.critical };
      if (isBetterSurvivalCriticalPlan(candidate, bestPlan)) bestPlan = candidate;
    }

    if (bestPlan) {
      criticalThroughWeight += attackerOutcome.weight * bestPlan.criticalThroughWeight;
      totalWeight += attackerOutcome.weight * bestPlan.totalWeight;
    }
  }

  return { criticalThroughWeight, totalWeight };
}

export function calculateCriticalThroughSavesMetrics(attack: ShootAttack, targetHealth: number, consumedTargetRules: ReadonlySet<string> = new Set(), consumedAttackerRules: ReadonlySet<string> = new Set()): CriticalThroughSavesMetrics {
  if (!Number.isInteger(targetHealth) || targetHealth < 1) throw new Error('Target Health must be a positive integer.');
  const result = criticalThroughSavesForSurvivalFirst(attack, targetHealth, consumedTargetRules, consumedAttackerRules);
  return { criticalThroughWeight: result.criticalThroughWeight, totalWeight: result.totalWeight };
}

function attackPoolDistribution(attack: ShootAttack): ExactDistribution<DicePool> {
  const retained = Math.min(attack.attacker.accurate, attack.attacker.attack);
  const rolled = attack.attacker.attack - retained;
  const retainedIsCritical = attack.attacker.accurateMode === 'criticalAccurate' && !attack.target.obscured;
  const retainedPool: DicePool = retainedIsCritical ? { failures: 0, normals: 0, crits: retained } : { failures: 0, normals: retained, crits: 0 };
  const rolledDistribution = generateDiceDistribution(rolled, attack.attacker.hit, attack.attacker.rerolls, { lethalThreshold: lethalThresholdFor(attack.attacker.rules) });
  return {
    totalWeight: rolledDistribution.totalWeight,
    outcomes: rolledDistribution.outcomes.map((outcome) => ({ value: applyObscuredDiscard(applyAttackerRules({ failures: outcome.value.failures, normals: outcome.value.normals + retainedPool.normals, crits: outcome.value.crits + retainedPool.crits }, attack), attack.target.obscured), weight: outcome.weight })),
  };
}

export function calculateShootingAttack(attack: ShootAttack, targetHealth: number, consumedTargetRules: ReadonlySet<string> = new Set(), options: ShootingCalculationOptions = {}): ExactDistribution<ShootingAttackOutcome> {
  if (!Number.isInteger(targetHealth) || targetHealth < 1) throw new Error('Target Health must be a positive integer.');
  const capDamageAtHealth = options.capDamageAtHealth ?? true;
  const consumedAttackerRules = options.consumedAttackerRules ?? new Set<string>();
  const attackerDistribution = attackPoolDistribution(attack);
  const targetRules = ruleIds(attack.target.rules);
  const ignoresPiercing = targetRules.has('ignorePiercing');
  const outcomes: Weighted<ShootingAttackOutcome>[] = [];
  const hasMortalWounds = attack.attacker.mortalWounds > 0;
  const reductionRule = attack.target.rules.find((rule) => rule.id === 'reduceDamage');
  const reductionRoll = reductionRule?.mode === 'none' ? 0 : reductionRule?.parameters?.roll ?? 0;
  const reductionWeightScale = reductionRoll >= 2 ? 6n ** BigInt(attack.attacker.attack) : 1n;
  const hasBlaze = hasRule(attack.attacker.rules, 'sanctifiersBlaze');
  const blazeAvailable = hasBlaze && !consumedAttackerRules.has('sanctifiersBlaze');
  const hasPoison = hasRule(attack.attacker.rules, 'plaguesPoison');
  for (const attacker of attackerDistribution.outcomes) {
    const piercing = piercingForRoll(attack, attacker.value, ignoresPiercing);
    // Validated user state always supplies the fixed base defence of 3. Keep
    // the value on the attack object for compatibility with pure engine
    // callers that construct test fixtures directly.
    const effectiveDefence = Math.max(0, attack.target.defence - piercing);
    const mortalWounds = hasMortalWounds ? attacker.value.crits * attack.attacker.mortalWounds : 0;
    const healthAfterMortal = Math.max(0, targetHealth - mortalWounds);
    const normalDamage = attack.attacker.normalDamage;
    const criticalDamage = attack.attacker.criticalDamage;
    let bestRetention: SaveRetentionEvaluation | undefined;

    const retainedNormalSaves = attack.target.retainedNormalSaves;
    const retainedCriticalSaves = attack.target.retainedCriticalSaves;
    for (const plan of enumerateSaveRetentionPlans(effectiveDefence, retainedNormalSaves, retainedCriticalSaves)) {
      const rolledDefence = effectiveDefence - plan.normal - plan.critical;
      const saveDistribution = generateDiceDistribution(rolledDefence, attack.target.save, attack.target.rerolls);
      // Retained saves are deterministic, so normalize every plan back to the
      // same effective-Defence denominator before it is combined with attack
      // outcomes. This keeps a retained-vs-rolled choice probability-exact.
      // `generateDiceDistribution` uses 6^(2 * dice) as its exact
      // denominator so one-time reroll branches have room in the same
      // integer weight space. Retaining one die therefore removes two
      // powers of six from the rolled denominator.
      const retainedWeightScale = 6n ** BigInt((plan.normal + plan.critical) * 2);
      const planOutcomes: Weighted<ShootingAttackOutcome>[] = [];
      let damageNumerator = 0n;

      for (const rolledSaves of saveDistribution.outcomes) {
        const saves: DicePool = { failures: rolledSaves.value.failures, normals: rolledSaves.value.normals + plan.normal, crits: rolledSaves.value.crits + plan.critical };
        let value: ShootingAttackOutcome;
        if (healthAfterMortal === 0) {
          const mortalOutcome: DamageResolutionOutcome = { effectiveDamage: 0, consumedTargetRules: [...consumedTargetRules], normalDamageDealt: false, criticalDamageDealt: mortalWounds > 0 && attacker.value.crits > 0 };
          for (const post of resolvePostResolutionDamage(mortalOutcome, mortalWounds, healthAfterMortal, targetHealth, capDamageAtHealth, consumedAttackerRules, hasBlaze, blazeAvailable, hasPoison)) {
            value = { healthAfter: post.healthAfter, effectiveDamage: post.effectiveDamage, attacker: attacker.value, saves: { failures: 0, normals: 0, crits: 0 }, consumedTargetRules: mortalOutcome.consumedTargetRules, consumedAttackerRules: post.consumedAttackerRules, normalDamageDealt: false, criticalDamageDealt: mortalOutcome.criticalDamageDealt };
            const weight = rolledSaves.weight * retainedWeightScale * reductionWeightScale * post.weight;
            planOutcomes.push({ value, weight });
            damageNumerator += BigInt(value.effectiveDamage) * weight;
          }
        } else {
          const scoreResolution = (resolution: DamageResolverResult): DamageScore => {
            let numerator = 0n;
            let denominator = 0n;
            const resolutionPadding = reductionRoll >= 2 ? 6n ** BigInt(attack.attacker.attack - resolution.reductionRollCount) : 1n;
            for (const damageOutcome of resolution.outcomes) {
              for (const post of resolvePostResolutionDamage(damageOutcome.value, mortalWounds, healthAfterMortal, targetHealth, capDamageAtHealth, consumedAttackerRules, hasBlaze, blazeAvailable, hasPoison)) {
                numerator += BigInt(post.effectiveDamage) * damageOutcome.weight * post.weight * resolutionPadding;
                denominator += damageOutcome.weight * post.weight * resolutionPadding;
              }
            }
            return { numerator, denominator };
          };
          const blocked = chooseOptimalSaveBlock(attacker.value, saves, normalDamage, criticalDamage, (remainingNormals, remainingCrits) => resolveDamageEvents(remainingNormals, remainingCrits, normalDamage, criticalDamage, attack.target.rules, consumedTargetRules, healthAfterMortal, capDamageAtHealth), scoreResolution);
          const resolution = blocked.damageResolution;
          if (!resolution) throw new Error('Damage resolution was not produced.');
          const resolutionPadding = reductionRoll >= 2 ? 6n ** BigInt(attack.attacker.attack - resolution.reductionRollCount) : 1n;
          for (const damageOutcome of resolution.outcomes) {
            for (const post of resolvePostResolutionDamage(damageOutcome.value, mortalWounds, healthAfterMortal, targetHealth, capDamageAtHealth, consumedAttackerRules, hasBlaze, blazeAvailable, hasPoison)) {
              value = { healthAfter: post.healthAfter, effectiveDamage: post.effectiveDamage, attacker: attacker.value, saves, consumedTargetRules: damageOutcome.value.consumedTargetRules, consumedAttackerRules: post.consumedAttackerRules, normalDamageDealt: damageOutcome.value.normalDamageDealt, criticalDamageDealt: damageOutcome.value.criticalDamageDealt };
              const weight = rolledSaves.weight * retainedWeightScale * damageOutcome.weight * resolutionPadding * post.weight;
              planOutcomes.push({ value, weight });
              damageNumerator += BigInt(value.effectiveDamage) * weight;
            }
          }
        }
      }

      const evaluation: SaveRetentionEvaluation = {
        outcomes: planOutcomes,
        totalWeight: saveDistribution.totalWeight * retainedWeightScale * reductionWeightScale * (hasBlaze ? 3n : 1n),
        damageNumerator,
        retainedCount: plan.normal + plan.critical,
      };
      if (isBetterSaveRetentionPlan(evaluation, bestRetention)) bestRetention = evaluation;
    }

    for (const outcome of bestRetention?.outcomes ?? []) outcomes.push({ value: outcome.value, weight: attacker.weight * outcome.weight });
  }
  const merged = mergeOutcomes(outcomes);
  const totalWeight = outcomes.reduce((sum, outcome) => sum + outcome.weight, 0n);
  return { outcomes: merged, totalWeight };
}
