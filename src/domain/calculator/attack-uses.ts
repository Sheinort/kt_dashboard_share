import type { CalculatorTab, SelectedRule } from './types';

export const MAX_ATTACK_USES = 10;
export const PROTECTION_RULE_IDS = new Set(['halveFirstReceivedDamage', 'ignoreFirstNormalDamage', 'ignoreAnyDamage', 'ignoreFirstCriticalDamage']);
export const PROTECTION_SEQUENCE_TOOLTIP = 'Repeated ×Y uses carry unused Ignore and Halve effects without refreshing them. Separate attack rows also carry unused effects. Listing the same effect on a new row refreshes it if it was spent; an unused effect does not stack.';
export const protectionRuleId = (id: string) => id === 'ignoreFirstCriticalDamage' ? 'ignoreAnyDamage' : id;

export function calculatorAttackUses(tab: Pick<CalculatorTab, 'mode' | 'shoot' | 'fight'>) {
  const sections = tab.mode === 'shoot' ? tab.shoot.attacks : tab.fight.fights;
  return sections.flatMap((section, sourceIndex) => section.enabled
    ? Array.from({ length: section.useCount ?? 1 }, (_, index) => ({ sourceIndex, useNumber: index + 1 })) : []);
}

export function previousProtectionRules(rows: readonly { enabled: boolean; rules: readonly SelectedRule[] }[]): ReadonlySet<string> {
  return new Set(rows.filter(row => row.enabled).flatMap(row => row.rules.filter(rule => PROTECTION_RULE_IDS.has(rule.id)).map(rule => protectionRuleId(rule.id))));
}
