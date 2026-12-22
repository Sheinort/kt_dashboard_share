import { originKey } from './profile-identity';
import type { CalculatorTab, FightStrategy, FighterStrategy, RetaliatorStrategy } from './types';

function asRetaliatorStrategy(strategy: FightStrategy): RetaliatorStrategy {
  return strategy === 'killPriority' ? 'damagePriority' : strategy;
}

function asFighterStrategy(strategy: FightStrategy): FighterStrategy {
  return strategy === 'damagePriority' ? 'killPriority' : strategy;
}

/** Swap the complete Fight setup while retaining section identity and presentation metadata. */
export function swapFightSides(tab: CalculatorTab): CalculatorTab {
  const fights = tab.fight.fights.map(section => ({
    ...section,
    fighter: structuredClone(section.retaliator),
    retaliator: structuredClone(section.fighter),
  }));

  let profileOrigins = tab.profileOrigins;
  if (profileOrigins) {
    profileOrigins = { ...profileOrigins };
    for (const section of tab.fight.fights) {
      const fighterKey = originKey('fight', section.id, 'fighter');
      const retaliatorKey = originKey('fight', section.id, 'retaliator');
      const hasFighterOrigin = Object.prototype.hasOwnProperty.call(profileOrigins, fighterKey);
      const hasRetaliatorOrigin = Object.prototype.hasOwnProperty.call(profileOrigins, retaliatorKey);
      const fighterOrigin = profileOrigins[fighterKey];
      const retaliatorOrigin = profileOrigins[retaliatorKey];

      delete profileOrigins[fighterKey];
      delete profileOrigins[retaliatorKey];
      if (hasRetaliatorOrigin && retaliatorOrigin) profileOrigins[fighterKey] = structuredClone(retaliatorOrigin);
      if (hasFighterOrigin && fighterOrigin) profileOrigins[retaliatorKey] = structuredClone(fighterOrigin);
    }
  }

  return {
    ...tab,
    ...(profileOrigins ? { profileOrigins } : {}),
    fight: {
      ...tab.fight,
      fighterHealth: tab.fight.retaliatorHealth,
      retaliatorHealth: tab.fight.fighterHealth,
      fighterStrategy: asFighterStrategy(tab.fight.retaliatorStrategy),
      retaliatorStrategy: asRetaliatorStrategy(tab.fight.fighterStrategy),
      fights,
    },
  };
}
