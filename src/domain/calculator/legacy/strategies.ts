import type { DicePool } from './dice-distribution';
import { hasRule } from '../rule-options';
import type { FighterStrategy, RetaliatorStrategy, SelectedRule } from '../types';

export type FightActor = 'fighter' | 'retaliator';

export type FightAction =
  | { kind: 'strike'; die: 'normal' | 'critical' }
  | { kind: 'parry'; die: 'normal' | 'critical'; removes: 'normal' | 'critical'; additionalRemoves?: 'normal' | 'critical' };

export type FightResolutionState = {
  fighterHealth: number;
  retaliatorHealth: number;
  fighterPool: DicePool;
  retaliatorPool: DicePool;
  turn: FightActor;
  fighterDamage: number;
  retaliatorDamage: number;
  fighterFirstStrikeUsed?: boolean;
  retaliatorFirstStrikeUsed?: boolean;
  fighterShockUsed?: boolean;
  retaliatorShockUsed?: boolean;
  fighterConsumedRules?: string[];
  retaliatorConsumedRules?: string[];
};

export type FightStrategy = FighterStrategy | RetaliatorStrategy;

function poolCount(pool: DicePool): number {
  return pool.normals + pool.crits;
}

export function legalFightActions(state: FightResolutionState, actor: FightActor, opponentRules: readonly SelectedRule[] = [], actorRules: readonly SelectedRule[] = []): FightAction[] {
  const own = actor === 'fighter' ? state.fighterPool : state.retaliatorPool;
  const opponent = actor === 'fighter' ? state.retaliatorPool : state.fighterPool;
  const actions: FightAction[] = [];
  if (own.normals > 0) actions.push({ kind: 'strike', die: 'normal' });
  if (own.crits > 0) actions.push({ kind: 'strike', die: 'critical' });
  const ownHealth = actor === 'fighter' ? state.fighterHealth : state.retaliatorHealth;
  if (ownHealth === 0) return hasRule(actorRules, 'strikeOnDeath') ? actions : [];
  if (own.normals > 0 && opponent.normals > 0 && !hasRule(opponentRules, 'brutal')) actions.push({ kind: 'parry', die: 'normal', removes: 'normal' });
  if (own.normals > 0 && opponent.crits > 0 && hasRule(actorRules, 'saveParry') && !hasRule(opponentRules, 'brutal')) actions.push({ kind: 'parry', die: 'normal', removes: 'critical' });
  if (own.crits > 0 && opponent.normals > 0) actions.push({ kind: 'parry', die: 'critical', removes: 'normal' });
  if (own.crits > 0 && opponent.crits > 0) actions.push({ kind: 'parry', die: 'critical', removes: 'critical' });
  if (hasRule(actorRules, 'saveParry') && own.crits > 0) {
    const opponentDice: Array<'normal' | 'critical'> = [
      ...Array.from({ length: opponent.normals }, () => 'normal' as const),
      ...Array.from({ length: opponent.crits }, () => 'critical' as const),
    ];
    for (let first = 0; first < opponentDice.length; first += 1) {
      for (let second = first + 1; second < opponentDice.length; second += 1) {
        const removes = opponentDice[first]!;
        const additionalRemoves = opponentDice[second]!;
        if (removes === additionalRemoves && (removes === 'normal' ? opponent.normals < 2 : opponent.crits < 2)) continue;
        actions.push({ kind: 'parry', die: 'critical', removes, additionalRemoves });
      }
    }
  }
  return actions;
}

export function orderedFightActions(state: FightResolutionState, actor: FightActor, opponentRules: readonly SelectedRule[] = [], actorRules: readonly SelectedRule[] = []): FightAction[] {
  const actions = legalFightActions(state, actor, opponentRules, actorRules);
  const opponent = actor === 'fighter' ? state.retaliatorPool : state.fighterPool;
  const strikes = actions.filter((action) => action.kind === 'strike');
  const preferredDie: 'normal' | 'critical' = opponent.crits > 0 ? 'critical' : 'normal';
  const orderedStrikes = [...strikes].sort((left, right) => (left.die === preferredDie ? -1 : right.die === preferredDie ? 1 : 0));
  return [...orderedStrikes, ...actions.filter((action) => action.kind !== 'strike')];
}

export function chooseFixedFightAction(state: FightResolutionState, actor: FightActor, strategy: FightStrategy, normalDamage: number, criticalDamage: number, opponentRules: readonly SelectedRule[] = [], actorRules: readonly SelectedRule[] = []): FightAction | undefined {
  const actions = orderedFightActions(state, actor, opponentRules, actorRules);
  if (!actions.length) return undefined;
  if (strategy === 'allStrike' || strategy === 'killPriority' || strategy === 'mitigationPriority' || strategy === 'damagePriority') {
    if (strategy === 'allStrike') return actions.find((action) => action.kind === 'strike');
    return undefined;
  }
  const parries = actions.filter((action): action is Extract<FightAction, { kind: 'parry' }> => action.kind === 'parry');
  if (parries.length) {
    return [...parries].sort((left, right) => {
      const damageFor = (die: 'normal' | 'critical') => die === 'critical' ? criticalDamage : normalDamage;
      const leftThreat = damageFor(left.removes) + (left.additionalRemoves ? damageFor(left.additionalRemoves) : 0);
      const rightThreat = damageFor(right.removes) + (right.additionalRemoves ? damageFor(right.additionalRemoves) : 0);
      return rightThreat - leftThreat;
    })[0];
  }
  return actions.find((action) => action.kind === 'strike');
}

export function compareUtility(left: readonly number[], right: readonly number[]): number {
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export function utilityFor(actor: FightActor, strategy: FightStrategy, state: FightResolutionState): number[] {
  if (actor === 'fighter') {
    if (strategy === 'killPriority') return [state.retaliatorHealth === 0 ? 1 : 0, state.retaliatorHealth === 0 ? state.fighterHealth : state.fighterDamage, state.fighterHealth];
    if (strategy === 'mitigationPriority') return [state.fighterHealth > 0 ? 1 : 0, state.fighterHealth, state.fighterDamage];
    return [state.fighterHealth > 0 ? 1 : 0, state.fighterDamage, state.fighterHealth];
  }
  if (strategy === 'mitigationPriority') return [state.retaliatorHealth > 0 ? 1 : 0, state.retaliatorHealth, state.retaliatorDamage];
  return [state.retaliatorHealth > 0 ? 1 : 0, state.retaliatorDamage, state.retaliatorHealth];
}

export function isOptimalStrategy(strategy: FightStrategy): boolean {
  return strategy === 'killPriority' || strategy === 'mitigationPriority' || strategy === 'damagePriority';
}

export function countAvailableDice(state: FightResolutionState, actor: FightActor): number {
  return poolCount(actor === 'fighter' ? state.fighterPool : state.retaliatorPool);
}
