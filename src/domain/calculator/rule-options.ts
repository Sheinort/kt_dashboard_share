import type { SelectedRule } from './types';
export type CalculatorRuleApplicability = 'shootAttacker' | 'shootTarget' | 'fightProfile';
export type CalculatorRuleOption = { id: string; name: string; applicability: CalculatorRuleApplicability; approved: boolean; parameter?: { key: string; label: string; min: number; max: number; defaultValue: number } };
/** Compact UI metadata. Detailed engine explanations load with the setting popup. */
export const CALCULATOR_RULE_OPTIONS: readonly CalculatorRuleOption[] = [
  {
    "id": "punishing",
    "name": "Punishing",
    "applicability": "shootAttacker",
    "approved": true
  },
  {
    "id": "puritySeals",
    "name": "Purity Seals",
    "applicability": "shootAttacker",
    "approved": true
  },
  {
    "id": "guidance",
    "name": "Guidance",
    "applicability": "shootAttacker",
    "approved": true
  },
  {
    "id": "severe",
    "name": "Severe",
    "applicability": "shootAttacker",
    "approved": true
  },
  {
    "id": "lethal5",
    "name": "Lethal 5+",
    "applicability": "shootAttacker",
    "approved": true
  },
  {
    "id": "lethal4",
    "name": "Lethal 4+",
    "applicability": "shootAttacker",
    "approved": true
  },
  {
    "id": "lethal3",
    "name": "Lethal 3+",
    "applicability": "shootAttacker",
    "approved": true
  },
  {
    "id": "rending",
    "name": "Rending",
    "applicability": "shootAttacker",
    "approved": true
  },
  {
    "id": "sanctifiersBlaze",
    "name": "Sanctifiers Blaze",
    "applicability": "shootAttacker",
    "approved": true
  },
  {
    "id": "plaguesPoison",
    "name": "Plagues Poison",
    "applicability": "shootAttacker",
    "approved": true
  },
  {
    "id": "ignorePiercing",
    "name": "Ignore Piercing",
    "applicability": "shootTarget",
    "approved": true
  },
  {
    "id": "reduceDamage",
    "name": "Reduce Damage",
    "applicability": "shootTarget",
    "approved": true,
    "parameter": {
      "key": "threshold",
      "label": "Base damage threshold",
      "min": 2,
      "max": 4,
      "defaultValue": 3
    }
  },
  {
    "id": "halveFirstReceivedDamage",
    "name": "Halve First Received Damage",
    "applicability": "shootTarget",
    "approved": true
  },
  {
    "id": "ignoreFirstNormalDamage",
    "name": "Ignore First Normal Damage",
    "applicability": "shootTarget",
    "approved": true
  },
  {
    "id": "fightFirst",
    "name": "Fight First",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "parryFirst",
    "name": "Parry First",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "plusOneFirstStrikeDamage",
    "name": "+1 first-strike damage",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "brutal",
    "name": "Brutal",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "lethal5",
    "name": "Lethal 5+",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "lethal4",
    "name": "Lethal 4+",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "lethal3",
    "name": "Lethal 3+",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "rending",
    "name": "Rending",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "shock",
    "name": "Shock",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "punishing",
    "name": "Punishing",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "guidance",
    "name": "Guidance",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "severe",
    "name": "Severe",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "strikeOnDeath",
    "name": "Strike on Death",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "puritySeals",
    "name": "Purity Seals",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "saveParry",
    "name": "Ratlings Save Parry",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "plaguesPoison",
    "name": "Plagues Poison",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "reduceDamage",
    "name": "Reduce Damage",
    "applicability": "fightProfile",
    "approved": true,
    "parameter": {
      "key": "threshold",
      "label": "Base damage threshold",
      "min": 2,
      "max": 4,
      "defaultValue": 3
    }
  },
  {
    "id": "halveFirstReceivedDamage",
    "name": "Halve First Received Damage",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "ignoreFirstNormalDamage",
    "name": "Ignore First Normal Damage",
    "applicability": "fightProfile",
    "approved": true
  },
  {
    "id": "ignoreAnyDamage",
    "name": "Ignore First Any Damage",
    "applicability": "shootTarget",
    "approved": true
  },
  {
    "id": "ignoreAnyDamage",
    "name": "Ignore First Any Damage",
    "applicability": "fightProfile",
    "approved": true
  }
];
export function rulesFor(applicability: CalculatorRuleApplicability): CalculatorRuleOption[] { return CALCULATOR_RULE_OPTIONS.filter(rule => rule.applicability === applicability); }
export function hasRule(rules: readonly SelectedRule[], id: string): boolean { return rules.some(rule => rule.id === id); }
