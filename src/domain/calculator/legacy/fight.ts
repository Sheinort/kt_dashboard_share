import { generateDiceDistribution, type DicePool, type ExactDistribution, type Weighted } from './dice-distribution';
import { hasRule } from '../rule-options';
import { chooseFixedFightAction, compareUtility, countAvailableDice, isOptimalStrategy, legalFightActions, orderedFightActions, type FightAction, type FightActor, type FightResolutionState, type FightStrategy, utilityFor } from './strategies';
import type { FightProfile, FightSection, FighterStrategy, RetaliatorStrategy } from '../types';
import { applyPostRollWeaponRules, lethalThresholdFor } from './weapon-rules';

export type FightOutcome = {
  fighterHealth: number;
  retaliatorHealth: number;
  fighterDamage: number;
  retaliatorDamage: number;
  fighterPool: DicePool;
  retaliatorPool: DicePool;
  fighterConsumedRules: string[];
  retaliatorConsumedRules: string[];
};

function profileDamage(profile: FightProfile, die: 'normal' | 'critical'): number {
  return die === 'critical' ? profile.criticalDamage : profile.normalDamage;
}

function poolKey(pool: DicePool): string {
  return `${pool.failures}:${pool.normals}:${pool.crits}`;
}

function stateKey(state: FightResolutionState): string {
  return `${state.fighterHealth}|${state.retaliatorHealth}|${poolKey(state.fighterPool)}|${poolKey(state.retaliatorPool)}|${state.turn}|${state.fighterDamage}|${state.retaliatorDamage}|${state.fighterFirstStrikeUsed ? 1 : 0}|${state.retaliatorFirstStrikeUsed ? 1 : 0}|${state.fighterShockUsed ? 1 : 0}|${state.retaliatorShockUsed ? 1 : 0}|${(state.fighterConsumedRules ?? []).join(',')}|${(state.retaliatorConsumedRules ?? []).join(',')}`;
}

function normalizedTurn(state: FightResolutionState): FightResolutionState {
  if (state.fighterHealth === 0 || state.retaliatorHealth === 0) return state;
  const fighterAvailable = countAvailableDice(state, 'fighter') > 0;
  const retaliatorAvailable = countAvailableDice(state, 'retaliator') > 0;
  if (!fighterAvailable && !retaliatorAvailable) return state;
  if (state.turn === 'fighter' && !fighterAvailable && retaliatorAvailable) return { ...state, turn: 'retaliator' };
  if (state.turn === 'retaliator' && !retaliatorAvailable && fighterAvailable) return { ...state, turn: 'fighter' };
  return state;
}

function consume(pool: DicePool, die: 'normal' | 'critical'): DicePool {
  return die === 'normal' ? { ...pool, normals: pool.normals - 1 } : { ...pool, crits: pool.crits - 1 };
}

function removeOpponentDie(pool: DicePool, die: 'normal' | 'critical'): DicePool {
  return die === 'normal' ? { ...pool, normals: pool.normals - 1 } : { ...pool, crits: pool.crits - 1 };
}

function canReduceDamage(baseDamage: number, die: 'normal' | 'critical', reduction: FightProfile['rules'][number] | undefined): boolean {
  const threshold = reduction?.parameters?.threshold;
  return reduction?.mode !== 'none' && threshold !== undefined && baseDamage > 0 && baseDamage >= threshold && (die === 'normal' || reduction?.mode !== 'normal');
}

