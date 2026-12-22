import { rulesFor, type CalculatorRuleApplicability } from '../domain/calculator/rule-options';
import type { CalculatorTarget, CalculatorWeapon, FightProfile, RerollState, SelectedRule, ShootAttacker } from '../domain/calculator/types';
import type { CalculatorProfileDetail } from './CalculatorProfileCombobox';

export function clonePresetRules(rules: SelectedRule[]): SelectedRule[] {
  return rules.map((rule) => ({ ...rule, parameters: rule.parameters ? { ...rule.parameters } : undefined }));
}

export function formatRerollDetails(rerolls: RerollState): string {
  return [
    rerolls.basic > 0 ? `Reroll ×${rerolls.basic}` : '',
    rerolls.balanced ? 'Balanced' : '',
    rerolls.ceaseless ? 'Ceaseless' : '',
    rerolls.relentless ? 'Relentless' : '',
    rerolls.critFishRelentless ? 'Crit Fish Relentless' : '',
  ].filter(Boolean).join(', ');
}

export function formatReduceRule(rule: SelectedRule | undefined): string {
  if (!rule || rule.mode === 'none') return '';
  const roll = rule.parameters?.roll ?? 0;
  const threshold = rule.parameters?.threshold ?? 3;
  return `${rule.mode === 'normal' ? 'Reduce normal' : 'Reduce all'} ${roll === 0 ? '⟲' : `${roll}+`} ${threshold}↑`;
}

function formatSpecialRule(rule: SelectedRule, applicability: CalculatorRuleApplicability): string {
  if (rule.id === 'reduceDamage') return formatReduceRule(rule);
  if (rule.id === 'ignorePiercing') return '';
  const definition = rulesFor(applicability).find((candidate) => candidate.id === rule.id);
  const name = definition?.name ?? rule.id;
  const parameter = definition?.parameter;
  const parameterValue = parameter ? rule.parameters?.[parameter.key] ?? parameter.defaultValue : undefined;
  const parameters = parameterValue === undefined
    ? Object.entries(rule.parameters ?? {}).map(([key, value]) => `${key} ${value}`)
    : [`${parameterValue}+`];
  const quantity = rule.quantity && rule.quantity > 1 ? `×${rule.quantity}` : '';
  return [name, ...parameters, quantity].filter(Boolean).join(' ');
}

function activeRuleDetails(rules: SelectedRule[], applicability: CalculatorRuleApplicability): string[] {
  return rules.map((rule) => formatSpecialRule(rule, applicability)).filter(Boolean);
}

function weaponStats(profile: ShootAttacker | FightProfile): string {
  return `A ${profile.attack}  WS ${profile.hit}+  DMG ${profile.normalDamage}/${profile.criticalDamage}`;
}

function rangedDetails(weapon: Extract<CalculatorWeapon, { mode: 'shoot' }>): CalculatorProfileDetail {
  const profile = weapon.profile;
  const optionalStats = [
    profile.mortalWounds > 0 ? `MW ${profile.mortalWounds}` : '',
    profile.piercing > 0 ? `P ${profile.piercing} (${profile.piercingMode === 'piercingCrits' ? 'critical' : 'normal'})` : '',
  ].filter(Boolean);
  const modifiers = [
    profile.accurate > 0 ? `Acc ${profile.accurate} (${profile.accurateMode === 'criticalAccurate' ? 'critical' : 'normal'})` : '',
    formatRerollDetails(profile.rerolls),
    ...activeRuleDetails(profile.rules, 'shootAttacker'),
  ].filter(Boolean);
  return {
    stats: [weaponStats(profile), ...optionalStats].join('  '),
    modifiers: modifiers.join('  '),
  };
}

function meleeDetails(weapon: Extract<CalculatorWeapon, { mode: 'fight' }>): CalculatorProfileDetail {
  const profile = weapon.profile;
  const modifiers = [
    formatRerollDetails(profile.rerolls),
    ...activeRuleDetails(profile.rules, 'fightProfile'),
  ].filter(Boolean);
  return {
    stats: `W ${weapon.operativeHealth}  ${weaponStats(profile)}`,
    modifiers: modifiers.join('  '),
  };
}

function targetDetails(target: CalculatorTarget): CalculatorProfileDetail {
  const profile = target.profile;
  const ignorePiercing = profile.rules.some((rule) => rule.id === 'ignorePiercing');
  const modifiers = [
    profile.retainedNormalSaves > 0 ? `Cover normal ${profile.retainedNormalSaves}` : '',
    profile.retainedCriticalSaves > 0 ? `Cover critical ${profile.retainedCriticalSaves}` : '',
    formatRerollDetails(profile.rerolls),
    ...activeRuleDetails(profile.rules, 'shootTarget'),
  ].filter(Boolean);
  return {
    stats: `W ${target.targetHealth}  S ${profile.save}+${ignorePiercing ? '  Inv' : ''}`,
    modifiers: modifiers.join('  '),
  };
}

export function calculatorWeaponDetail(weapon: CalculatorWeapon): CalculatorProfileDetail {
  return weapon.mode === 'shoot' ? rangedDetails(weapon) : meleeDetails(weapon);
}

export function calculatorTargetDetail(target: CalculatorTarget): CalculatorProfileDetail {
  return targetDetails(target);
}
