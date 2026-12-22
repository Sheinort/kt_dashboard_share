// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalculatorWorkspace } from '../src/app/CalculatorWorkspace';
import { LethalRuleControl } from '../src/app/LethalRuleControl';
import { lethalThresholdFromRules, rulesWithLethalThreshold } from '../src/app/calculator-lethal-control';
import { createDefaultCalculatorTab } from '../src/domain/calculator/defaults';
import { calculatorTabSchema } from '../src/domain/calculator/validation';
import { toReferenceRequest } from '../src/domain/calculator/reference-adapter';
import type { SelectedRule } from '../src/domain/calculator/types';

afterEach(cleanup);

describe('legacy Lethal threshold mapping', () => {
  it.each([
    [3, 'lethal3'],
    [4, 'lethal4'],
    [5, 'lethal5'],
  ] as const)('reads Lethal %s+ without changing saved rules', (threshold, id) => {
    const rules: SelectedRule[] = [{ id: 'severe' }, { id, parameters: undefined }, { id: 'reduceDamage', mode: 'normal', parameters: { threshold: 4, roll: 5 } }];
    const before = structuredClone(rules);
    expect(lethalThresholdFromRules(rules)).toBe(threshold);
    expect(rules).toEqual(before);
  });

  it('defaults to 6+ and reads multiple valid legacy selections using the existing lowest threshold', () => {
    expect(lethalThresholdFromRules([])).toBe(6);
    expect(lethalThresholdFromRules([{ id: 'lethal5' }, { id: 'lethal3' }, { id: 'lethal4' }])).toBe(3);
  });

  it('reads saved parameterized Lethal input without mutating it until the control changes', () => {
    const saved: SelectedRule = { id: 'lethal', parameters: { threshold: 4 } };
    const source: SelectedRule[] = [saved, { id: 'severe' }];
    expect(lethalThresholdFromRules(source)).toBe(4);
    expect(source[0]).toBe(saved);
    expect(source[0]).toEqual({ id: 'lethal', parameters: { threshold: 4 } });
    expect(rulesWithLethalThreshold(source, 6)).toEqual([{ id: 'severe' }]);
  });

  it.each([3, 4, 5] as const)('writes Lethal %s+ by replacing only the other Lethal ids', (threshold) => {
    const severe: SelectedRule = { id: 'severe' };
    const reduction: SelectedRule = { id: 'reduceDamage', mode: 'normal', parameters: { threshold: 4, roll: 5 } };
    const source: SelectedRule[] = [{ id: 'lethal5' }, severe, { id: 'lethal3' }, reduction];
    const updated = rulesWithLethalThreshold(source, threshold);
    expect(updated).toEqual([severe, reduction, { id: `lethal${threshold}` }]);
    expect(updated[0]).toBe(severe);
    expect(updated[1]).toBe(reduction);
  });

  it('uses explicit 6+ to remove all legacy Lethal ids and retain every unrelated rule unchanged', () => {
    const severe: SelectedRule = { id: 'severe' };
    const reduceDamage: SelectedRule = { id: 'reduceDamage', mode: 'normal', parameters: { threshold: 3, roll: 4 } };
    const source: SelectedRule[] = [{ id: 'lethal5' }, severe, { id: 'lethal3' }, reduceDamage];
    expect(rulesWithLethalThreshold(source, 6)).toEqual([severe, reduceDamage]);
    expect(rulesWithLethalThreshold(source, 6)[0]).toBe(severe);
    expect(rulesWithLethalThreshold(source, 6)[1]).toBe(reduceDamage);
    expect(source.map((rule) => rule.id)).toEqual(['lethal5', 'severe', 'lethal3', 'reduceDamage']);
  });

  it.each([3, 4, 5] as const)('retains saved Lethal %s+ calculations in Shoot and both Fight roles', (threshold) => {
    const tab = createDefaultCalculatorTab(`lethal-${threshold}`);
    const id = `lethal${threshold}`;
    tab.shoot.attacks[0]!.attacker.rules = [{ id }];
    tab.fight.fights[0]!.fighter.rules = [{ id }];
    tab.fight.fights[0]!.retaliator.rules = [{ id }];
    const restored = calculatorTabSchema.parse(JSON.parse(JSON.stringify(tab)));

    expect(restored.shoot.attacks[0]!.attacker.rules).toEqual([{ id }]);
    expect(toReferenceRequest(restored).data).toMatchObject({ Attackers: [{ rules: { lethal: threshold } }] });
    restored.mode = 'fight';
    expect(toReferenceRequest(restored).data).toMatchObject({ Attacker: { rules: { lethal: threshold } }, Defender: { rules: { lethal: threshold } } });
  });
});

