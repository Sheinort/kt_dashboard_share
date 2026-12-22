import { describe, expect, it } from 'vitest';
import { createDefaultCalculatorTab } from '../src/domain/calculator/defaults';
import { calculatorTabSchema, shootAttackerSchema } from '../src/domain/calculator/validation';
import { toReferenceRequest } from '../src/domain/calculator/reference-adapter';
import { lethalThresholdFor } from '../src/domain/calculator/legacy/weapon-rules';
import { rulesFor } from '../src/domain/calculator/rule-options';

describe('legacy Lethal 3+', () => {
  it('retains saved Shoot and Fight mappings to threshold 3', () => {
    const tab = createDefaultCalculatorTab('lethal3');
    tab.shoot.attacks[0]!.attacker.rules = [{ id: 'lethal3' }];
    tab.fight.fights[0]!.fighter.rules = [{ id: 'lethal3' }];
    tab.fight.fights[0]!.retaliator.rules = [{ id: 'lethal3' }];
    const restored = calculatorTabSchema.parse(JSON.parse(JSON.stringify(tab)));
    expect(toReferenceRequest(restored).data).toMatchObject({ Attackers: [{ rules: { lethal: 3 } }] });
    restored.mode = 'fight';
    expect(toReferenceRequest(restored).data).toMatchObject({ Attacker: { rules: { lethal: 3 } }, Defender: { rules: { lethal: 3 } } });
    expect(lethalThresholdFor([{ id: 'lethal3' }])).toBe(3);
    for (const role of ['shootAttacker', 'fightProfile'] as const) expect(rulesFor(role).some(rule => rule.id === 'lethal3' && rule.name === 'Lethal 3+')).toBe(true);
    const attacker = tab.shoot.attacks[0]!.attacker;
    expect(shootAttackerSchema.safeParse({ ...attacker, rules: [{ id: 'lethal3', parameters: { threshold: 4 } }] }).success).toBe(false);
  });
});
