// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ShootCalculatorForm, FightCalculatorForm } from '../src/app/CalculatorForms';
import { createDefaultCalculatorTab, createDefaultFightSection, createDefaultShootAttack, createDefaultWorkspace } from '../src/domain/calculator/defaults';
import type { CalculatorTab } from '../src/domain/calculator/types';
import { calculatorWorkspaceSchema } from '../src/domain/calculator/validation';
import { toReferenceRequest } from '../src/domain/calculator/reference-adapter';
import { SettingsContext } from '../src/app/settings/SettingsContext';
import type { SettingsContextValue } from '../src/app/settings/SettingsContext';
import { DEFAULT_UI_SETTINGS } from '../src/domain/settings-defaults';

afterEach(cleanup);
function Form({ initial }: { initial: CalculatorTab }) {
  const [tab, setTab] = useState(initial);
  return <><output hidden data-testid="current-tab">{JSON.stringify(tab)}</output>{tab.mode === 'shoot' ? <ShootCalculatorForm tab={tab} onChange={setTab} /> : <FightCalculatorForm tab={tab} onChange={setTab} />}</>;
}

const buttonsSettings: SettingsContextValue = {
  settings: { ...DEFAULT_UI_SETTINGS, rulePresentation: 'buttons' },
  themes: [],
  surface: 'calculator',
  status: 'ready',
  error: '',
  saveError: '',
  updateSettings: () => undefined,
  retryLoad: () => undefined,
  retrySave: () => undefined,
};

