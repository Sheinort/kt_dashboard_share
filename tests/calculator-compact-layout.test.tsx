// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalculatorWorkspace } from '../src/app/CalculatorWorkspace';
import { createDefaultFightProfile, createDefaultShootAttacker, createDefaultShootTarget, createDefaultWorkspace } from '../src/domain/calculator/defaults';
import type { CalculatorTarget, CalculatorWeapon } from '../src/domain/calculator/types';
import { calculatorWorkspaceSchema } from '../src/domain/calculator/validation';
import type { CalculatorRepository } from '../src/repositories/calculator-repository';

afterEach(() => { cleanup(); delete document.documentElement.dataset.calculatorLayoutMode; vi.restoreAllMocks(); });

const timestamp = '2026-01-01T00:00:00.000Z';

function repositoryWithProfiles(): CalculatorRepository {
  const weapon: CalculatorWeapon = { id: 'weapon-shoot', mode: 'shoot', name: 'Bolt rifle', nameKey: 'bolt rifle', profile: { ...createDefaultShootAttacker(), weaponName: 'Bolt rifle', attack: 2, hit: 3 }, createdAt: timestamp, updatedAt: timestamp };
  const fightWeapon: CalculatorWeapon = { id: 'weapon-fight', mode: 'fight', name: 'Fight blade', nameKey: 'fight blade', profile: { ...createDefaultFightProfile(), weaponName: 'Fight blade', attack: 3, hit: 4 }, operativeHealth: 8, createdAt: timestamp, updatedAt: timestamp };
  const target: CalculatorTarget = { id: 'target-guard', name: 'Guard', nameKey: 'guard', targetHealth: 12, profile: { ...createDefaultShootTarget(), targetName: 'Guard' }, createdAt: timestamp, updatedAt: timestamp };
  return {
    workspace: { loadWorkspace: async () => null, saveWorkspace: async () => undefined },
    pins: { list: async () => [], create: async (input) => ({ ...input, id: 'pin', createdAt: timestamp, updatedAt: timestamp }), update: async (input) => input, delete: async () => undefined, reorder: async () => undefined },
    recent: { list: async () => [], append: async (input) => ({ ...input, id: 'recent', createdAt: timestamp }), trim: async () => undefined },
    weapons: { list: async () => [weapon, fightWeapon], create: async (input) => ({ ...input, id: 'created', createdAt: timestamp, updatedAt: timestamp } as CalculatorWeapon), update: async (input) => input, delete: async () => undefined },
    targets: { list: async () => [target], create: async (input) => ({ ...input, id: 'created', createdAt: timestamp, updatedAt: timestamp }), update: async (input) => input, delete: async () => undefined },
  };
}

