import {describe,expect,it} from 'vitest';
import {createDefaultCalculatorTab,createDefaultShootAttack} from '../src/domain/calculator/defaults';
import {calculatorInputKey} from '../src/domain/calculator/input-key';
describe('semantic UI calculation identity',()=>{
  it('ignores presentation and disabled inputs but keeps enabled mathematics',()=>{
    const tab=createDefaultCalculatorTab('original');
    const key=calculatorInputKey(tab);
    const changed=structuredClone(tab);
    changed.id='duplicate';changed.name='Renamed';
    changed.shoot.attacks[0]!.attacker.weaponName='Changed weapon label';
    changed.shoot.attacks[0]!.target.targetName='Changed target label';
    const disabled=createDefaultShootAttack('disabled');disabled.enabled=false;
    changed.shoot.attacks.unshift(disabled);
    expect(calculatorInputKey(changed)).toBe(key);
    changed.shoot.attacks[0]!.attacker.attack=8;
    expect(calculatorInputKey(changed)).toBe(key);
    changed.shoot.attacks[0]!.enabled=true;
    expect(calculatorInputKey(changed)).not.toBe(key);
    changed.shoot.attacks[0]!.enabled=false;
    changed.shoot.attacks[1]!.attacker.rules.push({id:'balanced'});
    expect(calculatorInputKey(changed)).not.toBe(key);
  });
});