function applyActionWithReduction(state: FightResolutionState, actor: FightActor, action: FightAction, fighterProfile: FightProfile, retaliatorProfile: FightProfile, reductionAmount: number): FightResolutionState {
  const actorPool = actor === 'fighter' ? state.fighterPool : state.retaliatorPool;
  const opponentPool = actor === 'fighter' ? state.retaliatorPool : state.fighterPool;
  const nextActorPool = consume(actorPool, action.die);
  const targetHealth = actor === 'fighter' ? state.retaliatorHealth : state.fighterHealth;
  const actorProfile = actor === 'fighter' ? fighterProfile : retaliatorProfile;
  const baseDamage = action.kind === 'strike' ? profileDamage(actorProfile, action.die) : 0;
  const firstStrikeUsed = actor === 'fighter' ? state.fighterFirstStrikeUsed ?? false : state.retaliatorFirstStrikeUsed ?? false;
  const firstStrikeBonus = action.kind === 'strike' && !firstStrikeUsed && hasRule(actorProfile.rules, 'plusOneFirstStrikeDamage') ? 1 : 0;
  const targetProfile = actor === 'fighter' ? retaliatorProfile : fighterProfile;
  const targetConsumed = new Set(actor === 'fighter' ? (state.retaliatorConsumedRules ?? []) : (state.fighterConsumedRules ?? []));
  let damageBeforeClamp = action.kind === 'strike' ? Math.max(0, baseDamage + firstStrikeBonus - reductionAmount) : 0;
  if (action.kind === 'strike' && action.die === 'normal' && hasRule(targetProfile.rules, 'ignoreFirstNormalDamage') && !targetConsumed.has('ignoreFirstNormalDamage')) {
    targetConsumed.add('ignoreFirstNormalDamage');
    damageBeforeClamp = 0;
  } else if (action.kind === 'strike' && hasRule(targetProfile.rules, 'halveFirstReceivedDamage') && !targetConsumed.has('halveFirstReceivedDamage')) {
    targetConsumed.add('halveFirstReceivedDamage');
    damageBeforeClamp = Math.ceil(damageBeforeClamp / 2);
  }
  const damage = action.kind === 'strike' ? Math.min(targetHealth, damageBeforeClamp) : 0;
  const targetHealthAfter = targetHealth - damage;
  let nextOpponentPool = action.kind === 'parry' ? removeOpponentDie(opponentPool, action.removes) : opponentPool;
  if (action.kind === 'parry' && action.additionalRemoves) nextOpponentPool = removeOpponentDie(nextOpponentPool, action.additionalRemoves);
  const shockUsed = actor === 'fighter' ? state.fighterShockUsed ?? false : state.retaliatorShockUsed ?? false;
  let nextShockUsed = shockUsed;
  if (action.kind === 'strike' && action.die === 'critical' && hasRule(actorProfile.rules, 'shock') && !shockUsed) {
    if (nextOpponentPool.normals > 0) nextOpponentPool = removeOpponentDie(nextOpponentPool, 'normal');
    else if (nextOpponentPool.crits > 0) nextOpponentPool = removeOpponentDie(nextOpponentPool, 'critical');
    nextShockUsed = true;
  }
  const nextTurn: FightActor = actor === 'fighter' ? 'retaliator' : 'fighter';
  if (actor === 'fighter') return { ...state, fighterPool: nextActorPool, retaliatorPool: nextOpponentPool, retaliatorHealth: targetHealthAfter, fighterDamage: state.fighterDamage + damage, fighterFirstStrikeUsed: firstStrikeUsed || action.kind === 'strike', fighterShockUsed: nextShockUsed, retaliatorConsumedRules: [...targetConsumed].sort(), turn: nextTurn };
  return { ...state, retaliatorPool: nextActorPool, fighterPool: nextOpponentPool, fighterHealth: targetHealthAfter, retaliatorDamage: state.retaliatorDamage + damage, retaliatorFirstStrikeUsed: firstStrikeUsed || action.kind === 'strike', retaliatorShockUsed: nextShockUsed, fighterConsumedRules: [...targetConsumed].sort(), turn: nextTurn };
}

function applyAction(state: FightResolutionState, actor: FightActor, action: FightAction, fighterProfile: FightProfile, retaliatorProfile: FightProfile): FightResolutionState {
  const actorProfile = actor === 'fighter' ? fighterProfile : retaliatorProfile;
  const targetProfile = actor === 'fighter' ? retaliatorProfile : fighterProfile;
  const baseDamage = action.kind === 'strike' ? profileDamage(actorProfile, action.die) : 0;
  const reduction = targetProfile.rules.find((rule) => rule.id === 'reduceDamage');
  const reductionAmount = action.kind === 'strike' && canReduceDamage(baseDamage, action.die, reduction) && (reduction?.parameters?.roll ?? 0) === 0 ? 1 : 0;
  return applyActionWithReduction(state, actor, action, fighterProfile, retaliatorProfile, reductionAmount);
}

type FightActionBranch = { value: FightResolutionState; weight: bigint; reductionRollCount: number };