describe('Lethal threshold control', () => {
  it('cycles downward with wraparound from the rule face without double-cycling numeric choices', () => {
    function Harness() {
      const [value, setValue] = useState<3 | 4 | 5 | 6>(6);
      return <LethalRuleControl id="lethal-cycle" value={value} onChange={setValue} />;
    }
    render(<Harness />);
    const input = screen.getByRole('combobox', { name: 'Lethal threshold' });
    const cycle = screen.getByRole('button', { name: 'Cycle Lethal threshold' });
    for (const value of [5, 4, 3, 6]) {
      fireEvent.click(cycle);
      expect(input).toHaveValue(`${value}+`);
    }
    fireEvent.click(input.closest('.calculator-rule-control-tile')!);
    expect(input).toHaveValue('5+');
    fireEvent.focus(input);
    fireEvent.click(screen.getByRole('option', { name: '4+' }));
    expect(input).toHaveValue('4+');
  });

  it('keeps the outer rules dropdown open when cycling Lethal', () => {
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Add a rule' })[0]!);
    const input = screen.getByRole('combobox', { name: 'Lethal threshold' });
    for (const value of [5, 4, 3, 6]) {
      fireEvent.click(screen.getByRole('button', { name: 'Cycle Lethal threshold' }));
      expect(input).toHaveValue(`${value}+`);
      expect(screen.getByRole('listbox', { name: 'Special rules options' })).toBeInTheDocument();
    }
  });

  it('uses the ordinary rule face with an off 6+ state and selected lower thresholds', () => {
    const onChange = vi.fn();
    const { rerender } = render(<LethalRuleControl id="lethal-style" value={6} onChange={onChange} />);
    const input = screen.getByRole('combobox', { name: 'Lethal threshold' });
    const tile = input.closest('.calculator-rule-control-tile')!;
    expect(tile).toHaveClass('calculator-state-button');
    expect(tile).toHaveAttribute('data-lethal-active', 'false');
    expect(tile).not.toHaveClass('calculator-state-button--active');
    expect(tile).toHaveAttribute('data-tooltip', expect.stringContaining('no Lethal rule selected'));

    rerender(<LethalRuleControl id="lethal-style" value={4} onChange={onChange} />);
    expect(input).toHaveValue('4+');
    expect(tile).toHaveClass('calculator-state-button--active');
    expect(tile).toHaveAttribute('data-lethal-active', 'true');
    fireEvent.focus(input);
    fireEvent.click(screen.getByRole('option', { name: '3+' }));
    expect(onChange).toHaveBeenCalledWith(3);
    expect(screen.getByText('Lethal', { exact: true })).toBeInTheDocument();
  });

  it.each([3, 4, 5, 6] as const)('offers and selects %s+ in Shoot without resetting profile fields', (threshold) => {
    render(<CalculatorWorkspace />);
    const attackDice = screen.getByRole('combobox', { name: 'Attack dice' });
    fireEvent.change(attackDice, { target: { value: '5' } });
    fireEvent.keyDown(attackDice, { key: 'Enter' });
    const weapon = screen.getByRole('combobox', { name: 'shoot-attack-1 shooter weapon' });
    const weaponNameBefore = (weapon as HTMLInputElement).value;

    fireEvent.click(screen.getAllByRole('button', { name: 'Add a rule' })[0]!);
    const lethal = screen.getByRole('combobox', { name: 'Lethal threshold' });
    expect(lethal).toHaveValue('6+');
    expect(screen.getByText('Lethal', { exact: true })).toBeInTheDocument();
    fireEvent.focus(lethal);
    fireEvent.click(screen.getByRole('option', { name: `${threshold}+` }));

    expect(lethal).toHaveValue(`${threshold}+`);
    expect(screen.getByRole('combobox', { name: 'Attack dice' })).toHaveValue('5');
    expect((screen.getByRole('combobox', { name: 'shoot-attack-1 shooter weapon' }) as HTMLInputElement).value).toBe(weaponNameBefore);
    expect(screen.getAllByRole('button', { name: 'Add a rule' })[0]).toHaveAttribute('data-tooltip', expect.stringContaining(threshold === 6 ? 'Select special rules' : `Lethal ${threshold}+`));
    expect(screen.getByRole('listbox', { name: 'Special rules options' })).toBeInTheDocument();
  });

  it('keeps outer rule selection keys separate from the nested threshold listbox', async () => {
    render(<CalculatorWorkspace />);
    const trigger = screen.getAllByRole('button', { name: 'Add a rule' })[0]!;
    fireEvent.click(trigger);
    const search = screen.getByRole('searchbox', { name: 'Search special rules' });
    const severe = screen.getByRole('option', { name: 'Severe' });
    fireEvent.keyDown(search, { key: 'Tab' });
    expect(severe).toHaveAttribute('aria-selected', 'true');
    const lethal = screen.getByRole('combobox', { name: 'Lethal threshold' });
    fireEvent.focus(lethal);
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    expect(screen.getByRole('listbox', { name: 'Special rules options' })).toBeInTheDocument();
    expect(screen.getByRole('listbox', { name: 'Lethal threshold options' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '4+' })).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(lethal, { key: 'ArrowDown' });
    fireEvent.keyDown(lethal, { key: 'Enter' });
    expect(lethal).toHaveValue('4+');
    expect(screen.getByRole('option', { name: 'Severe' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('listbox', { name: 'Special rules options' })).toBeInTheDocument();
  });

  it('renders a separate threshold control for each Fight profile and retains shared settings', () => {
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: /^Shoot$/ }));
    const fighterAttacks = screen.getAllByRole('combobox', { name: 'Attack dice' });
    expect(fighterAttacks).toHaveLength(2);
    const attackValues = fighterAttacks.map((input) => (input as HTMLInputElement).value);
    const fighterWeapon = screen.getByRole('combobox', { name: 'Fighter weapon' }) as HTMLInputElement;
    const retaliatorWeapon = screen.getByRole('combobox', { name: 'Retaliator weapon' }) as HTMLInputElement;
    const namesBefore = [fighterWeapon.value, retaliatorWeapon.value];
    const strategy = screen.getByRole('combobox', { name: 'Fighter strategy' }) as HTMLSelectElement;
    const strategyBefore = strategy.value;

    const fighterRuleTrigger = screen.getAllByRole('button', { name: 'Add a rule' })[0]!;
    fireEvent.click(fighterRuleTrigger);
    const fighterLethal = screen.getByRole('combobox', { name: 'Lethal threshold' });
    expect(fighterLethal).toHaveValue('6+');
    fireEvent.focus(fighterLethal);
    fireEvent.click(screen.getByRole('option', { name: '4+' }));
    expect(fighterLethal).toHaveValue('4+');
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search special rules' }), { key: 'Escape' });

    const retaliatorRuleTrigger = screen.getAllByRole('button', { name: 'Add a rule' })[1]!;
    fireEvent.click(retaliatorRuleTrigger);
    const retaliatorLethal = screen.getByRole('combobox', { name: 'Lethal threshold' });
    expect(retaliatorLethal).toHaveValue('6+');
    fireEvent.focus(retaliatorLethal);
    fireEvent.click(screen.getByRole('option', { name: '5+' }));
    expect(retaliatorLethal).toHaveValue('5+');

    expect(screen.getAllByRole('combobox', { name: 'Attack dice' }).map((input) => (input as HTMLInputElement).value)).toEqual(attackValues);
    expect([(screen.getByRole('combobox', { name: 'Fighter weapon' }) as HTMLInputElement).value, (screen.getByRole('combobox', { name: 'Retaliator weapon' }) as HTMLInputElement).value]).toEqual(namesBefore);
    expect((screen.getByRole('combobox', { name: 'Fighter strategy' }) as HTMLSelectElement).value).toBe(strategyBefore);
  });
});
