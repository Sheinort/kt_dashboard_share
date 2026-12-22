import { autoTabName, originKey } from './profile-identity';
import type { CalculatorTab, CalculatorWindowState, FightProfile, FightSection, FightState, RerollState, SelectedRule, ShootAttack, ShootAttacker, ShootState, ShootTarget, CalculatorWorkspace } from './types';

export const CALCULATOR_WINDOW_WIDTH = 1280;
export const CALCULATOR_WINDOW_HEIGHT = 900;
export const CALCULATOR_WINDOW_MIN_WIDTH = 480;
export const CALCULATOR_WINDOW_MIN_HEIGHT = 360;
export const CALCULATOR_WINDOW_MAX_WIDTH = 8192;
export const CALCULATOR_WINDOW_MAX_HEIGHT = 8192;
export const DEFAULT_TARGET_DEFENCE = 3;
export const DEFAULT_WINDOW_STATE: CalculatorWindowState = { width: CALCULATOR_WINDOW_WIDTH, height: CALCULATOR_WINDOW_HEIGHT };
export const DEFAULT_REROLLS: RerollState = { balanced: false, ceaseless: false, relentless: false, critFishRelentless: false, basic: 0 };

export function createDefaultReduceDamageRule(): SelectedRule {
  return { id: 'reduceDamage', mode: 'none', parameters: { threshold: 3, roll: 0 } };
}

export function createDefaultShootAttacker(): ShootAttacker {
  return { weaponName: '', attack: 4, hit: 4, normalDamage: 3, criticalDamage: 4, mortalWounds: 0, piercing: 0, piercingMode: 'piercing', accurate: 0, accurateMode: 'accurate', rerolls: { ...DEFAULT_REROLLS }, rules: [] };
}

export function createDefaultShootTarget(): ShootTarget {
  return { targetName: '', defence: DEFAULT_TARGET_DEFENCE, save: 4, retainedNormalSaves: 0, retainedCriticalSaves: 0, obscured: false, rerolls: { ...DEFAULT_REROLLS }, rules: [createDefaultReduceDamageRule()] };
}

export function createDefaultShootAttack(id: string): ShootAttack {
  return { id, enabled: true, useCount: 1, attacker: createDefaultShootAttacker(), target: createDefaultShootTarget() };
}

export function createDefaultShootState(): ShootState {
  return { targetHealth: 8, attacks: [createDefaultShootAttack('attack-1')] };
}

export function createDefaultFightProfile(): FightProfile {
  return { weaponName: '', attack: 4, hit: 4, normalDamage: 3, criticalDamage: 4, rerolls: { ...DEFAULT_REROLLS }, rules: [createDefaultReduceDamageRule()] };
}

export function createDefaultFightSection(id: string): FightSection {
  return { id, enabled: true, useCount: 1, fighter: createDefaultFightProfile(), retaliator: createDefaultFightProfile() };
}

export function createDefaultFightState(): FightState {
  return { fighterHealth: 8, retaliatorHealth: 8, fighterStrategy: 'optimal', retaliatorStrategy: 'optimal', fights: [createDefaultFightSection('fight-1')] };
}

export function createDefaultCalculatorTab(id: string, name?: string): CalculatorTab {
  const tab: CalculatorTab = { id, name: name ?? '', nameSource: name ? 'manual' : 'auto', mode: 'shoot', shoot: createDefaultShootState(), fight: createDefaultFightState() };
  return { ...tab, name: name ?? autoTabName(tab) };
}

export function createDefaultWorkspace(): CalculatorWorkspace {
  const tab = createDefaultCalculatorTab('tab-1');
  return { schemaVersion: 1, tabs: [tab], activeTabId: tab.id, pinnedPanelOpen: true, pinnedPanelWidth: 248, window: { ...DEFAULT_WINDOW_STATE } };
}

function copyRules(rules: ShootAttacker['rules']): ShootAttacker['rules'] {
  return rules.map((rule) => ({ ...rule, parameters: rule.parameters ? { ...rule.parameters } : undefined }));
}

export function duplicateCalculatorTab(source: CalculatorTab, id: string, name: string): CalculatorTab {
  const copy: CalculatorTab = {
    ...source,
    id,
    name,
    shoot: {
      ...source.shoot,
      attacks: source.shoot.attacks.map((attack, index) => ({ ...attack, id: `${id}-attack-${index + 1}`, attacker: { ...attack.attacker, rerolls: { ...attack.attacker.rerolls }, rules: copyRules(attack.attacker.rules) }, target: { ...attack.target, defence: DEFAULT_TARGET_DEFENCE, rerolls: { ...attack.target.rerolls }, rules: copyRules(attack.target.rules) } })),
    },
    fight: {
      ...source.fight,
      fights: source.fight.fights.map((fight, index) => ({ ...fight, id: `${id}-fight-${index + 1}`, fighter: { ...fight.fighter, rerolls: { ...fight.fighter.rerolls }, rules: copyRules(fight.fighter.rules) }, retaliator: { ...fight.retaliator, rerolls: { ...fight.retaliator.rerolls }, rules: copyRules(fight.retaliator.rules) } })),
    },
  };
  if (source.profileOrigins) {
    const origins: NonNullable<CalculatorTab['profileOrigins']> = {};
    source.shoot.attacks.forEach((attack,i) => { const origin = source.profileOrigins?.[originKey('shoot',attack.id,'attacker')]; if (origin) origins[originKey('shoot',copy.shoot.attacks[i]!.id,'attacker')] = structuredClone(origin); });
    source.fight.fights.forEach((fight,i) => { for (const side of ['fighter','retaliator'] as const) { const origin=source.profileOrigins?.[originKey('fight',fight.id,side)]; if (origin) origins[originKey('fight',copy.fight.fights[i]!.id,side)]=structuredClone(origin); } });
    copy.profileOrigins=origins;
  }
  return { ...copy, name: copy.nameSource === 'auto' ? autoTabName(copy) : name };
}
