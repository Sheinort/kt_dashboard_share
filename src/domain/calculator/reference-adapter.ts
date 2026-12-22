import type { CalculatorTab, FightProfile, FightStrategy, RerollState, SelectedRule, ShootAttacker, ShootTarget } from './types';
import { CALCULATOR_ENGINE_CACHE_VERSION } from './cache';
import { calculatorAttackUses } from './attack-uses';

export const REFERENCE_ENGINE_VERSION = CALCULATOR_ENGINE_CACHE_VERSION;
export const UNSUPPORTED_REFERENCE_RULES = new Set([
  'saturate', 'plaguesPoison',
  'plusOneFirstStrikeDamage', 'saveParry',
]);

type Role = 'shootAttacker' | 'shootTarget' | 'fightProfile';
type ReferenceRules = Record<string, number | boolean>;
export type ReferenceRequest = { mode: 'shoot' | 'fight'; sourceIndices: number[]; sourceUses?: number[]; data: Record<string, unknown> };

function unsupported(message: string): never {
  throw new Error(`Unavailable in the reference calculator: ${message}`);
}

function rollRules(rerolls: RerollState, selected: readonly SelectedRule[], role: Role): ReferenceRules {
  const result: ReferenceRules = { basicRerolls: rerolls.basic, balanced: rerolls.balanced, ceaseless: rerolls.ceaseless, relentless: rerolls.relentless, critFishRelentless: rerolls.critFishRelentless ?? false, lethal: 6 };
  const flags = role === 'shootTarget' ? ['ignorePiercing'] : ['guidance', 'punishing', 'puritySeals', 'rending', 'severe'];
  if (role === 'shootAttacker') flags.push('sanctifiersBlaze');
  if (role === 'fightProfile') flags.push('brutal', 'shock', 'preParry', 'resolveFirst', 'strikeOnDeath');
  for (const rule of selected) {
    // Receiving-profile reduction is mapped separately from attack/save roll rules.
    if (rule.id === 'reduceDamage' && role !== 'shootAttacker') continue;
    if (UNSUPPORTED_REFERENCE_RULES.has(rule.id)) unsupported(`rule ${rule.id}. Remove it from the profile to calculate.`);
    if (rule.id === 'halveFirstReceivedDamage' || rule.id === 'ignoreFirstNormalDamage' || rule.id === 'ignoreFirstCriticalDamage' || rule.id === 'ignoreAnyDamage') {
      if (role === 'shootAttacker') unsupported(`attacker protection ${rule.id}.`);
      continue;
    }
    if (rule.id === 'basicReroll') result.basicRerolls = Number(result.basicRerolls) + (rule.quantity ?? 1);
    else if (rule.id === 'lethal3' || rule.id === 'lethal4' || rule.id === 'lethal5' || rule.id === 'lethal') {
      result.lethal = Math.min(Number(result.lethal), rule.id === 'lethal3' ? 3 : rule.id === 'lethal4' ? 4 : rule.id === 'lethal5' ? 5 : rule.parameters?.threshold ?? 6);
    } else if (rule.id === 'parryFirst' && role === 'fightProfile') result.preParry = true;
    else if (rule.id === 'fightFirst' && role === 'fightProfile') result.resolveFirst = true;
    else if (flags.includes(rule.id)) result[rule.id] = true;
    else if (rule.id === 'devastating' && role !== 'shootTarget') result.devastating = rule.quantity ?? rule.parameters?.damage ?? 0;
    else unsupported(`rule ${rule.id} on ${role}.`);
  }
  return result;
}

function protection(rules: readonly SelectedRule[]) {
  return {
    halfFirstDamage: rules.some(r => r.id === 'halveFirstReceivedDamage'),
    ignoreNormalDamage: rules.some(r => r.id === 'ignoreFirstNormalDamage'),
    ignoreAnyDamage: rules.some(r => r.id === 'ignoreAnyDamage' || r.id === 'ignoreFirstCriticalDamage'),
    ignoreCriticalDamage: false,
  };
}

function reduction(rules: readonly SelectedRule[]) {
  const rule = rules.find(r => r.id === 'reduceDamage');
  if (!rule || rule.mode === 'none') return { mode: 'none', threshold: 3, roll: 0 };
  return { mode: rule ? rule.mode ?? 'all' : 'none', threshold: rule?.parameters?.threshold ?? 3, roll: rule?.parameters?.roll ?? 0 };
}

function defenceSettings(rules: readonly SelectedRule[]) {
  return { protection: protection(rules), reduction: reduction(rules) };
}

function shootingAttacker(profile: ShootAttacker) {
  const rules = rollRules(profile.rerolls, profile.rules, 'shootAttacker');
  rules.devastating = profile.mortalWounds;
  rules[profile.piercingMode] = profile.piercing;
  rules[profile.accurateMode === 'criticalAccurate' ? 'accurateCrit' : 'accurate'] = profile.accurate;
  return { attack: profile.attack, hit: profile.hit, dmgN: profile.normalDamage, dmgC: profile.criticalDamage, rules };
}

