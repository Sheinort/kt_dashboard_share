import { describe, expect, it } from "vitest";
import { createDefaultCalculatorTab, createDefaultShootAttack, createDefaultFightSection } from "../src/domain/calculator/defaults";
import { toReferenceRequest, UNSUPPORTED_REFERENCE_RULES } from "../src/domain/calculator/reference-adapter";

describe('unsupported functionality is rejected without a fallback', () => {
  it.each([...UNSUPPORTED_REFERENCE_RULES])('rejects %s', rule => {
    const tab = createDefaultCalculatorTab('unsupported');
    tab.shoot.attacks[0]!.attacker.rules = [{ id: rule, mode: 'all' }];
    expect(() => toReferenceRequest(tab)).toThrow(/Unavailable in the reference/);
  });
  it.each(['killPriority', 'mitigationPriority'] as const)('rejects the old %s strategy', strategy => {
    const tab = createDefaultCalculatorTab('strategy');
    tab.mode = 'fight';
    tab.fight.fighterStrategy = strategy;
    expect(() => toReferenceRequest(tab)).toThrow(/strategy/);
  });
  it('rejects different shooting defenders but allows row-local fight protection', () => {
    const tab = createDefaultCalculatorTab('unsupported');
    tab.shoot.attacks.push(createDefaultShootAttack('different'));
    tab.shoot.attacks[1]!.target.save = 6;
    expect(() => toReferenceRequest(tab)).toThrow(/different target settings/);
    tab.mode = 'fight';
    tab.fight.fights.push(createDefaultFightSection('second'));
    tab.fight.fights[1]!.fighter.rules = [{ id: 'halveFirstReceivedDamage' }];
    expect(toReferenceRequest(tab).data.Fights).toMatchObject([{}, { attackerProtection: { halfFirstDamage: true } }]);
  });
});