function applyActionBranches(state: FightResolutionState, actor: FightActor, action: FightAction, fighterProfile: FightProfile, retaliatorProfile: FightProfile): FightActionBranch[] {
  const actorProfile = actor === 'fighter' ? fighterProfile : retaliatorProfile;
  const targetProfile = actor === 'fighter' ? retaliatorProfile : fighterProfile;
  const baseDamage = action.kind === 'strike' ? profileDamage(actorProfile, action.die) : 0;
  const reduction = targetProfile.rules.find((rule) => rule.id === 'reduceDamage');
  const roll = reduction?.mode === 'none' ? 0 : reduction?.parameters?.roll ?? 0;
  const reductionCandidate = canReduceDamage(baseDamage, action.die, reduction);
  if (action.kind !== 'strike' || roll < 2 || !reductionCandidate) return [{ value: applyActionWithReduction(state, actor, action, fighterProfile, retaliatorProfile, roll === 0 && reductionCandidate ? 1 : 0), weight: 1n, reductionRollCount: 0 }];

  const consumed = new Set(actor === 'fighter' ? (state.retaliatorConsumedRules ?? []) : (state.fighterConsumedRules ?? []));
  const ignored = action.die === 'normal' && hasRule(targetProfile.rules, 'ignoreFirstNormalDamage') && !consumed.has('ignoreFirstNormalDamage');
  if (ignored) return [{ value: applyActionWithReduction(state, actor, action, fighterProfile, retaliatorProfile, 0), weight: 6n, reductionRollCount: 1 }];
  return [
    { value: applyActionWithReduction(state, actor, action, fighterProfile, retaliatorProfile, 1), weight: BigInt(7 - roll), reductionRollCount: 1 },
    { value: applyActionWithReduction(state, actor, action, fighterProfile, retaliatorProfile, 0), weight: BigInt(roll - 1), reductionRollCount: 1 },
  ];
}

type FightResolutionBranch = { value: FightResolutionState; weight: bigint };

function mergeStateBranches(branches: FightResolutionBranch[]): FightResolutionBranch[] {
  const merged = new Map<string, FightResolutionBranch>();
  for (const branch of branches) {
    const key = stateKey(branch.value);
    const existing = merged.get(key);
    if (existing) existing.weight += branch.weight;
    else merged.set(key, branch);
  }
  return [...merged.values()];
}

function expectedUtility(branches: readonly FightResolutionBranch[], actor: FightActor, strategy: FightStrategy): number[] {
  const result: number[] = [];
  for (const branch of branches) {
    const utility = utilityFor(actor, strategy, branch.value);
    for (let index = 0; index < utility.length; index += 1) result[index] = (result[index] ?? 0) + utility[index]! * Number(branch.weight);
  }
  return result;
}

function hasRandomReduction(profile: FightProfile): boolean {
  return profile.rules.some((rule) => rule.id === 'reduceDamage' && rule.mode !== 'none' && (rule.parameters?.roll ?? 0) >= 2);
}

function terminalFightBranches(state: FightResolutionState, rollsUsed: number, maxReductionRolls: number): FightResolutionBranch[] {
  return [{ value: state, weight: 6n ** BigInt(Math.max(0, maxReductionRolls - rollsUsed)) }];
}

function applyActionBranchContinuation(branch: FightActionBranch, fighterProfile: FightProfile, retaliatorProfile: FightProfile, fighterStrategy: FighterStrategy, retaliatorStrategy: RetaliatorStrategy, rollsUsed: number, maxReductionRolls: number, memo: Map<string, FightResolutionBranch[]>): FightResolutionBranch[] {
  return solveFightDistribution(branch.value, fighterStrategy, retaliatorStrategy, fighterProfile, retaliatorProfile, rollsUsed + branch.reductionRollCount, maxReductionRolls, memo).map((next) => ({ value: next.value, weight: next.weight * branch.weight }));
}

