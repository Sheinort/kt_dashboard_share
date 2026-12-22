import { describe, expect, it, vi } from 'vitest';
import { createDefaultCalculatorTab, createDefaultFightSection, createDefaultShootAttack } from '../src/domain/calculator/defaults';
import { calculatorAttackUses, previousProtectionRules } from '../src/domain/calculator/attack-uses';
import { calculatorTabSchema } from '../src/domain/calculator/validation';
import { toReferenceRequest } from '../src/domain/calculator/reference-adapter';
import { resetCalculatorSection } from '../src/domain/calculator/section-reset';
import { calculateCalculatorRequest, clearCalculatorWorkerCache } from '../src/workers/calculator.worker';
import { parseSavedCalculatorResponse } from '../src/workers/calculator-contract';
import { runRustCalculator } from '../scripts/rust-calculator-service';

describe('attack uses and row protection grants', () => {
  it('loads old rows as one use, persists counts, and rejects out-of-range counts', () => {
    const tab = createDefaultCalculatorTab('old');
    const old = JSON.parse(JSON.stringify(tab));
    delete old.shoot.attacks[0].useCount;
    delete old.fight.fights[0].useCount;
    expect(calculatorTabSchema.parse(old)).toMatchObject({ shoot: { attacks: [{ useCount: 1 }] }, fight: { fights: [{ useCount: 1 }] } });
    tab.shoot.attacks[0]!.useCount = 10;
    expect(calculatorTabSchema.parse(JSON.parse(JSON.stringify(tab))).shoot.attacks[0]!.useCount).toBe(10);
    for (const useCount of [0, 11, 1.5]) {
      old.shoot.attacks[0].useCount = useCount;
      expect(calculatorTabSchema.safeParse(old).success).toBe(false);
    }
  });

  it('expands enabled rows in order and grants only at each row boundary', () => {
    const tab = createDefaultCalculatorTab('expanded');
    const first = tab.shoot.attacks[0]!;
    first.useCount = 2;
    first.target.rules.push({ id: 'ignoreAnyDamage' });
    const disabled = createDefaultShootAttack('disabled'); disabled.enabled = false; disabled.useCount = 10;
    const last = createDefaultShootAttack('last'); last.useCount = 2; last.target.rules.push({ id: 'halveFirstReceivedDamage' });
    tab.shoot.attacks.push(disabled, last);
    expect(calculatorAttackUses(tab)).toEqual([{ sourceIndex: 0, useNumber: 1 }, { sourceIndex: 0, useNumber: 2 }, { sourceIndex: 2, useNumber: 1 }, { sourceIndex: 2, useNumber: 2 }]);
    const mapped = toReferenceRequest(tab);
    expect(mapped.data.ProtectionGrants).toMatchObject([{ ignoreAnyDamage: true }, { ignoreAnyDamage: false }, { halfFirstDamage: true }, { halfFirstDamage: false }]);
    tab.mode = 'fight';
    tab.fight.fights[0]!.useCount = 2;
    tab.fight.fights[0]!.fighter.rules.push({ id: 'ignoreAnyDamage' });
    const next = createDefaultFightSection('next'); next.retaliator.rules.push({ id: 'halveFirstReceivedDamage' });
    tab.fight.fights.push(next);
    expect(toReferenceRequest(tab).data.Fights).toMatchObject([
      { attackerProtection: { ignoreAnyDamage: true }, defenderProtection: { halfFirstDamage: false } },
      { attackerProtection: { ignoreAnyDamage: false } },
      { attackerProtection: { ignoreAnyDamage: false }, defenderProtection: { halfFirstDamage: true } },
    ]);
  });

  it('reset clears the row count and its grants while preserving shared settings and siblings', () => {
    const tab = createDefaultCalculatorTab('reset');
    tab.shoot.attacks[0]!.useCount = 3;
    tab.shoot.attacks[0]!.target.rules.push({ id: 'halveFirstReceivedDamage' });
    tab.shoot.attacks.push(createDefaultShootAttack('second'));
    const reset = resetCalculatorSection(tab, 'shoot', tab.shoot.attacks[0]!.id);
    expect(reset.shoot.attacks[0]!.useCount).toBe(1);
    expect(reset.shoot.attacks[0]!.target.rules.some(r => r.id === 'halveFirstReceivedDamage')).toBe(false);
    expect(reset.shoot.attacks[1]).toBe(tab.shoot.attacks[1]);
    expect(reset.shoot.targetHealth).toBe(tab.shoot.targetHealth);
  });

  it('tracks earlier enabled protection selections, including the legacy ignore alias', () => {
    expect([...previousProtectionRules([{ enabled: false, rules: [{ id: 'halveFirstReceivedDamage' }] }, { enabled: true, rules: [{ id: 'ignoreFirstCriticalDamage' }, { id: 'reduceDamage' }] }])]).toEqual(['ignoreAnyDamage']);
  });

  it('runs repeated uses and remaps cached results without losing use numbers or old pins', async () => {
    clearCalculatorWorkerCache();
    const tab = createDefaultCalculatorTab('worker');
    tab.shoot.targetHealth = 25;
    const attack = tab.shoot.attacks[0]!;
    attack.useCount = 3;
    attack.attacker.attack = 1; attack.attacker.hit = 2; attack.attacker.normalDamage = 4; attack.attacker.criticalDamage = 4;
    attack.attacker.accurate = 1;
    attack.target.save = 6;
    attack.target.rules.push({ id: 'halveFirstReceivedDamage' });
    const transport = vi.fn(runRustCalculator);
    const first = await calculateCalculatorRequest({ requestId: 'first', tab }, transport);
    expect(first.display?.sections).toHaveLength(3);
    expect(first.display?.sections.map(s => [s.sourceIndex, s.useNumber])).toEqual([[0, 1], [0, 2], [0, 3]]);
    const disabled = createDefaultShootAttack('disabled'); disabled.enabled = false;
    tab.shoot.attacks.unshift(disabled);
    const cached = await calculateCalculatorRequest({ requestId: 'cached', tab }, transport);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(cached.display?.sections.map(s => [s.sourceIndex, s.useNumber])).toEqual([[1, 1], [1, 2], [1, 3]]);
    expect(parseSavedCalculatorResponse({ ...first, cacheVersion: 'rust-v1' })).toMatchObject({ ok: true, cacheVersion: 'rust-v1' });
  });
});
