import { createDefaultShootAttacker, createDefaultFightProfile } from './defaults';
import { originKey } from './profile-identity';
import { PROTECTION_RULE_IDS } from './attack-uses';
import type { CalculatorTab } from './types';
const sharedDefence = new Set(['reduceDamage']);
/** Reset local inputs while preserving the shared sequence state and siblings. */
export function resetCalculatorSection(tab: CalculatorTab, mode: 'shoot' | 'fight', id: string): CalculatorTab {
  const origins = { ...tab.profileOrigins };
  if (mode === 'shoot') {
    delete origins[originKey('shoot', id, 'attacker')];
    return { ...tab, profileOrigins: origins, shoot: { ...tab.shoot, attacks: tab.shoot.attacks.map(attack => attack.id === id ? { ...attack, useCount: 1, attacker: createDefaultShootAttacker(), target: { ...attack.target, obscured: false, rules: attack.target.rules.filter(rule => rule.id !== 'ignorePiercing' && !PROTECTION_RULE_IDS.has(rule.id)) } } : attack) } };
  }
  for (const side of ['fighter', 'retaliator'] as const) delete origins[originKey('fight', id, side)];
  return { ...tab, profileOrigins: origins, fight: { ...tab.fight, fights: tab.fight.fights.map(fight => fight.id === id ? { ...fight, useCount: 1, fighter: { ...createDefaultFightProfile(), rules: fight.fighter.rules.filter(rule => sharedDefence.has(rule.id)) }, retaliator: { ...createDefaultFightProfile(), rules: fight.retaliator.rules.filter(rule => sharedDefence.has(rule.id)) } } : fight) } };
}