function solveFightDistribution(state: FightResolutionState, fighterStrategy: FighterStrategy, retaliatorStrategy: RetaliatorStrategy, fighterProfile: FightProfile, retaliatorProfile: FightProfile, rollsUsed: number, maxReductionRolls: number, memo: Map<string, FightResolutionBranch[]>): FightResolutionBranch[] {
  const current = normalizedTurn(state);
  const key = `${stateKey(current)}|reduction-rolls:${rollsUsed}`;
  const cached = memo.get(key);
  if (cached) return cached;
  if (countAvailableDice(current, 'fighter') === 0 && countAvailableDice(current, 'retaliator') === 0) {
    const terminal = terminalFightBranches(current, rollsUsed, maxReductionRolls);
    memo.set(key, terminal);
    return terminal;
  }

  const actor = current.turn;
  const strategy: FightStrategy = actor === 'fighter' ? fighterStrategy : retaliatorStrategy;
  const actorProfile = actor === 'fighter' ? fighterProfile : retaliatorProfile;
  const targetProfile = actor === 'fighter' ? retaliatorProfile : fighterProfile;
  const actions = orderedFightActions(current, actor, targetProfile.rules, actorProfile.rules);
  if (!actions.length) {
    const terminal = terminalFightBranches(current, rollsUsed, maxReductionRolls);
    memo.set(key, terminal);
    return terminal;
  }
  const resolveAction = (action: FightAction) => mergeStateBranches(applyActionBranches(current, actor, action, fighterProfile, retaliatorProfile).flatMap((branch) => applyActionBranchContinuation(branch, fighterProfile, retaliatorProfile, fighterStrategy, retaliatorStrategy, rollsUsed, maxReductionRolls, memo)));
  if (!isOptimalStrategy(strategy)) {
    const fixed = chooseFixedFightAction(current, actor, strategy, actor === 'fighter' ? retaliatorProfile.normalDamage : fighterProfile.normalDamage, actor === 'fighter' ? retaliatorProfile.criticalDamage : fighterProfile.criticalDamage, targetProfile.rules, actorProfile.rules);
    const resolved = resolveAction(fixed ?? actions[0]!);
    memo.set(key, resolved);
    return resolved;
  }

  let best = resolveAction(actions[0]!);
  let bestUtility = expectedUtility(best, actor, strategy);
  for (const action of actions.slice(1)) {
    const candidate = resolveAction(action);
    const utility = expectedUtility(candidate, actor, strategy);
    if (compareUtility(utility, bestUtility) > 0) {
      best = candidate;
      bestUtility = utility;
    }
  }
  memo.set(key, best);
  return best;
}

function resolvePreGroupDistribution(state: FightResolutionState, actor: FightActor, profile: FightProfile, strategy: FightStrategy, opponentProfile: FightProfile, rollsUsed: number, continuation: (state: FightResolutionState, rollsUsed: number) => FightResolutionBranch[]): FightResolutionBranch[] {
  const rules = canonicalPreRules(profile);
  const choose = (ruleIndex: number, current: FightResolutionState, currentRollsUsed: number): FightResolutionBranch[] => {
    if (ruleIndex >= rules.length) return continuation({ ...current, turn: 'fighter' }, currentRollsUsed);
    const rule = rules[ruleIndex]!;
    const choices = preActionChoices(current, actor, rule, strategy, opponentProfile.normalDamage, opponentProfile.criticalDamage, opponentProfile.rules, profile.rules);
    const resolveChoice = (action: FightAction | undefined) => (action ? applyActionBranches(current, actor, action, actor === 'fighter' ? profile : opponentProfile, actor === 'fighter' ? opponentProfile : profile) : [{ value: current, weight: 1n, reductionRollCount: 0 }]).flatMap((branch) => choose(ruleIndex + 1, branch.value, currentRollsUsed + branch.reductionRollCount).map((next) => ({ value: next.value, weight: next.weight * branch.weight })));
    const candidates = choices.map(resolveChoice);
    if (!isOptimalStrategy(strategy)) return mergeStateBranches(candidates[0] ?? []);
    let best = candidates[0] ?? [];
    let bestUtility = expectedUtility(best, actor, strategy);
    for (const candidate of candidates.slice(1)) {
      const utility = expectedUtility(candidate, actor, strategy);
      if (compareUtility(utility, bestUtility) > 0) {
        best = candidate;
        bestUtility = utility;
      }
    }
    return mergeStateBranches(best);
  };
  return choose(0, state, rollsUsed);
}

function canonicalPreRules(profile: FightProfile): Array<'fightFirst' | 'parryFirst'> {
  return (['fightFirst', 'parryFirst'] as const).filter((id) => hasRule(profile.rules, id));
}

