import { hasRule } from '../rule-options';
import type { DicePool } from './dice-distribution';
import type { SelectedRule } from '../types';

export function lethalThresholdFor(rules: readonly SelectedRule[]): number | undefined {
  const lethal = rules.find((rule) => rule.id === 'lethal3' || rule.id === 'lethal4' || rule.id === 'lethal5' || rule.id === 'lethal');
  if (!lethal) return undefined;
  if (lethal.id === 'lethal3') return 3;
  if (lethal.id === 'lethal4') return 4;
  if (lethal.id === 'lethal5') return 5;
  return lethal.parameters?.threshold ?? 5;
}

export function applyPostRollWeaponRules(pool: DicePool, rules: readonly SelectedRule[], obscured = false): DicePool {
  if (obscured) return { failures: pool.failures, normals: pool.normals + pool.crits, crits: 0 };
  let next = { ...pool };
  const hasPreExistingCritical = next.crits > 0;
  if (hasRule(rules, 'punishing') && hasPreExistingCritical && next.failures > 0) {
    next = { ...next, failures: next.failures - 1, normals: next.normals + 1 };
  }
  if (hasRule(rules, 'severe') && next.crits === 0 && next.normals > 0) {
    next = { ...next, normals: next.normals - 1, crits: 1 };
  }
  if (hasRule(rules, 'rending') && next.crits > 0 && next.normals > 0) {
    next = { ...next, normals: next.normals - 1, crits: next.crits + 1 };
  }
  return next;
}
