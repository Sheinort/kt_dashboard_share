import type { SelectedRule } from '../domain/calculator/types';

export type LethalThreshold = 3 | 4 | 5 | 6;

const LETHAL_RULE_THRESHOLDS = {
  lethal3: 3,
  lethal4: 4,
  lethal5: 5,
} as const satisfies Readonly<Record<string, Exclude<LethalThreshold, 6>>>;

const LETHAL_RULE_IDS_BY_THRESHOLD: Readonly<Record<Exclude<LethalThreshold, 6>, string>> = {
  3: 'lethal3',
  4: 'lethal4',
  5: 'lethal5',
};

export function isLegacyLethalRuleId(id: string): id is keyof typeof LETHAL_RULE_THRESHOLDS {
  return Object.prototype.hasOwnProperty.call(LETHAL_RULE_THRESHOLDS, id);
}

export function isLethalRuleId(id: string): boolean {
  return id === 'lethal' || isLegacyLethalRuleId(id);
}

/** Read saved Lethal selections as a control value without changing their stored rule representation. */
export function lethalThresholdFromRules(rules: readonly SelectedRule[]): LethalThreshold {
  let threshold: LethalThreshold = 6;
  for (const rule of rules) {
    if (isLegacyLethalRuleId(rule.id)) threshold = Math.min(threshold, LETHAL_RULE_THRESHOLDS[rule.id]) as LethalThreshold;
    else if (rule.id === 'lethal') {
      const saved = rule.parameters?.threshold;
      // Values outside the current 3+–6+ control range are left untouched and surfaced
      // by RuleFields as a recoverable saved-input issue.
      if (saved === undefined || (saved >= 3 && saved <= 6)) threshold = Math.min(threshold, saved ?? 6) as LethalThreshold;
    }
  }
  return threshold;
}

/** Replace only prior Lethal representations; all unrelated selected rules and parameters are retained verbatim. */
export function rulesWithLethalThreshold(rules: readonly SelectedRule[], threshold: LethalThreshold): SelectedRule[] {
  const retained = rules.filter((rule) => !isLethalRuleId(rule.id));
  if (threshold === 6) return retained;
  return [...retained, { id: LETHAL_RULE_IDS_BY_THRESHOLD[threshold] }];
}