describe('calculator compact layout contract', () => {
  it('opens compact Tabs and Dice Probability panels from the mode toolbar', async () => {
    render(<CalculatorWorkspace />);
    const tabsButton = screen.getByRole('button', { name: 'Tabs' });
    const diceButton = screen.getByRole('button', { name: 'Dice Probability' });
    const tabsPanel = document.querySelector('.calculator-tabs') as HTMLElement;
    const dicePanel = document.querySelector('.calculator-dice-host') as HTMLElement;

    expect(tabsButton).toHaveAttribute('aria-expanded', 'false');
    expect(diceButton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(tabsButton);
    expect(tabsButton).toHaveAttribute('aria-expanded', 'true');
    expect(tabsPanel).toHaveClass('calculator-tabs--compact-open');

    fireEvent.click(diceButton);
    expect(tabsButton).toHaveAttribute('aria-expanded', 'false');
    expect(diceButton).toHaveAttribute('aria-expanded', 'true');
    expect(tabsPanel).not.toHaveClass('calculator-tabs--compact-open');
    expect(dicePanel).toHaveClass('calculator-dice-host--compact-open');
    expect(dicePanel).toContainElement(await screen.findByTestId('dice-probability-toy'));

    fireEvent.click(screen.getByTestId('calculator-app'));
    expect(diceButton).toHaveAttribute('aria-expanded', 'false');
    expect(dicePanel).not.toHaveClass('calculator-dice-host--compact-open');
  });

  it('ignores legacy mobile layout metadata while stat steppers use the responsive control', async () => {
    document.documentElement.dataset.calculatorLayoutMode = 'mobile';
    render(<CalculatorWorkspace />);
    const app = screen.getByTestId('calculator-app');
    expect(app).not.toHaveAttribute('data-layout-mode');
    expect(app).not.toHaveClass('calculator-workspace--mobile-layout');
    expect(document.querySelector('.calculator-mobile-stepper')).not.toBeInTheDocument();

    const attackCount = screen.getByRole('combobox', { name: 'Attack dice' });
    const increase = screen.getByRole('button', { name: 'Increase Attack dice' });
    const decrease = screen.getByRole('button', { name: 'Decrease Attack dice' });
    expect(increase).toHaveClass('calculator-compact-step');
    expect(attackCount).toHaveValue('4');
    fireEvent.click(increase);
    expect(attackCount).toHaveValue('5');
    fireEvent.click(decrease);
    expect(attackCount).toHaveValue('4');

    const mode = screen.getByRole('button', { name: 'Piercing' });
    const piercing = screen.getByRole('combobox', { name: 'Piercing' });
    expect(mode.compareDocumentPosition(piercing) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(screen.queryByRole('button', { name: 'Increase Piercing' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Dice Probability' }));
    await screen.findByTestId('dice-probability-toy');
    const dieFace = screen.getByRole('combobox', { name: 'Die face' });
    expect(screen.queryByRole('button', { name: 'Increase Die face' })).not.toBeInTheDocument();
    fireEvent.click(dieFace, { ctrlKey: true });
    expect(dieFace).toHaveValue('6');
  });

  it('preserves saved window dimensions while normalizing legacy target defence', () => {
    const workspace = createDefaultWorkspace();
    workspace.window = { x: 100, y: 120, width: 960, height: 720 };
    workspace.tabs[0]!.shoot.attacks[0]!.target.defence = 1;
    const normalized = calculatorWorkspaceSchema.parse(workspace);
    expect(normalized.window).toEqual({ x: 100, y: 120, width: 960, height: 720 });
    expect(normalized.tabs[0]!.shoot.attacks[0]!.target.defence).toBe(3);
  });

  it('uses one searchable profile field and copies selected values', async () => {
    render(<CalculatorWorkspace repository={repositoryWithProfiles()} />);
    const weapon = await waitFor(() => screen.getByRole('combobox', { name: 'shoot-attack-1 shooter weapon' }));
    fireEvent.focus(weapon);
    expect(screen.getByRole('option', { name: 'Bolt rifle' })).toBeInTheDocument();
    fireEvent.change(weapon, { target: { value: 'Bolt' } });
    expect(screen.getByRole('combobox', { name: 'Attack dice' })).toHaveValue('4');
    expect(weapon).toHaveValue('Bolt');
    fireEvent.keyDown(weapon, { key: 'Enter' });
    expect(screen.getByRole('combobox', { name: 'Attack dice' })).toHaveValue('2');
    expect(screen.getByRole('combobox', { name: 'Weapon skill' })).toHaveValue('3+');
    const normalDamage = screen.getByRole('combobox', { name: 'Normal damage' });
    fireEvent.change(normalDamage, { target: { value: '7' } });
    fireEvent.keyDown(normalDamage, { key: 'Enter' });
    expect(weapon).toHaveValue('Bolt rifle*');
  });

  it('uses clickable P and Accurate labels instead of separate mode toggles', () => {
    render(<CalculatorWorkspace />);
    const piercingMode = screen.getByRole('button', { name: 'Piercing' });
    const accurateMode = screen.getByRole('button', { name: 'Accurate' });
    expect(piercingMode.closest('.calculator-mode-stat')).toHaveClass('calculator-field');
    expect(accurateMode.closest('.calculator-mode-stat')).toHaveClass('calculator-field');
    expect(piercingMode).not.toHaveClass('calculator-pill-toggle');
    expect(accurateMode).not.toHaveClass('calculator-pill-toggle');
    fireEvent.click(piercingMode);
    fireEvent.click(accurateMode);
    expect(screen.getByRole('button', { name: 'Pierce-Crit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Acc-Crit' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unconditional Piercing' })).not.toBeInTheDocument();
    expect(document.querySelector('.calculator-primary-stat-row .calculator-stat-toggle')).not.toBeInTheDocument();
    expect(document.querySelector('.calculator-secondary-row .calculator-stat-toggle')).not.toBeInTheDocument();
  });

  it('preserves values when switching between paired modes', () => {
    render(<CalculatorWorkspace />);

    const piercing = screen.getByRole('combobox', { name: 'Piercing' });
    fireEvent.change(piercing, { target: { value: '2' } });
    fireEvent.keyDown(piercing, { key: 'Enter' });
    expect(piercing).toHaveValue('2');
    fireEvent.click(screen.getByRole('button', { name: 'Piercing' }));
    expect(screen.getByRole('button', { name: 'Pierce-Crit' })).toBeInTheDocument();
    expect(piercing).toHaveValue('2');

    const accurate = screen.getByRole('combobox', { name: 'Accurate dice' });
    fireEvent.change(accurate, { target: { value: '2' } });
    fireEvent.keyDown(accurate, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Accurate' }));
    expect(accurate).toHaveValue('2');

    const retained = screen.getByRole('combobox', { name: 'Retained saves' });
    fireEvent.change(retained, { target: { value: '2' } });
    fireEvent.keyDown(retained, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Cover' }));
    expect(screen.getByRole('button', { name: 'Cov-Crit' })).toBeInTheDocument();
    expect(retained).toHaveValue('2');
    fireEvent.click(screen.getByRole('button', { name: 'Cov-Crit' }));
    expect(retained).toHaveValue('2');

    expect(screen.getByRole('combobox', { name: 'Reduce damage threshold' })).toBeEnabled();
  });

  it('groups each mode label with its editable value cell', () => {
    render(<CalculatorWorkspace />);
    const fields = [
      { label: 'Piercing', value: 'Piercing', next: 'Pierce-Crit', tooltip: 'Piercing', specialClass: undefined },
      { label: 'Accurate', value: 'Accurate dice', next: 'Acc-Crit', tooltip: 'Accurate', specialClass: undefined },
      { label: 'Cover', value: 'Retained saves', next: 'Cov-Crit', tooltip: 'Cover', specialClass: 'calculator-cov-mode-stat' },
    ];

    for (const field of fields) {
      const label = screen.getByRole('button', { name: field.label });
      const value = screen.getByRole('combobox', { name: field.value });
      expect(label).toHaveAttribute('data-tooltip', field.tooltip);
      expect(label.closest('.calculator-toggle-field')).toContainElement(value);
      if (field.specialClass) expect(label.closest('.calculator-toggle-field')).toHaveClass(field.specialClass);
      else expect(label.closest('.calculator-toggle-field')).not.toHaveClass('calculator-cov-mode-stat');
      expect(label).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(value);
      expect(value).toHaveAttribute('aria-expanded', 'true');
      fireEvent.mouseDown(document.body);
      fireEvent.click(label);
      const nextLabel = screen.getByRole('button', { name: field.next });
      expect(nextLabel).toHaveAttribute('aria-pressed', 'true');
      expect(nextLabel).toHaveAttribute('data-tooltip', `${field.tooltip} Crit`);
    }
  });

  it('keeps automatic reduction selectable in Fight and preserves it through Off mode', () => {
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Shoot' }));
    const mode = screen.getAllByRole('button', { name: 'Damage reduction mode' })[0]!;
    const roll = screen.getAllByRole('combobox', { name: 'Reduce damage roll' })[0]!;
    expect(roll).toBeEnabled();
    expect(roll).toHaveValue('Automatic');
    expect(roll.parentElement).toHaveClass('calculator-reduction-roll-control--automatic');
    expect(roll.parentElement).toHaveAttribute('data-filtering', 'false');
    fireEvent.click(mode);
    fireEvent.focus(roll);
    expect(screen.getByRole('option', { name: 'Automatic' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: '3+' }));
    expect(roll).toHaveValue('3+');
    expect(roll.parentElement).not.toHaveClass('calculator-reduction-roll-control--automatic');
    fireEvent.focus(roll);
    fireEvent.click(screen.getByRole('option', { name: 'Automatic' }));
    fireEvent.click(mode);
    fireEvent.click(mode);
    expect(roll).toBeEnabled();
    expect(roll).toHaveValue('Automatic');
    expect(roll.parentElement).toHaveClass('calculator-reduction-roll-control--automatic');
    expect(roll.parentElement).toHaveAttribute('data-filtering', 'false');
  });

  it('keeps WS and S thresholds as validated in-cell values', () => {
    render(<CalculatorWorkspace />);
    const weaponSkill = screen.getByRole('combobox', { name: 'Weapon skill' });
    const save = screen.getByRole('combobox', { name: 'Save' });
    expect(weaponSkill).toHaveValue('4+');
    expect(save).toHaveValue('4+');
    expect(weaponSkill.parentElement?.querySelector('.calculator-number-suffix')).not.toBeInTheDocument();
    fireEvent.change(weaponSkill, { target: { value: '5' } });
    expect(screen.getAllByRole('option', { name: '5+' })).toHaveLength(1);
    fireEvent.keyDown(weaponSkill, { key: 'Tab' });
    expect(weaponSkill).toHaveValue('5+');
  });

  it('opens value choices on click and filters them before committing', () => {
    render(<CalculatorWorkspace />);
    const attack = screen.getByRole('combobox', { name: 'Attack dice' });
    fireEvent.click(attack);
    const attackOptions = screen.getByRole('listbox', { name: 'A options' });
    expect(attackOptions.querySelectorAll('[role="option"]')).toHaveLength(6);
    fireEvent.change(attack, { target: { value: '6' } });
    expect(attackOptions.querySelectorAll('[role="option"]')).toHaveLength(1);
    fireEvent.keyDown(attack, { key: 'Enter' });
    expect(attack).toHaveValue('6');
  });

  it('steps values with Alt-click and Ctrl-click', () => {
    render(<CalculatorWorkspace />);
    const attack = screen.getByRole('combobox', { name: 'Attack dice' });
    fireEvent.focus(attack);
    fireEvent.mouseDown(attack, { altKey: true });
    fireEvent.click(attack, { altKey: true });
    expect(attack).toHaveValue('3');
    expect(attack).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).not.toBe(attack);
    fireEvent.mouseDown(attack, { ctrlKey: true });
    fireEvent.click(attack, { ctrlKey: true });
    expect(attack).toHaveValue('4');

    const weaponSkill = screen.getByRole('combobox', { name: 'Weapon skill' });
    fireEvent.mouseDown(weaponSkill, { altKey: true });
    fireEvent.click(weaponSkill, { altKey: true });
    expect(weaponSkill).toHaveValue('3+');
    fireEvent.mouseDown(weaponSkill, { ctrlKey: true });
    fireEvent.click(weaponSkill, { ctrlKey: true });
    expect(weaponSkill).toHaveValue('4+');
  });

  it('closes calculator dropdowns when the pointer is pressed outside', () => {
    render(<CalculatorWorkspace />);
    const attack = screen.getByRole('combobox', { name: 'Attack dice' });
    fireEvent.click(attack);
    expect(attack).toHaveAttribute('aria-expanded', 'true');
    fireEvent.mouseDown(document.body);
    expect(attack).toHaveAttribute('aria-expanded', 'false');

    const weapon = screen.getByRole('combobox', { name: 'shoot-attack-1 shooter weapon' });
    fireEvent.click(weapon);
    expect(weapon).toHaveAttribute('aria-expanded', 'true');
    fireEvent.mouseDown(document.body);
    expect(weapon).toHaveAttribute('aria-expanded', 'false');

    const rerolls = screen.getByRole('button', { name: 'Shooter rerolls' });
    fireEvent.click(rerolls);
    expect(rerolls).toHaveAttribute('aria-expanded', 'true');
    fireEvent.mouseDown(document.body);
    expect(rerolls).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps shared Fight state inside the first profile columns', async () => {
    render(<CalculatorWorkspace />);
    expect(screen.queryByText('Rerolls')).not.toBeInTheDocument();
    const coverMode = screen.getByRole('button', { name: 'Cover' });
    expect(coverMode).not.toHaveClass('calculator-pill-toggle');
    fireEvent.click(coverMode);
    expect(screen.getByRole('button', { name: 'Cov-Crit' })).toBeInTheDocument();
    expect(document.querySelector('.calculator-target-primary-toggle')).toHaveTextContent('Obscured');
    expect(document.querySelector('.calculator-target-secondary-toggle')).toHaveTextContent('Inv');
    expect(document.querySelector('.calculator-target-primary-toggle .calculator-switch-indicator')).not.toBeInTheDocument();
    expect(document.querySelector('.calculator-target-secondary-toggle .calculator-switch-indicator')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Shoot' }));
    expect(screen.queryByText('Shared Fight State')).not.toBeInTheDocument();
    expect(screen.getAllByRole('combobox', { name: 'Fighter Health' })).toHaveLength(1);
    expect(screen.getAllByRole('combobox', { name: 'Retaliator Health' })).toHaveLength(1);
    const fighterStats = Array.from(document.querySelectorAll('.calculator-fight-section:first-of-type .calculator-profile-panel:first-child .calculator-primary-stat-row > *')).map((stat) => stat.querySelector('span')?.textContent);
    expect(fighterStats).toEqual(['W', 'A', 'WS', 'DMG']);
    const retaliatorStats = Array.from(document.querySelectorAll('.calculator-fight-section:first-of-type .calculator-profile-panel:last-child .calculator-primary-stat-row > *')).map((stat) => stat.querySelector('span')?.textContent);
    expect(retaliatorStats).toEqual(['W', 'A', 'WS', 'DMG']);
    fireEvent.click(screen.getByRole('button', { name: 'Add fight (1/3)' }));
    expect(screen.getAllByRole('button', { name: 'Swap Fighter and Retaliator' })).toHaveLength(4);
    expect(screen.queryByRole('button', { name: 'Save fighter weapon' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('combobox', { name: 'Fighter Health' })).toHaveLength(2);
    expect(screen.getAllByRole('combobox', { name: 'Retaliator Health' })).toHaveLength(2);
    expect(screen.getAllByRole('combobox', { name: 'Fighter Health' })[1]).toBeDisabled();
    expect(screen.getAllByRole('combobox', { name: 'Retaliator Health' })[1]).toBeDisabled();
    expect(screen.getAllByRole('combobox', { name: 'Fighter strategy' })).toHaveLength(1);
    expect(screen.getAllByRole('combobox', { name: 'Retaliator strategy' })).toHaveLength(1);
    const secondFightStats = Array.from(document.querySelectorAll('.calculator-fight-section:nth-of-type(2) .calculator-profile-panel:first-child .calculator-primary-stat-row > *')).map((stat) => stat.querySelector('span')?.textContent);
    expect(secondFightStats).toEqual(['W', 'A', 'WS', 'DMG']);
    expect(document.querySelectorAll('.calculator-fight-section:nth-of-type(2) .calculator-compact-stat--disabled')).toHaveLength(2);
  });

  it('keeps Fight settings structured and does not duplicate Reduce Damage in Special Rules', () => {
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Shoot' }));

    const firstFight = document.querySelector('.calculator-fight-section') as HTMLElement;
    expect(firstFight.querySelector('.calculator-fight-profile-panel--fighter')).toBeInTheDocument();
    expect(firstFight.querySelector('.calculator-fight-profile-panel--retaliator')).toBeInTheDocument();
    expect(firstFight.querySelector('.calculator-fight-reduce-row')).not.toBeInTheDocument();
    expect(firstFight.querySelectorAll('.calculator-fight-settings')).toHaveLength(2);
    expect(firstFight.querySelectorAll('.calculator-fight-settings-primary > *')).toHaveLength(2);
    expect(firstFight.querySelectorAll('.calculator-fight-strategy-row .calculator-fight-strategy-field')).toHaveLength(2);
    expect(firstFight.querySelectorAll('.calculator-fight-settings-primary .calculator-reroll-select')).toHaveLength(2);
    expect(firstFight.querySelectorAll('.calculator-fight-settings-reduction .calculator-compact-stat')).toHaveLength(2);
    expect(firstFight.querySelectorAll('.calculator-rules .calculator-rule-mode-stat')).toHaveLength(0);
    expect(firstFight.querySelectorAll('[aria-label="Reduce damage threshold"]')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Add fight (1/3)' }));
    const secondFight = document.querySelector('.calculator-fight-section:nth-of-type(2)') as HTMLElement;
    expect(secondFight.querySelectorAll('.calculator-fight-settings-primary--later')).toHaveLength(2);
    expect(secondFight.querySelectorAll('.calculator-fight-settings-primary > *')).toHaveLength(2);
    expect(secondFight.querySelectorAll('.calculator-fight-settings-primary .calculator-strategy-field')).toHaveLength(0);
    expect(secondFight.querySelectorAll('.calculator-fight-settings-primary .calculator-reroll-select')).toHaveLength(2);
    expect(secondFight.querySelectorAll('.calculator-fight-settings-reduction .calculator-compact-stat')).toHaveLength(2);
  });

  it('keeps Fight weapon profiles searchable without inline save buttons', async () => {
    render(<CalculatorWorkspace repository={repositoryWithProfiles()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Shoot' }));
    const fighterWeapon = screen.getByRole('combobox', { name: 'Fighter weapon' });
    fireEvent.focus(fighterWeapon);
    expect(await waitFor(() => screen.getByRole('option', { name: 'Fight blade' }))).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Bolt rifle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save fighter weapon' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save retaliator weapon' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Swap Fighter and Retaliator' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Swap Fighter and Retaliator' }).every(button => button.getAttribute('data-tooltip')?.includes('across all fights'))).toBe(true);
  });

  it('preserves Fight section controls and shared state through sequence edits and mode switches', () => {
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Shoot' }));
    const fighterHealth = screen.getByRole('combobox', { name: 'Fighter Health' });
    fireEvent.change(fighterHealth, { target: { value: '12' } });
    fireEvent.keyDown(fighterHealth, { key: 'Enter' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Fighter strategy' }), { target: { value: 'allStrike' } });

    fireEvent.click(screen.getByRole('button', { name: 'Add fight (1/3)' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Duplicate' })[0]!);
    expect(document.querySelectorAll('.calculator-fight-section')).toHaveLength(3);
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    expect(document.querySelectorAll('.calculator-fight-section')).toHaveLength(2);

    const enabled = screen.getAllByLabelText('Enabled')[0]!;
    fireEvent.click(enabled);
    expect(enabled).not.toBeChecked();
    const swapButtons = screen.getAllByRole('button', { name: 'Swap Fighter and Retaliator' });
    expect(swapButtons.slice(0, 2).every(button => (button as HTMLButtonElement).disabled)).toBe(true);
    expect(swapButtons.slice(2).every(button => !(button as HTMLButtonElement).disabled)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Fight' }));
    fireEvent.click(screen.getByRole('button', { name: 'Shoot' }));
    expect(screen.getAllByRole('combobox', { name: 'Fighter Health' })[0]).toHaveValue('12');
    expect(screen.getByRole('combobox', { name: 'Fighter strategy' })).toHaveValue('allStrike');
  });
});