function preActionChoices(state: FightResolutionState, actor: FightActor, rule: 'fightFirst' | 'parryFirst', strategy: FightStrategy, normalDamage: number, criticalDamage: number, opponentRules: FightProfile['rules'], actorRules: FightProfile['rules']): Array<FightAction | undefined> {
  const actions = legalFightActions(state, actor, opponentRules, actorRules);
  const parries = actions.filter((action): action is Extract<FightAction, { kind: 'parry' }> => action.kind === 'parry');
  if (rule === 'parryFirst') {
    if (strategy === 'allStrike') return [undefined];
    if (strategy === 'parryWhenPossible') return parries.length ? [chooseFixedFightAction(state, actor, strategy, normalDamage, criticalDamage, opponentRules, actorRules)] : [undefined];
    return [...parries, undefined];
  }
  if (strategy === 'allStrike') return [chooseFixedFightAction(state, actor, strategy, normalDamage, criticalDamage, opponentRules, actorRules)];
  if (strategy === 'parryWhenPossible') return [parries.length ? chooseFixedFightAction(state, actor, strategy, normalDamage, criticalDamage, opponentRules, actorRules) : (actions.find((action) => action.kind === 'strike' && action.die === 'critical') ?? actions.find((action) => action.kind === 'strike'))];
  return [...actions, undefined];
}

function applyPreAction(state: FightResolutionState, actor: FightActor, action: FightAction | undefined, fighterProfile: FightProfile, retaliatorProfile: FightProfile): FightResolutionState {
  if (!action) return state;
  return { ...applyAction(state, actor, action, fighterProfile, retaliatorProfile), turn: actor };
}

function resolvePreGroup(state: FightResolutionState, actor: FightActor, profile: FightProfile, strategy: FightStrategy, opponentProfile: FightProfile, continuation: (state: FightResolutionState) => FightResolutionState): FightResolutionState {
  const rules = canonicalPreRules(profile);
  const actorDamageProfile = profile;
  const opponentDamageProfile = opponentProfile;
  const choose = (ruleIndex: number, current: FightResolutionState): FightResolutionState => {
    if (ruleIndex >= rules.length) return continuation({ ...current, turn: 'fighter' });
    const rule = rules[ruleIndex]!;
    const choices = preActionChoices(current, actor, rule, strategy, opponentDamageProfile.normalDamage, opponentDamageProfile.criticalDamage, opponentDamageProfile.rules, profile.rules);
    let best: FightResolutionState | undefined;
    let bestUtility: number[] | undefined;
    for (const action of choices) {
      const result = choose(ruleIndex + 1, applyPreAction(current, actor, action, actorDamageProfile, opponentDamageProfile));
      const utility = isOptimalStrategy(strategy) ? utilityFor(actor, strategy, result) : [];
      if (!best || (isOptimalStrategy(strategy) && compareUtility(utility, bestUtility ?? []) > 0)) {
        best = result;
        bestUtility = utility;
      }
    }
    return best ?? current;
  };
  return choose(0, state);
}

function solveFight(state: FightResolutionState, fighterStrategy: FighterStrategy, retaliatorStrategy: RetaliatorStrategy, fighterProfile: FightProfile, retaliatorProfile: FightProfile, memo: Map<string, FightResolutionState>): FightResolutionState {
  const current = normalizedTurn(state);
  const key = stateKey(current);
  const cached = memo.get(key);
  if (cached) return cached;
  if (countAvailableDice(current, 'fighter') === 0 && countAvailableDice(current, 'retaliator') === 0) {
    memo.set(key, current);
    return current;
  }
  const actor = current.turn;
  const strategy: FightStrategy = actor === 'fighter' ? fighterStrategy : retaliatorStrategy;
  const actorProfile = actor === 'fighter' ? fighterProfile : retaliatorProfile;
  const targetProfile = actor === 'fighter' ? retaliatorProfile : fighterProfile;
  const actions = orderedFightActions(current, actor, targetProfile.rules, actorProfile.rules);
  if (!actions.length) {
    memo.set(key, current);
    return current;
  }

  if (!isOptimalStrategy(strategy)) {
    const fixed = chooseFixedFightAction(current, actor, strategy, actor === 'fighter' ? retaliatorProfile.normalDamage : fighterProfile.normalDamage, actor === 'fighter' ? retaliatorProfile.criticalDamage : fighterProfile.criticalDamage, targetProfile.rules, actorProfile.rules);
    const result = solveFight(applyAction(current, actor, fixed ?? actions[0]!, fighterProfile, retaliatorProfile), fighterStrategy, retaliatorStrategy, fighterProfile, retaliatorProfile, memo);
    memo.set(key, result);
    return result;
  }

  let best: FightResolutionState | undefined;
  let bestUtility: number[] | undefined;
  for (const action of actions) {
    const result = solveFight(applyAction(current, actor, action, fighterProfile, retaliatorProfile), fighterStrategy, retaliatorStrategy, fighterProfile, retaliatorProfile, memo);
    const utility = utilityFor(actor, strategy, result);
    if (!best || compareUtility(utility, bestUtility ?? []) > 0) {
      best = result;
      bestUtility = utility;
    }
  }
  const resolved = best ?? current;
  memo.set(key, resolved);
  return resolved;
}

