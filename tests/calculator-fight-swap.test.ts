import { describe, expect, it } from 'vitest';
import { calculatorInputKey } from '../src/domain/calculator/input-key';
import { createDefaultCalculatorTab, createDefaultFightProfile, createDefaultFightSection } from '../src/domain/calculator/defaults';
import { originKey } from '../src/domain/calculator/profile-identity';
import { calculatorTabSchema } from '../src/domain/calculator/validation';
import { swapFightSides } from '../src/domain/calculator/fight-swap';
import type { FightProfile, ProfileOrigin } from '../src/domain/calculator/types';

function profile(weaponName: string, rules: FightProfile['rules'] = []): FightProfile {
  return {
    ...createDefaultFightProfile(),
    weaponName,
    attack: weaponName.length % 6 + 1,
    rules,
  };
}

function origin(name: string, profileValue: FightProfile, operativeHealth: number): ProfileOrigin {
  return {
    weaponId: `weapon-${name}`,
    name,
    mode: 'fight',
    profile: structuredClone(profileValue),
    operativeHealth,
  };
}

describe('swapFightSides', () => {
  it('swaps the complete single-section setup and maps role-specific strategies', () => {
    const tab = createDefaultCalculatorTab('single');
    tab.mode = 'fight';
    tab.fight.fighterHealth = 7;
    tab.fight.retaliatorHealth = 11;
    tab.fight.fighterStrategy = 'killPriority';
    tab.fight.retaliatorStrategy = 'damagePriority';
    tab.fight.fights[0]!.fighter = profile('Fighter', [
      { id: 'reduceDamage', mode: 'normal', parameters: { threshold: 2, roll: 4 } },
      { id: 'ignoreFirstNormalDamage' },
    ]);
    tab.fight.fights[0]!.retaliator = profile('Retaliator', [
      { id: 'reduceDamage', mode: 'all', parameters: { threshold: 4, roll: 6 } },
      { id: 'halveFirstReceivedDamage' },
    ]);

    const before = structuredClone(tab);
    const swapped = swapFightSides(tab);

    expect(swapped.fight.fighterHealth).toBe(11);
    expect(swapped.fight.retaliatorHealth).toBe(7);
    expect(swapped.fight.fighterStrategy).toBe('killPriority');
    expect(swapped.fight.retaliatorStrategy).toBe('damagePriority');
    expect(swapped.fight.fights[0]!.fighter).toEqual(before.fight.fights[0]!.retaliator);
    expect(swapped.fight.fights[0]!.retaliator).toEqual(before.fight.fights[0]!.fighter);
    expect(swapped.fight.fights[0]!.fighter.rules[0]).toEqual({ id: 'reduceDamage', mode: 'all', parameters: { threshold: 4, roll: 6 } });
    expect(swapped.fight.fights[0]!.retaliator.rules[1]).toEqual({ id: 'ignoreFirstNormalDamage' });
    expect(tab).toEqual(before);
    expect(swapped.fight.fights[0]!.fighter.rules[0]!.parameters).not.toBe(tab.fight.fights[0]!.retaliator.rules[0]!.parameters);
    expect(swapped.fight.fights[0]!.fighter.rerolls).not.toBe(tab.fight.fights[0]!.retaliator.rerolls);
  });

  it('swaps every ordered section, including disabled sections, preserving section metadata', () => {
    const tab = createDefaultCalculatorTab('multiple');
    tab.mode = 'fight';
    tab.fight.fights = [
      { ...createDefaultFightSection('first'), enabled: true, useCount: 2, fighter: profile('F1'), retaliator: profile('R1') },
      { ...createDefaultFightSection('disabled'), enabled: false, useCount: 4, fighter: profile('F2', [{ id: 'reduceDamage', mode: 'normal', parameters: { threshold: 3, roll: 3 } }, { id: 'ignoreAnyDamage' }]), retaliator: profile('R2', [{ id: 'reduceDamage', mode: 'all', parameters: { threshold: 4, roll: 5 } }, { id: 'halveFirstReceivedDamage' }]) },
      { ...createDefaultFightSection('last'), enabled: true, useCount: 1, fighter: profile('F3'), retaliator: profile('R3') },
    ];
    tab.fight.fighterStrategy = 'mitigationPriority';
    tab.fight.retaliatorStrategy = 'allStrike';

    const swapped = swapFightSides(tab);

    expect(swapped.fight.fights.map(({ id, enabled, useCount }) => ({ id, enabled, useCount }))).toEqual([
      { id: 'first', enabled: true, useCount: 2 },
      { id: 'disabled', enabled: false, useCount: 4 },
      { id: 'last', enabled: true, useCount: 1 },
    ]);
    expect(swapped.fight.fights.map(section => [section.fighter.weaponName, section.retaliator.weaponName])).toEqual([
      ['R1', 'F1'], ['R2', 'F2'], ['R3', 'F3'],
    ]);
    expect(swapped.fight.fights[1]!.fighter.rules).toEqual(tab.fight.fights[1]!.retaliator.rules);
    expect(swapped.fight.fights[1]!.retaliator.rules).toEqual(tab.fight.fights[1]!.fighter.rules);
    expect(swapped.fight.fighterStrategy).toBe('allStrike');
    expect(swapped.fight.retaliatorStrategy).toBe('mitigationPriority');
    expect(swapped.shoot).toBe(tab.shoot);
    expect(swapped.name).toBe(tab.name);
    expect(swapped.mode).toBe(tab.mode);
  });

  it('moves complete Fight profile origins, including one-sided/missing entries, without changing Shoot origins', () => {
    const tab = createDefaultCalculatorTab('origins');
    tab.fight.fights = [createDefaultFightSection('both'), createDefaultFightSection('fighter-only'), createDefaultFightSection('retaliator-only')];
    const fighterBoth = origin('Fighter both', profile('Fighter both'), 8);
    const retaliatorBoth = origin('Retaliator both', profile('Retaliator both'), 5);
    const fighterOnly = origin('Fighter only', profile('Fighter only'), 7);
    const retaliatorOnly = origin('Retaliator only', profile('Retaliator only'), 9);
    const shootOrigin: ProfileOrigin = {
      weaponId: 'shoot-weapon', name: 'Shoot source', mode: 'shoot',
      profile: createDefaultCalculatorTab('source').shoot.attacks[0]!.attacker,
    };
    tab.profileOrigins = {
      [originKey('fight', 'both', 'fighter')]: fighterBoth,
      [originKey('fight', 'both', 'retaliator')]: retaliatorBoth,
      [originKey('fight', 'fighter-only', 'fighter')]: fighterOnly,
      [originKey('fight', 'retaliator-only', 'retaliator')]: retaliatorOnly,
      [originKey('shoot', 'attack-1', 'attacker')]: shootOrigin,
    };
    const before = structuredClone(tab.profileOrigins);

    const swapped = swapFightSides(tab);
    const origins = swapped.profileOrigins!;

    expect(origins[originKey('fight', 'both', 'fighter')]).toEqual(retaliatorBoth);
    expect(origins[originKey('fight', 'both', 'retaliator')]).toEqual(fighterBoth);
    expect(origins[originKey('fight', 'fighter-only', 'fighter')]).toBeUndefined();
    expect(origins[originKey('fight', 'fighter-only', 'retaliator')]).toEqual(fighterOnly);
    expect(origins[originKey('fight', 'retaliator-only', 'fighter')]).toEqual(retaliatorOnly);
    expect(origins[originKey('fight', 'retaliator-only', 'retaliator')]).toBeUndefined();
    expect(origins[originKey('shoot', 'attack-1', 'attacker')]).toBe(shootOrigin);
    expect(tab.profileOrigins).toEqual(before);
    expect(origins[originKey('fight', 'both', 'fighter')]).not.toBe(retaliatorBoth);
  });

  it('is an involution across profiles, strategies, metadata, and uneven origin maps', () => {
    const tab = createDefaultCalculatorTab('involution');
    tab.mode = 'fight';
    tab.nameSource = 'auto';
    tab.autoNameNumber = 3;
    tab.titleChances = { fight: { inputKey: 'fight:old-result', probability: 0.42 } };
    tab.fight.fighterHealth = 4;
    tab.fight.retaliatorHealth = 12;
    tab.fight.fighterStrategy = 'killPriority';
    tab.fight.retaliatorStrategy = 'parryWhenPossible';
    tab.fight.fights = [
      { ...createDefaultFightSection('one'), fighter: profile('One F', [{ id: 'reduceDamage', mode: 'all', parameters: { threshold: 4, roll: 2 } }]), retaliator: profile('One R', [{ id: 'ignoreAnyDamage' }]) },
      { ...createDefaultFightSection('two'), enabled: false, useCount: 3, fighter: profile('Two F'), retaliator: profile('Two R') },
    ];
    tab.profileOrigins = {
      [originKey('fight', 'one', 'fighter')]: origin('Origin F', profile('Origin F'), 4),
      [originKey('fight', 'two', 'retaliator')]: origin('Origin R', profile('Origin R'), 12),
      [originKey('shoot', 'shoot-id', 'attacker')]: {
        weaponId: 'shoot-id', name: 'Unrelated shoot origin', mode: 'shoot', profile: tab.shoot.attacks[0]!.attacker,
      },
    };
    const before = structuredClone(tab);

    expect(swapFightSides(swapFightSides(tab))).toEqual(before);
  });

  it('keeps validated round trips lossless and changes then restores Fight calculation identity', () => {
    const tab = createDefaultCalculatorTab('identity');
    tab.mode = 'fight';
    tab.fight.fighterHealth = 6;
    tab.fight.retaliatorHealth = 10;
    tab.fight.fighterStrategy = 'allStrike';
    tab.fight.retaliatorStrategy = 'parryWhenPossible';
    tab.fight.fights[0]!.fighter = profile('Fighter', [{ id: 'reduceDamage', mode: 'normal', parameters: { threshold: 2, roll: 4 } }]);
    tab.fight.fights[0]!.retaliator = profile('Retaliator', [{ id: 'reduceDamage', mode: 'all', parameters: { threshold: 4, roll: 6 } }]);
    tab.profileOrigins = {
      [originKey('fight', 'fight-1', 'fighter')]: origin('Fighter source', profile('Fighter source', [{ id: 'reduceDamage', mode: 'none', parameters: { threshold: 3, roll: 0 } }]), 6),
    };
    const originalKey = calculatorInputKey(tab);

    const swapped = swapFightSides(tab);
    expect(calculatorInputKey(swapped)).not.toBe(originalKey);
    const loaded = calculatorTabSchema.parse(JSON.parse(JSON.stringify(swapped)));
    expect(loaded).toEqual(swapped);
    expect(calculatorInputKey(loaded)).toBe(calculatorInputKey(swapped));
    expect(calculatorInputKey(swapFightSides(swapped))).toBe(originalKey);
  });
});
