import type { CalculatorTab, CalculatorWeapon, FightProfile, ProfileOrigin, ShootAttacker } from './types';
import { formatProbability } from './analytics';

function savedOrigin(weapon: CalculatorWeapon): ProfileOrigin { return { weaponId: weapon.id, name: weapon.name, mode: weapon.mode, profile: structuredClone(weapon.profile), ...(weapon.mode === 'fight' ? { operativeHealth: weapon.operativeHealth } : {}) }; }

type Profile = FightProfile | ShootAttacker;
function signature(profile: Profile) {
  const { weaponName: _name, ...values } = profile;
  return JSON.stringify({ ...Object.fromEntries(Object.entries(values).sort(([a],[b]) => a.localeCompare(b))), rerolls: { balanced: values.rerolls.balanced, ceaseless: values.rerolls.ceaseless, relentless: values.rerolls.relentless, critFishRelentless: values.rerolls.critFishRelentless ?? false, basic: values.rerolls.basic }, rules: values.rules.map(rule => ({ id: rule.id, quantity: rule.quantity, mode: rule.mode, parameters: rule.parameters ? Object.fromEntries(Object.entries(rule.parameters).sort(([a],[b]) => a.localeCompare(b))) : undefined })).sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) });
}
export const originKey = (mode: 'shoot' | 'fight', id: string, side: 'attacker' | 'fighter' | 'retaliator') => `${mode}:${id}:${side}`;

export function weaponDisplayName(profile: Profile, origin?: ProfileOrigin, health?: number) {
  return origin && (signature(profile) !== signature(origin.profile) || (origin.mode === 'fight' && health !== origin.operativeHealth)) ? `${profile.weaponName || origin.name}*` : profile.weaponName;
}

function profiles(tab: CalculatorTab) {
  return [
    ...tab.shoot.attacks.map(attack => ({ key: originKey('shoot',attack.id,'attacker'), mode: 'shoot' as const, profile: attack.attacker, health: undefined as number | undefined })),
    ...tab.fight.fights.flatMap(fight => (['fighter','retaliator'] as const).map(side => ({ key: originKey('fight',fight.id,side), mode: 'fight' as const, profile: fight[side], health: side === 'fighter' ? tab.fight.fighterHealth : tab.fight.retaliatorHealth }))),
  ];
}

/** Origins live on the tab, outside active engine input and its cache identity. */
export function reconcileProfileOrigins(next: CalculatorTab, previous: CalculatorTab, weapons: readonly CalculatorWeapon[]): CalculatorTab {
  const origins: Record<string, ProfileOrigin> = {};
  const before = profiles(previous);
  for (const entry of profiles(next)) {
    let origin = next.profileOrigins?.[entry.key];
    if (origin && entry.profile.weaponName !== origin.name) origin = undefined;
    if (!origin) {
      const copied = before.find(value => value.mode === entry.mode && value.profile.weaponName === entry.profile.weaponName && signature(value.profile) === signature(entry.profile));
      origin = copied ? previous.profileOrigins?.[copied.key] : undefined;
    }
    if (!origin) {
      const candidates = weapons.filter(weapon => weapon.mode === entry.mode && weapon.name === entry.profile.weaponName && signature(weapon.profile) === signature(entry.profile));
      const weapon = candidates.length === 1 ? candidates[0] : undefined;
      if (weapon) origin = savedOrigin(weapon);
    }
    if (origin) origins[entry.key] = structuredClone(origin);
  }
  const { profileOrigins: _origins, ...rest } = next;
  return Object.keys(origins).length ? { ...rest, profileOrigins: origins } : rest;
}

export function refreshSavedOrigin(tab: CalculatorTab, weapon: CalculatorWeapon): CalculatorTab {
  const origins = { ...tab.profileOrigins };
  for (const entry of profiles(tab)) {
    if (entry.mode !== weapon.mode || signature(entry.profile) !== signature(weapon.profile) || (weapon.mode === 'fight' && entry.health !== weapon.operativeHealth)) continue;
    origins[entry.key] = savedOrigin(weapon);
  }
  return { ...tab, profileOrigins: origins };
}

export function autoTabName(tab: CalculatorTab, chance?: number, customTitle?: string): string {
  const stat = (p: Profile) => `${p.attack} ${p.hit}+ ${p.normalDamage}/${p.criticalDamage}`;
  const title = `${customTitle ?? `${tab.mode === 'shoot' ? 'Shoot' : 'Fight'}${tab.autoNameNumber && tab.autoNameNumber > 1 ? ' ' + tab.autoNameNumber : ''}`}${chance === undefined ? '' : ` - ${formatProbability(chance)}`}`;
  const name = (value: string) => value.trim() || 'Unnamed';
  if (tab.mode === 'shoot') {
    const attack = tab.shoot.attacks.find(value => value.enabled) ?? tab.shoot.attacks[0]!;
    const weapon = weaponDisplayName(attack.attacker, tab.profileOrigins?.[originKey('shoot',attack.id,'attacker')]);
    return `${title}\n${stat(attack.attacker)} - ${tab.shoot.targetHealth}w ${attack.target.save}+\n${name(weapon)} - ${name(attack.target.targetName)}`;
  }
  const fight = tab.fight.fights.find(value => value.enabled) ?? tab.fight.fights[0]!;
  const weapon = (side: 'fighter' | 'retaliator', health: number) => name(weaponDisplayName(fight[side], tab.profileOrigins?.[originKey('fight',fight.id,side)], health));
  return `${title}\n${tab.fight.fighterHealth}w ${stat(fight.fighter)} - ${tab.fight.retaliatorHealth}w ${stat(fight.retaliator)}\n${weapon('fighter',tab.fight.fighterHealth)} - ${weapon('retaliator',tab.fight.retaliatorHealth)}`;
}

/** Result labels are derived from the completed input snapshot, never live inputs. */
export function displayResultTab(tab: CalculatorTab): CalculatorTab {
  return { ...tab, shoot: { ...tab.shoot, attacks: tab.shoot.attacks.map(attack => ({ ...attack, attacker: { ...attack.attacker, weaponName: weaponDisplayName(attack.attacker, tab.profileOrigins?.[originKey('shoot',attack.id,'attacker')]) } })) }, fight: { ...tab.fight, fights: tab.fight.fights.map(fight => ({ ...fight, fighter: { ...fight.fighter, weaponName: weaponDisplayName(fight.fighter,tab.profileOrigins?.[originKey('fight',fight.id,'fighter')],tab.fight.fighterHealth) }, retaliator: { ...fight.retaliator, weaponName: weaponDisplayName(fight.retaliator,tab.profileOrigins?.[originKey('fight',fight.id,'retaliator')],tab.fight.retaliatorHealth) } })) } };
}


/** Preserve existing ordinals; allocate only when an automatic name collides. */
export function distinctTabNames(tabs: CalculatorTab[]): CalculatorTab[] {
  const used = new Set(tabs.filter(tab => tab.nameSource !== 'auto').map(tab => tab.name));
  const reserved = new Map<string, string>();
  for (const tab of tabs) if (tab.nameSource === 'auto' && tab.autoNameNumber && !reserved.has(autoTabName(tab))) reserved.set(autoTabName(tab), tab.id);
  return tabs.map(tab => {
    if (tab.nameSource !== 'auto') return tab;
    let next = tab, number = tab.autoNameNumber ?? 1, name = autoTabName(tab);
    while (used.has(name) || (reserved.has(name) && reserved.get(name) !== tab.id)) { next = { ...tab, autoNameNumber: ++number }; name = autoTabName(next); }
    used.add(name);
    return { ...next, name };
  });
}