export function resolveFightFromPools(fighterPool: DicePool, retaliatorPool: DicePool, fighterHealth: number, retaliatorHealth: number, fighterStrategy: FighterStrategy, retaliatorStrategy: RetaliatorStrategy, fighterProfile: FightProfile, retaliatorProfile: FightProfile, consumed?: { fighter: readonly string[]; retaliator: readonly string[] }): FightOutcome {
  const initial: FightResolutionState = { fighterHealth, retaliatorHealth, fighterPool, retaliatorPool, turn: 'fighter', fighterDamage: 0, retaliatorDamage: 0, fighterFirstStrikeUsed: false, retaliatorFirstStrikeUsed: false, fighterShockUsed: false, retaliatorShockUsed: false, fighterConsumedRules: [...(consumed?.fighter ?? [])], retaliatorConsumedRules: [...(consumed?.retaliator ?? [])] };
  const normalResolution = (state: FightResolutionState) => solveFight({ ...state, turn: 'fighter' }, fighterStrategy, retaliatorStrategy, fighterProfile, retaliatorProfile, new Map());
  const result = resolvePreGroup(initial, 'fighter', fighterProfile, fighterStrategy, retaliatorProfile, (state) => resolvePreGroup(state, 'retaliator', retaliatorProfile, retaliatorStrategy, fighterProfile, normalResolution));
  return applyFightPoison(fightOutcomeFromState(result, fighterPool, retaliatorPool), fighterProfile, retaliatorProfile);
}

function fightOutcomeFromState(result: FightResolutionState, fighterPool: DicePool, retaliatorPool: DicePool): FightOutcome {
  return { fighterHealth: result.fighterHealth, retaliatorHealth: result.retaliatorHealth, fighterDamage: result.fighterDamage, retaliatorDamage: result.retaliatorDamage, fighterPool, retaliatorPool, fighterConsumedRules: result.fighterConsumedRules ?? [], retaliatorConsumedRules: result.retaliatorConsumedRules ?? [] };
}

function applyFightPoison(outcome: FightOutcome, fighterProfile: FightProfile, retaliatorProfile: FightProfile): FightOutcome {
  const fighterPoison = hasRule(fighterProfile.rules, 'plaguesPoison') && outcome.fighterDamage > 0 ? Math.min(outcome.retaliatorHealth, 1) : 0;
  const retaliatorPoison = hasRule(retaliatorProfile.rules, 'plaguesPoison') && outcome.retaliatorDamage > 0 ? Math.min(outcome.fighterHealth, 1) : 0;
  return {
    ...outcome,
    retaliatorHealth: outcome.retaliatorHealth - fighterPoison,
    fighterHealth: outcome.fighterHealth - retaliatorPoison,
    fighterDamage: outcome.fighterDamage + fighterPoison,
    retaliatorDamage: outcome.retaliatorDamage + retaliatorPoison,
  };
}