describe('joined attack use field and protection hints', () => {
  it.each(['shoot', 'fight'] as const)('keeps %s calculable and saveable after disabling the first row and deleting the second', mode => {
    const tab = createDefaultCalculatorTab('delete'); tab.mode = mode;
    if (mode === 'shoot') tab.shoot.attacks.push(createDefaultShootAttack('second'));
    else tab.fight.fights.push(createDefaultFightSection('second'));
    render(<Form initial={tab} />);
    fireEvent.click(screen.getAllByLabelText('Enabled')[0]!);
    fireEvent.click(screen.getAllByRole('button', { name: /^Delete$/ })[1]!);
    const current = JSON.parse(screen.getByTestId('current-tab').textContent!) as CalculatorTab;
    const rows = mode === 'shoot' ? current.shoot.attacks : current.fight.fights;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.enabled).toBe(true);
    expect(screen.getByRole('combobox', { name: 'Attack use count' })).not.toBeDisabled();
    expect(toReferenceRequest(current).sourceIndices).toEqual([0]);
    const workspace = createDefaultWorkspace(); workspace.tabs = [current]; workspace.activeTabId = current.id;
    expect(calculatorWorkspaceSchema.safeParse(workspace).success).toBe(true);
  });
  it.each(['shoot', 'fight'] as const)('uses WS keyboard behavior in the %s action block, duplicates counts, and resets them', async mode => {
    const tab = createDefaultCalculatorTab('ui'); tab.mode = mode;
    render(<Form initial={tab} />);
    const input = screen.getByRole('combobox', { name: 'Attack use count' });
    expect(input).toHaveValue('×1');
    const block = input.closest('.calculator-section-actions') as HTMLElement;
    expect(block.firstElementChild).toHaveClass('calculator-use-count');
    expect(within(block).getAllByRole('button').map(b => b.textContent)).toEqual(['Reset', 'Duplicate', 'Delete']);
    fireEvent.focus(input); fireEvent.change(input, { target: { value: '99' } }); fireEvent.blur(input);
    await waitFor(() => expect(input).toHaveValue('×1'));
    fireEvent.focus(input); fireEvent.change(input, { target: { value: '3' } }); fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveValue('×3');
    fireEvent.click(input, { ctrlKey: true }); expect(input).toHaveValue('×4');
    fireEvent.click(input, { altKey: true }); expect(input).toHaveValue('×3');
    fireEvent.focus(input); fireEvent.change(input, { target: { value: '9' } }); fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).toHaveValue('×3');
    fireEvent.click(within(block).getByRole('button', { name: 'Duplicate' }));
    expect(screen.getAllByRole('combobox', { name: 'Attack use count' }).map(i => (i as HTMLInputElement).value)).toEqual(['×3', '×3']);
    fireEvent.click(screen.getByRole('button', { name: `Add ${mode === 'shoot' ? 'attack' : 'fight'} (2/${mode === 'shoot' ? 5 : 3})` }));
    expect(screen.getAllByRole('combobox', { name: 'Attack use count' }).map(i => (i as HTMLInputElement).value)).toEqual(['×3', '×3', '×1']);
    fireEvent.click(within(block).getByRole('button', { name: `Reset ${mode === 'shoot' ? 'attack' : 'fight'} 1` }));
    expect(input).toHaveValue('×1');
  });

  it('marks earlier target protections and keeps selecting and removing them row-local', () => {
    const tab = createDefaultCalculatorTab('markers');
    tab.shoot.attacks[0]!.target.rules.push({ id: 'ignoreAnyDamage' });
    tab.shoot.attacks.push(createDefaultShootAttack('second'));
    render(<Form initial={tab} />);
    const trigger = document.getElementById('shoot-attack-2-target-rules')!;
    fireEvent.click(trigger);
    const option = document.getElementById('shoot-attack-2-target-rule-ignoreAnyDamage')!;
    expect(option).toHaveClass('calculator-protection-repeat');
    expect(option.textContent).toContain('↻');
    expect(option.getAttribute('data-tooltip')).toMatch(/without refreshing.*Separate attack rows.*spent.*does not stack/);
    fireEvent.click(option);
    expect(trigger.querySelector('.calculator-protection-repeat')).toHaveTextContent('↻');
    fireEvent.click(option);
    expect(trigger).toHaveTextContent('Select special rules');
    expect(document.getElementById('shoot-attack-1-target-rules')).toHaveTextContent('Ignore First Any Damage');
  });

  it('shows repeated protection context on direct rule buttons without changing selection or engine input', () => {
    const tab = createDefaultCalculatorTab('direct-button-repeat');
    tab.shoot.attacks[0]!.target.rules.push({ id: 'ignoreAnyDamage' });
    const second = createDefaultShootAttack('second');
    second.target.rules.push({ id: 'ignoreAnyDamage' });
    const initialSecondTargetRules = structuredClone(second.target.rules);
    tab.shoot.attacks.push(second);
    const engineInput = toReferenceRequest(tab);

    render(<SettingsContext.Provider value={buttonsSettings}><Form initial={tab} /></SettingsContext.Provider>);

    const repeated = document.getElementById('shoot-attack-2-target-rule-ignoreAnyDamage')!;
    expect(repeated).toHaveClass('calculator-protection-repeat');
    expect(repeated).toHaveAttribute('aria-pressed', 'true');
    expect(repeated.getAttribute('data-tooltip')).toMatch(/Ignore one normal or critical damage instance.*without refreshing.*Separate attack rows.*spent.*does not stack/);
    const current = JSON.parse(screen.getByTestId('current-tab').textContent!) as CalculatorTab;
    expect(current.shoot.attacks[1]!.target.rules).toEqual(initialSecondTargetRules);
    expect(toReferenceRequest(current)).toEqual(engineInput);
  });

  it('does not mark disabled rows or protections from the other Fight side', () => {
    const tab = createDefaultCalculatorTab('fight-markers'); tab.mode = 'fight';
    tab.fight.fights[0]!.fighter.rules.push({ id: 'ignoreAnyDamage' });
    tab.fight.fights.push(createDefaultFightSection('second'));
    render(<Form initial={tab} />);
    fireEvent.click(document.getElementById('fight-2-retaliator-rules')!);
    expect(document.getElementById('fight-2-retaliator-rule-ignoreAnyDamage')).not.toHaveClass('calculator-protection-repeat');
    fireEvent.click(document.getElementById('fight-2-fighter-rules')!);
    expect(document.getElementById('fight-2-fighter-rule-ignoreAnyDamage')).toHaveClass('calculator-protection-repeat');
    fireEvent.click(document.getElementById('fight-1-enabled')!);
    expect(document.getElementById('fight-2-fighter-rule-ignoreAnyDamage')).not.toHaveClass('calculator-protection-repeat');
  });
});
