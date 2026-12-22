import { CALCULATOR_RULE_OPTIONS, type CalculatorRuleOption, type CalculatorRuleApplicability } from './rule-options';
import { PROTECTION_RULE_IDS, PROTECTION_SEQUENCE_TOOLTIP } from './attack-uses';
export { hasRule } from './rule-options';
export type { CalculatorRuleApplicability } from './rule-options';
export type CalculatorRuleDefinition = CalculatorRuleOption & { description: string; explanation: string };
const HELP: Readonly<Record<string, { description: string; explanation: string }>> = {
  "shootAttacker:puritySeals": {
    "description": "After rerolls, if at least two failures remain, discard one and convert another into a normal hit.",
    "explanation": "Apply once per attack after Punishing and before Rending/Severe. The discarded die is removed from the final pool."
  },
  "fightProfile:puritySeals": {
    "description": "After rerolls, if at least two failures remain, discard one and convert another into a normal hit.",
    "explanation": "Apply once per attack after Punishing and before Rending/Severe. The discarded die is removed from the final pool."
  },
  "fightProfile:punishing": {
    "description": "After rerolls, turn one failure into a normal success when a critical success exists.",
    "explanation": "The critical must exist before Severe; Punishing converts at most one failure."
  },
  "shootAttacker:punishing": {
    "description": "After rerolls, turn one failure into a normal success when a pre-existing critical success exists.",
    "explanation": "The change happens before Severe and cannot be activated by a critical created by Severe."
  },
  "shootAttacker:guidance": {
    "description": "After all rerolls, if any misses remain, turn one into a normal hit; otherwise, turn one normal hit into a critical hit.",
    "explanation": "Guidance checks the rolled pool before Punishing, Purity Seals, Rending, or Severe. Obscured attacks can turn a miss into a normal hit, but cannot create a critical hit."
  },
  "fightProfile:guidance": {
    "description": "After all rerolls, if any misses remain, turn one into a normal hit; otherwise, turn one normal hit into a critical hit.",
    "explanation": "Guidance checks the rolled pool before Punishing, Purity Seals, Rending, or Severe. It applies once per Fight profile roll."
  },
  "shootAttacker:severe": {
    "description": "After Punishing, turn one normal success into a critical when no critical success exists.",
    "explanation": "The new critical can activate Mortal Wounds and Piercing Crits, but cannot activate Punishing."
  },
  "fightProfile:severe": {
    "description": "After Punishing, turn one normal success into a critical when no critical success exists.",
    "explanation": "The new critical is resolved as a critical success in the Fight and cannot activate Punishing."
  },
  "shootAttacker:lethal5": {
    "description": "Successful attack dice showing 5 or 6 are critical successes.",
    "explanation": "The threshold is checked against the final d6 face after rerolls; a successful face below 5 remains normal."
  },
  "shootAttacker:lethal3": {
    "description": "Attack dice showing 3, 4, 5, or 6 are critical successes.",
    "explanation": "The critical threshold is checked against the final d6 face after rerolls."
  },
  "shootAttacker:lethal4": {
    "description": "Successful attack dice showing 4, 5, or 6 are critical successes.",
    "explanation": "The threshold is checked against the final d6 face after rerolls; a successful face below 4 remains normal."
  },
  "shootAttacker:rending": {
    "description": "If you retain a critical success, turn one retained normal success into a critical success.",
    "explanation": "It changes one normal success after the final roll and does not create an additional success."
  },
  "shootAttacker:sanctifiersBlaze": {
    "description": "Once per shooting sequence, a critical strike that deals damage adds 1d3 damage after the attack resolves.",
    "explanation": "The rule is consumed only when a critical strike actually deals damage, so a later attack can still trigger it if an earlier attack did not."
  },
  "shootAttacker:plaguesPoison": {
    "description": "After resolving the shooting attack, deal 1 additional damage if it dealt damage.",
    "explanation": "The bonus is applied once after all attack dice and Mortal Wounds resolve."
  },
  "shootTarget:ignorePiercing": {
    "description": "Ignore both Piercing and Piercing Crits for this attack.",
    "explanation": "The target keeps its full Defence; retained normal and critical saves still apply."
  },
  "shootTarget:reduceDamage": {
    "description": "Reduce each non-Mortal-Wounds damage instance meeting the configured base threshold by 1.",
    "explanation": "The threshold is checked against base damage before any attacker modifier and damage never falls below zero."
  },
  "shootTarget:halveFirstReceivedDamage": {
    "description": "Halve the first non-Mortal-Wounds damage instance received across the sequence.",
    "explanation": "Damage is rounded up; the effect is consumed only by damage that is not ignored by Ignore First Normal Damage."
  },
  "shootTarget:ignoreFirstNormalDamage": {
    "description": "Ignore the first unblocked normal shooting damage instance across the sequence.",
    "explanation": "It does not consume Halve First Received Damage when it ignores a normal instance."
  },
  "fightProfile:fightFirst": {
    "description": "Use the reference Resolve First rule to determine who resolves first after Pre Parry.",
    "explanation": "If only the retaliator has this rule, they act before the fighter. If both have it, normal fighter-first order applies. Fighter-only has no effect."
  },
  "fightProfile:parryFirst": {
    "description": "Before normal resolution, use one retained die for a useful legal parry if one exists.",
    "explanation": "The action is optional and is skipped when no useful parry exists; All Strike always declines it."
  },
  "fightProfile:plusOneFirstStrikeDamage": {
    "description": "Add 1 damage to the first normal or critical strike in this fight section.",
    "explanation": "Parries do not consume the first-strike bonus; the bonus resets for each fight section."
  },
  "fightProfile:brutal": {
    "description": "The opponent can only block with critical successes.",
    "explanation": "Normal parries cannot block this weapon’s successes; critical parries remain legal."
  },
  "fightProfile:lethal5": {
    "description": "Successful attack dice showing 5 or 6 are critical successes.",
    "explanation": "The threshold is checked against the final d6 face after rerolls; a successful face below 5 remains normal."
  },
  "fightProfile:lethal3": {
    "description": "Attack dice showing 3, 4, 5, or 6 are critical successes.",
    "explanation": "The critical threshold is checked against the final d6 face after rerolls."
  },
  "fightProfile:lethal4": {
    "description": "Successful attack dice showing 4, 5, or 6 are critical successes.",
    "explanation": "The threshold is checked against the final d6 face after rerolls; a successful face below 4 remains normal."
  },
  "fightProfile:rending": {
    "description": "If you retain a critical success, turn one retained normal success into a critical success.",
    "explanation": "It changes one normal success after the final roll and does not create an additional success."
  },
  "fightProfile:shock": {
    "description": "The first critical strike in the sequence also discards one opponent success.",
    "explanation": "Discard an unspent normal success if possible; otherwise discard an unspent critical success."
  },
  "fightProfile:strikeOnDeath": {
    "description": "If incapacitated, use remaining attack dice to strike instead of ending the fight.",
    "explanation": "This applies only to Fight sections; an incapacitated operative cannot parry and may use only its remaining dice."
  },
  "fightProfile:saveParry": {
    "description": "A normal success can parry a critical success, and one critical success can parry two dice.",
    "explanation": "Two-die critical parries may remove any combination of two available normal or critical successes."
  },
  "fightProfile:plaguesPoison": {
    "description": "After resolving the fight, deal 1 additional damage if this operative dealt damage.",
    "explanation": "The bonus is applied once after all Fight dice and strikes resolve."
  },
  "fightProfile:reduceDamage": {
    "description": "Reduce each non-Mortal-Wounds damage instance meeting the configured base threshold by 1.",
    "explanation": "The threshold is checked against base damage before attacker modifiers and damage never falls below zero."
  },
  "fightProfile:halveFirstReceivedDamage": {
    "description": "Halve the first non-Mortal-Wounds damage instance received across the fight sequence.",
    "explanation": "Damage is rounded up; the effect is consumed only by damage that is not ignored by Ignore First Normal Damage."
  },
  "fightProfile:ignoreFirstNormalDamage": {
    "description": "Ignore the first normal strike damage instance received across the fight sequence.",
    "explanation": "It does not consume Halve First Received Damage when it ignores a normal strike."
  },
  "shootTarget:ignoreAnyDamage": {
    "description": "Ignore one normal or critical damage instance.",
    "explanation": "The ignore is independent of the normal-only ignore, leaves halving available, and does not prevent Devastating."
  },
  "fightProfile:ignoreAnyDamage": {
    "description": "Ignore one normal or critical damage instance.",
    "explanation": "The ignore is independent of the normal-only ignore, leaves halving available, and does not prevent Devastating. An unused ignore carries forward through the fight sequence."
  }
};
export const CALCULATOR_RULE_CATALOG: readonly CalculatorRuleDefinition[] = CALCULATOR_RULE_OPTIONS.map(option => {
  const help = HELP[option.applicability + ':' + option.id]!;
  return { ...option, ...help, explanation: PROTECTION_RULE_IDS.has(option.id) ? `${help.explanation} ${PROTECTION_SEQUENCE_TOOLTIP}` : help.explanation };
});
export function rulesFor(applicability: CalculatorRuleApplicability): CalculatorRuleDefinition[] { return CALCULATOR_RULE_CATALOG.filter(rule => rule.applicability === applicability); }
export function ruleById(id: string, applicability?: CalculatorRuleApplicability): CalculatorRuleDefinition | undefined { return CALCULATOR_RULE_CATALOG.find(rule => rule.id === id && (!applicability || rule.applicability === applicability)); }