function resolveFightDistributionFromPools(fighterPool: DicePool, retaliatorPool: DicePool, fighterHealth: number, retaliatorHealth: number, fighterStrategy: FighterStrategy, retaliatorStrategy: RetaliatorStrategy, fighterProfile: FightProfile, retaliatorProfile: FightProfile, consumed?: { fighter: readonly string[]; retaliator: readonly string[] }): ExactDistribution<FightOutcome> {
  const maxReductionRolls = hasRandomReduction(fighterProfile) || hasRandomReduction(retaliatorProfile) ? fighterProfile.attack + retaliatorProfile.attack : 0;
  const initial: FightResolutionState = { fighterHealth, retaliatorHealth, fighterPool, retaliatorPool, turn: 'fighter', fighterDamage: 0, retaliatorDamage: 0, fighterFirstStrikeUsed: false, retaliatorFirstStrikeUsed: false, fighterShockUsed: false, retaliatorShockUsed: false, fighterConsumedRules: [...(consumed?.fighter ?? [])], retaliatorConsumedRules: [...(consumed?.retaliator ?? [])] };
  const memo = new Map<string, FightResolutionBranch[]>();
  const normalResolution = (state: FightResolutionState, rollsUsed: number) => solveFightDistribution({ ...state, turn: 'fighter' }, fighterStrategy, retaliatorStrategy, fighterProfile, retaliatorProfile, rollsUsed, maxReductionRolls, memo);
  const result = resolvePreGroupDistribution(initial, 'fighter', fighterProfile, fighterStrategy, retaliatorProfile, 0, (state, rollsUsed) => resolvePreGroupDistribution(state, 'retaliator', retaliatorProfile, retaliatorStrategy, fighterProfile, rollsUsed, normalResolution));
  const outcomes = result.map((branch) => ({ value: applyFightPoison(fightOutcomeFromState(branch.value, fighterPool, retaliatorPool), fighterProfile, retaliatorProfile), weight: branch.weight }));
  return { outcomes, totalWeight: 6n ** BigInt(maxReductionRolls) };
}

function mergeOutcomes(outcomes: Weighted<FightOutcome>[]): Weighted<FightOutcome>[] {
  const merged = new Map<string, Weighted<FightOutcome>>();
  for (const outcome of outcomes) {
    const key = `${outcome.value.fighterHealth}:${outcome.value.retaliatorHealth}:${outcome.value.fighterDamage}:${outcome.value.retaliatorDamage}:${poolKey(outcome.value.fighterPool)}:${poolKey(outcome.value.retaliatorPool)}:${outcome.value.fighterConsumedRules.join(',')}:${outcome.value.retaliatorConsumedRules.join(',')}`;
    const existing = merged.get(key);
    if (existing) existing.weight += outcome.weight;
    else merged.set(key, { value: outcome.value, weight: outcome.weight });
  }
  return [...merged.values()];
}

export function calculateFight(section: FightSection, fighterHealth: number, retaliatorHealth: number, fighterStrategy: FighterStrategy, retaliatorStrategy: RetaliatorStrategy, consumed?: { fighter: readonly string[]; retaliator: readonly string[] }): ExactDistribution<FightOutcome> {
  const fighterDistribution = generateDiceDistribution(section.fighter.attack, section.fighter.hit, section.fighter.rerolls, { lethalThreshold: lethalThresholdFor(section.fighter.rules) });
  const retaliatorDistribution = generateDiceDistribution(section.retaliator.attack, section.retaliator.hit, section.retaliator.rerolls, { lethalThreshold: lethalThresholdFor(section.retaliator.rules) });
  const outcomes: Weighted<FightOutcome>[] = [];
  const maxReductionRolls = hasRandomReduction(section.fighter) || hasRandomReduction(section.retaliator) ? section.fighter.attack + section.retaliator.attack : 0;
  for (const fighter of fighterDistribution.outcomes) for (const retaliator of retaliatorDistribution.outcomes) {
    const fighterPool = applyPostRollWeaponRules(fighter.value, section.fighter.rules);
    const retaliatorPool = applyPostRollWeaponRules(retaliator.value, section.retaliator.rules);
    const resolution = resolveFightDistributionFromPools(fighterPool, retaliatorPool, fighterHealth, retaliatorHealth, fighterStrategy, retaliatorStrategy, section.fighter, section.retaliator, consumed);
    for (const outcome of resolution.outcomes) outcomes.push({ value: outcome.value, weight: fighter.weight * retaliator.weight * outcome.weight });
  }
  const merged = mergeOutcomes(outcomes);
  return { outcomes: merged, totalWeight: fighterDistribution.totalWeight * retaliatorDistribution.totalWeight * (6n ** BigInt(maxReductionRolls)) };
}

/** Computes the exact sequence weight space without resolving every fight state. */
export function fightDenominator(section: FightSection): bigint {
  const reductionRolls = hasRandomReduction(section.fighter) || hasRandomReduction(section.retaliator)
    ? section.fighter.attack + section.retaliator.attack
    : 0;
  return 6n ** BigInt(section.fighter.attack * 2 + section.retaliator.attack * 2 + reductionRolls);
}