function shootingDefender(profile: ShootTarget, wound: number) {
  const rules = rollRules(profile.rerolls, profile.rules, 'shootTarget');
  Object.assign(rules, { cover: profile.retainedNormalSaves, coverCrit: profile.retainedCriticalSaves, obscured: profile.obscured });
  return { defence: profile.defence, hit: profile.save, wound, rules, ...defenceSettings(profile.rules) };
}

function fightWeapon(profile: FightProfile) {
  return { attack: profile.attack, hit: profile.hit, dmgN: profile.normalDamage, dmgC: profile.criticalDamage, rules: rollRules(profile.rerolls, profile.rules, 'fightProfile') };
}

function strategy(value: FightStrategy): 'Optimal' | 'AllStrike' | 'AllParry' {
  if (value === 'optimal') return 'Optimal';
  if (value === 'allStrike') return 'AllStrike';
  if (value === 'parryWhenPossible') return 'AllParry';
  return unsupported(`strategy ${value}. Select Optimal, All Strike, or All Parry.`);
}

/** Maps existing UI inputs to the reference API; it never resolves combat. */
export function toReferenceRequest(tab: CalculatorTab): ReferenceRequest {
  const uses = calculatorAttackUses(tab);
  const sourceIndices = uses.map(use => use.sourceIndex);
  const sourceUses = uses.map(use => use.useNumber);
  if (tab.mode === 'shoot') {
    const enabled = tab.shoot.attacks.map((attack, index) => ({ attack, index })).filter(({ attack }) => attack.enabled);
    if (!enabled.length) throw new Error('At least one shooting attack must be enabled.');
    const defenders = enabled.map(({ attack }) => shootingDefender(attack.target, tab.shoot.targetHealth));
    const sharedSettings = (defender: typeof defenders[number]) => {
      const { obscured: _obscured, ignorePiercing: _ignorePiercing, ...sharedRules } = defender.rules;
      const { protection: _protection, ...shared } = defender;
      return JSON.stringify({ ...shared, rules: sharedRules });
    };
    if (defenders.some(d => sharedSettings(d) !== sharedSettings(defenders[0]!))) {
      unsupported('different target settings between shooting attacks. Obscured, Inv, and Ignore/Halve selections may vary per attack.');
    }
    return { mode: 'shoot', sourceIndices, sourceUses, data: {
      Attackers: uses.map(use => shootingAttacker(tab.shoot.attacks[use.sourceIndex]!.attacker)),
      Defender: defenders[0],
      Defenders: uses.map(use => shootingDefender(tab.shoot.attacks[use.sourceIndex]!.target, tab.shoot.targetHealth)),
      ProtectionGrants: uses.map(use => use.useNumber === 1 ? protection(tab.shoot.attacks[use.sourceIndex]!.target.rules) : protection([])),
    } };
  }
  const enabled = tab.fight.fights.map((fight, index) => ({ fight, index })).filter(({ fight }) => fight.enabled);
  if (!enabled.length) throw new Error('At least one fight must be enabled.');
  const first = enabled[0]!.fight;
  const attackerDefence = defenceSettings(first.fighter.rules);
  const defenderDefence = defenceSettings(first.retaliator.rules);
  if (enabled.some(({ fight }) => JSON.stringify(reduction(fight.fighter.rules)) !== JSON.stringify(attackerDefence.reduction) || JSON.stringify(reduction(fight.retaliator.rules)) !== JSON.stringify(defenderDefence.reduction))) {
    unsupported('changing damage reduction settings between fights. Reduction belongs to the fighters for the whole reference sequence.');
  }
  const attackerStrategy = strategy(tab.fight.fighterStrategy);
  const defenderStrategy = strategy(tab.fight.retaliatorStrategy);
  return { mode: 'fight', sourceIndices, sourceUses, data: {
    Attacker: { ...fightWeapon(first.fighter), wounds: tab.fight.fighterHealth, ...attackerDefence },
    Defender: { ...fightWeapon(first.retaliator), wounds: tab.fight.retaliatorHealth, ...defenderDefence },
    Fights: uses.map(use => { const fight = tab.fight.fights[use.sourceIndex]!; return {
      Attacker: fightWeapon(fight.fighter), Defender: fightWeapon(fight.retaliator), attackerStrategy, defenderStrategy, attackerActsFirst: true,
      attackerProtection: use.useNumber === 1 ? protection(fight.fighter.rules) : protection([]),
      defenderProtection: use.useNumber === 1 ? protection(fight.retaliator.rules) : protection([]),
    }; }),
  } };
}
