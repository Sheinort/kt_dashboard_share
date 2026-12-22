// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AutocompleteLookup } from '../src/app/AutocompleteLookup';
import { CalculatorApp } from '../src/app/CalculatorApp';
import { CalculatorWorkspace } from '../src/app/CalculatorWorkspace';
import { calculatorUrl, isCalculatorRoute } from '../src/app/app-route';
import { App } from '../src/app/App';
import type { LookupValue } from '../src/domain/lookups';

function nameTabs() {
  screen.getAllByRole('tab').forEach((tab,index) => {
    fireEvent.contextMenu(tab);
    fireEvent.click(screen.getByRole('menuitem', {name:'Rename'}));
    fireEvent.change(screen.getByRole('textbox',{name:'Tab name'}),{target:{value:'Calculator '+(index+1)}});
    fireEvent.click(screen.getByRole('button',{name:'Save'}));
  });
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const options: LookupValue[] = [
  { id: 'alpha', kind: 'team', name: 'Alpha', active: true, isOfficial: true },
  { id: 'beta', kind: 'team', name: 'Beta', active: true, isOfficial: true },
  { id: 'gamma', kind: 'team', name: 'Gamma', active: true, isOfficial: true },
];

describe('calculator route scaffolding', () => {
  it('recognizes the calculator query and path without treating the main route as calculator', () => {
    expect(isCalculatorRoute({ pathname: '/', search: '' })).toBe(false);
    expect(isCalculatorRoute({ pathname: '/', search: '?window=calculator' })).toBe(true);
    expect(isCalculatorRoute({ pathname: '/calculator', search: '' })).toBe(true);
  });

  it('creates a calculator URL while preserving existing query parameters', () => {
    expect(calculatorUrl('https://example.test/?preview=true')).toBe('https://example.test/?preview=true&window=calculator');
    expect(calculatorUrl('https://example.test/?preview=true', true)).toBe('https://example.test/calculator.html?preview=true&window=calculator');
    expect(calculatorUrl('https://example.test/project/?preview=true', true)).toBe('https://example.test/project/calculator.html?preview=true&window=calculator');
    expect(calculatorUrl('https://example.test/project/index.html', true)).toBe('https://example.test/project/calculator.html?window=calculator');
  });

  it('renders an isolated calculator entry', () => {
    render(<CalculatorApp />);
    expect(screen.getByTestId('calculator-app')).toBeInTheDocument();
    expect(screen.queryByText('BROWSER PREVIEW')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Kill Team calculator' })).not.toBeInTheDocument();
    expect(screen.queryByText('Match history')).not.toBeInTheDocument();
  });

  it('opens a new browser tab on every preview request', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<App startupRepository={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Calculator' }));
    expect(open).toHaveBeenCalledWith(expect.stringContaining('window=calculator'), '_blank', 'noopener,noreferrer');
  });
});

describe('calculator workspace shell', () => {
  it('starts with one Shoot tab and preserves each mode state while switching', () => {
    render(<CalculatorWorkspace />);
    expect(screen.getByRole('tab', { name: /^Shoot\s4 4\+ 3\/4 - 8w 4\+\sUnnamed - Unnamed$/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Shooting calculator' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Shoot' }));
    expect(screen.getByRole('heading', { name: 'Fighting calculator' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fight' }));
    expect(screen.getByRole('heading', { name: 'Shooting calculator' })).toBeInTheDocument();
  });

  it('uses the mode switch for Shoot and Fight without exposing pin controls', () => {
    render(<CalculatorWorkspace />);
    expect(screen.getByRole('button', { name: 'Shoot' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Pin calculation' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /pinned/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move Calculator 1 left' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move Calculator 1 right' })).not.toBeInTheDocument();
  });

  it('shows the mode icon and updates the automatic accessible tab name', () => {
    render(<CalculatorWorkspace />);
    const tab = screen.getByRole('tab');
    expect(tab.querySelector('.calculator-tab-title')).toBeInTheDocument();
    const icon = tab.querySelector('.calculator-tab-title .calculator-toggle-icon--image') as HTMLElement;
    expect(icon).toHaveAttribute('aria-hidden', 'true');
    expect(icon.style.maskImage).toContain('bullets');
    fireEvent.click(screen.getByRole('button', { name: 'Shoot' }));
    expect(tab).toHaveAccessibleName(/^Fight\s/);
    expect(icon.style.maskImage).toContain('sword-clash');
    expect(tab.parentElement!.querySelector('.calculator-tab-close')).toBeInTheDocument();
  });

  it('uses the shared later-attack defense row and Dice Probability row structure', async () => {
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Add attack (1/5)' }));

    const secondDefenseRow = document.querySelector('.calculator-target-defense-row--without-health');
    expect(secondDefenseRow).toBeInTheDocument();
    expect(within(secondDefenseRow as HTMLElement).getByRole('button', { name: 'Inv' })).toBeInTheDocument();
    expect(within(secondDefenseRow as HTMLElement).getByRole('button', { name: 'Obscured' })).toBeInTheDocument();

    // This is a React.lazy boundary; full-suite worker contention can delay its module load.
    const dice = await screen.findByTestId('dice-probability-toy', {}, { timeout: 15_000 });
    const rows = Array.from(dice.querySelectorAll('.calculator-dice-line'));
    expect(rows).toHaveLength(2);
    expect(dice.querySelector('.calculator-dice-heading-line h3')).toHaveTextContent('Dice Probability:');
    expect(dice.querySelector('.calculator-dice-heading-line .calculator-dice-result')).toHaveTextContent('80.25%');
    expect(rows.every((row) => row.querySelector('.calculator-dice-line-label') && row.querySelector('.calculator-dice-line-content'))).toBe(true);
    expect(rows.map((row) => row.querySelector('.calculator-dice-line-label')?.textContent)).toEqual(['Amount of dice:', 'At least']);
  }, 20_000); // Allow the existing 15-second lazy-module wait to finish before the test deadline.

  it('reorders tabs by dragging and closes tabs with their cross button', () => {
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Add calculator tab' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add calculator tab' }));
    nameTabs();
    const firstTab = screen.getByRole('tab', { name: /^Calculator 1(?: - [^ ]+)? (?!copy)/ });
    const secondTab = screen.getByRole('tab', { name: /^Calculator 2(?: - [^ ]+)? (?!copy)/ });
    const thirdTab = screen.getByRole('tab', { name: /^Calculator 3(?: - [^ ]+)? (?!copy)/ });
    fireEvent.pointerDown(firstTab.parentElement!, { button: 0 });
    fireEvent.pointerEnter(thirdTab.parentElement!);
    fireEvent.pointerUp(window);
    expect(screen.getAllByRole('tab').map((tab) => tab.querySelector('.calculator-tab-label-line')?.textContent?.split(' - ')[0])).toEqual(['Calculator 2', 'Calculator 3', 'Calculator 1']);
    fireEvent.pointerDown(firstTab.parentElement!, { button: 0 });
    fireEvent.pointerEnter(secondTab.parentElement!);
    fireEvent.pointerUp(window);
    expect(screen.getAllByRole('tab').map((tab) => tab.querySelector('.calculator-tab-label-line')?.textContent?.split(' - ')[0])).toEqual(['Calculator 1', 'Calculator 2', 'Calculator 3']);
    const secondTabClose = screen.getByRole('tab', { name: /^Calculator 2(?: - [^ ]+)? (?!copy)/ }).parentElement!.querySelector('[data-tab-close="true"]');
    expect(secondTabClose).not.toBeNull();
    fireEvent.click(secondTabClose!);
    expect(screen.queryByRole('tab', { name: /^Calculator 2(?: - [^ ]+)? (?!copy)/ })).not.toBeInTheDocument();
    const thirdTabClose = screen.getByRole('tab', { name: /^Calculator 3(?: - [^ ]+)? (?!copy)/ }).parentElement!.querySelector('[data-tab-close="true"]');
    expect(thirdTabClose).not.toBeNull();
    fireEvent.click(thirdTabClose!);
    expect(screen.getByRole('tab', { name: /^Calculator 1(?: - [^ ]+)? (?!copy)/ }).parentElement!.querySelector('[data-tab-close="true"]')).toBeDisabled();
  });

  it('places shooting health in the first target and supports counted rerolls', () => {
    render(<CalculatorWorkspace />);
    expect(screen.queryByText('Shared Target')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Health' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Obscured' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText(/All displayed probabilities use exhaustive/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Shooter rerolls' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Target rerolls' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Shooter rerolls' }));
    const reroll = screen.getByRole('button', { name: 'Reroll' });
    expect(reroll).toBeEnabled();
    fireEvent.click(reroll);
    fireEvent.click(reroll);
    expect(screen.getByRole('button', { name: 'Shooter rerolls' })).toHaveAttribute('data-tooltip', 'Reroll ×2');
    fireEvent.click(screen.getByRole('button', { name: 'Remove one Reroll' }));
    expect(screen.getByRole('button', { name: 'Shooter rerolls' })).toHaveAttribute('data-tooltip', 'Reroll ×1');
    fireEvent.click(screen.getByRole('button', { name: 'Add attack (1/5)' }));
    expect(screen.getByRole('combobox', { name: 'Health' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: /Attack/ })).toHaveLength(1);
    expect(screen.queryByLabelText('shoot-attack-2-health')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('shoot-attack-2-defence')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('shoot-attack-2-save')).not.toBeInTheDocument();
    expect(document.getElementById('shoot-attack-2-retained-saves')).toBeInTheDocument();
    expect(document.getElementById('shoot-attack-2-obscured')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /rerolls$/i })).toHaveLength(4);
  });

  it('uses a multi-select for special rules without rendering tags below it', () => {
    render(<CalculatorWorkspace />);
    const addRule = screen.getAllByRole('button', { name: 'Add a rule' })[0];
    expect(addRule).toBeDefined();
    fireEvent.click(addRule!);
    const menu = screen.getByRole('listbox', { name: 'Special rules options' });
    const punishing = within(menu).getByRole('option', { name: 'Punishing' });
    fireEvent.mouseEnter(punishing);
    expect(punishing).toHaveClass('calculator-rule-option--highlighted');
    fireEvent.mouseLeave(punishing);
    expect(punishing).not.toHaveClass('calculator-rule-option--highlighted');
    fireEvent.click(punishing);
    expect(screen.queryByRole('button', { name: 'Remove Punishing' })).not.toBeInTheDocument();
    expect(document.querySelector('.calculator-rule-list')).not.toBeInTheDocument();
    expect(punishing).toHaveAttribute('aria-selected', 'true');
    expect(punishing.querySelector('.calculator-rule-selected-mark')).toBeNull();
    fireEvent.click(punishing);
    expect(screen.queryByRole('button', { name: 'Remove Punishing' })).not.toBeInTheDocument();
    expect(punishing).toHaveAttribute('aria-selected', 'false');
  });

  it('searches special rules without selecting while typing and supports keyboard selection', () => {
    render(<CalculatorWorkspace />);
    const addRule = screen.getAllByRole('button', { name: 'Add a rule' })[0];
    fireEvent.click(addRule!);
    const search = screen.getByRole('searchbox', { name: 'Search special rules' });
    fireEvent.change(search, { target: { value: 'severe' } });
    const severe = screen.getByRole('option', { name: 'Severe' });
    expect(severe).toHaveAttribute('aria-selected', 'false');
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(severe).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(screen.queryByRole('listbox', { name: 'Special rules options' })).not.toBeInTheDocument();
  });

  it('offers Sanctifiers Blaze as an available Special rule and Punishing for Fight', () => {
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Add a rule' })[0]!);
    const menu = screen.getByRole('listbox', { name: 'Special rules options' });
    const blaze = within(within(menu).getByRole('group', { name: 'Special rules' })).getByRole('option', { name: 'Sanctifiers Blaze' });
    expect(blaze).toBeEnabled();
    expect(blaze).toHaveAttribute('data-tooltip', expect.stringContaining('Once across the whole shooting sequence'));
    fireEvent.click(blaze);
    expect(blaze).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search special rules' }), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: /^Shoot$/ }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Add a rule' })[0]!);
    const punishing = screen.getByRole('option', { name: 'Punishing' });
    expect(punishing).toBeEnabled();
    fireEvent.click(punishing);
    expect(punishing).toHaveAttribute('aria-selected', 'true');
  });

  it('offers Purity Seals in Common for Shoot and Fight', () => {
    render(<CalculatorWorkspace />);
    for (const mode of ['Shoot', 'Fight']) {
      if (mode === 'Fight') fireEvent.click(screen.getByRole('button', { name: /^Shoot$/ }));
      fireEvent.click(screen.getAllByRole('button', { name: 'Add a rule' })[0]!);
      const core = screen.getByRole('group', { name: 'Common rules' });
      const purity = within(core).getByRole('option', { name: 'Purity Seals' });
      expect(purity).toBeEnabled();
      fireEvent.click(purity);
      expect(purity).toHaveAttribute('aria-selected', 'true');
      expect(purity).toHaveAttribute('data-tooltip', expect.stringContaining('After rerolls'));
      fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search special rules' }), { key: 'Escape' });
    }
  });

  it('selects and clears Crit Fish Relentless in reroll controls for both modes', () => {
    render(<CalculatorWorkspace />);
    for (const mode of ['Shoot', 'Fight']) {
      if (mode === 'Fight') fireEvent.click(screen.getByRole('button', { name: /^Shoot$/ }));
      const trigger = screen.getAllByRole('button', { name: /^(Shooter|Fighter) rerolls$/ })[0]!;
      fireEvent.click(trigger);
      const option = screen.getByRole('option', { name: 'Crit Fish Relentless' });
      fireEvent.click(option);
      expect(option).toHaveAttribute('aria-selected', 'true');
      expect(trigger).toHaveAttribute('data-tooltip', 'Crit Fish Relentless');
      fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
      expect(option).toHaveAttribute('aria-selected', 'false');
      expect(trigger).toHaveAttribute('data-tooltip', 'Select rerolls…');
      fireEvent.click(trigger);
    }
  });



  it('edits damage reduction mode, threshold and roll without duplicating Special Rules', () => {
    render(<CalculatorWorkspace />);
    expect(screen.getByRole('button', { name: 'Damage reduction mode' })).toHaveTextContent('Reduce-Off');
    const mode = screen.getByRole('button', { name: 'Damage reduction mode' });
    const threshold = screen.getByRole('combobox', { name: 'Reduce damage threshold' });
    const roll = screen.getByRole('combobox', { name: 'Reduce damage roll' });
    expect(threshold).toBeEnabled();
    expect(roll).toBeEnabled();
    fireEvent.focus(threshold);
    fireEvent.change(threshold, { target: { value: '2' } });
    fireEvent.keyDown(threshold, { key: 'Enter' });
    expect(threshold).toHaveValue('2↑');
    expect(mode).toHaveTextContent('Reduce-Off');
    fireEvent.click(mode);
    expect(mode).toHaveTextContent('Reduce-All');
    expect(threshold).toBeEnabled();
    expect(roll).toHaveValue('Automatic');
    expect(roll.parentElement).toHaveClass('calculator-reduction-roll-control--automatic');
    expect(roll.parentElement).toHaveAttribute('data-filtering', 'false');
    fireEvent.focus(roll);
    expect(roll.parentElement).toHaveAttribute('data-filtering', 'false');
    expect(screen.getByRole('option', { name: 'Automatic' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.change(threshold, { target: { value: '4' } });
    fireEvent.keyDown(threshold, { key: 'Enter' });
    fireEvent.change(roll, { target: { value: '5' } });
    expect(roll.parentElement).toHaveAttribute('data-filtering', 'true');
    fireEvent.keyDown(roll, { key: 'Enter' });
    expect(threshold).toHaveValue('4↑');
    expect(roll).toHaveValue('5+');
    fireEvent.click(mode);
    expect(mode).toHaveTextContent('Reduce-Norm');
    fireEvent.click(mode);
    expect(threshold).toBeEnabled();
    fireEvent.click(mode);
    expect(threshold).toHaveValue('4↑');
    expect(roll).toHaveValue('5+');
    expect(screen.getByRole('button', { name: 'Inv' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Inv' }));
    expect(screen.getByRole('button', { name: 'Inv' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getAllByRole('button', { name: 'Add a rule' })[1]!);
    expect(within(screen.getByRole('listbox', { name: 'Special rules options' })).queryByRole('option', { name: /Reduce Damage/ })).not.toBeInTheDocument();
  });

  it('removes target save controls and preserves quick defensive toggles', () => {
    const prompt = vi.spyOn(window, 'prompt');
    render(<CalculatorWorkspace />);
    expect(screen.queryByRole('button', { name: 'Save target' })).not.toBeInTheDocument();
    expect(prompt).not.toHaveBeenCalled();
    const invul = screen.getByRole('button', { name: 'Inv' });
    expect(invul).toBeEnabled();
    fireEvent.click(invul);
    expect(invul).toHaveAttribute('aria-pressed', 'true');
  });

  it('adds, duplicates, reorders, renames, and closes tabs without closing the final tab', () => {
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Add calculator tab' }));
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    nameTabs();
    const secondTab = screen.getByRole('tab', { name: /^Calculator 2(?: - [^ ]+)? (?!copy)/ });
    fireEvent.contextMenu(secondTab);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Calculator 2 copy(?: - [^ ]+)? (?!copy)/ })).toBeInTheDocument();
    fireEvent.contextMenu(screen.getByRole('tab', { name: /^Calculator 2 copy(?: - [^ ]+)? (?!copy)/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Tab name' }), { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('tab', { name: /^Renamed(?: - [^ ]+)? (?!copy)/ })).toBeInTheDocument();
    fireEvent.contextMenu(screen.getByRole('tab', { name: /^Renamed(?: - [^ ]+)? (?!copy)/ }));
    expect(screen.queryByRole('menuitem', { name: 'Close' })).not.toBeInTheDocument();
    fireEvent.pointerDown(document.querySelector('.calculator-tab-list')!, { button: 0 });
    fireEvent.click(screen.getByRole('tab', { name: /^Renamed(?: - [^ ]+)? (?!copy)/ }).parentElement!.querySelector('[data-tab-close="true"]')!);
    const remainingTab = screen.getAllByRole('tab')[0]!;
    fireEvent.click(remainingTab.parentElement!.querySelector('[data-tab-close="true"]')!);
    const finalTab = screen.getAllByRole('tab')[0];
    expect(finalTab).toBeDefined();
    expect(finalTab!.parentElement!.querySelector('[data-tab-close="true"]')).toBeDisabled();
  });

  it('dismisses the tab menu inside the sidebar and blocks dragging while it is open', () => {
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Add calculator tab' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add calculator tab' }));
    nameTabs();
    const firstTab = screen.getByRole('tab', { name: /^Calculator 1(?: - [^ ]+)? (?!copy)/ });
    const secondTab = screen.getByRole('tab', { name: /^Calculator 2(?: - [^ ]+)? (?!copy)/ });
    const thirdTab = screen.getByRole('tab', { name: /^Calculator 3(?: - [^ ]+)? (?!copy)/ });

    fireEvent.contextMenu(secondTab);
    fireEvent.pointerDown(firstTab.parentElement!, { button: 0 });
    fireEvent.pointerEnter(thirdTab.parentElement!);
    fireEvent.pointerUp(window);

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.querySelector('.calculator-tab-label-line')?.textContent?.split(' - ')[0])).toEqual(['Calculator 1', 'Calculator 2', 'Calculator 3']);
  });

  it('strongly marks the dragged tab without a reorder-dependent hover state', () => {
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Add calculator tab' }));
    nameTabs();
    const firstWrapper = screen.getByRole('tab', { name: /^Calculator 1(?: - [^ ]+)? (?!copy)/ }).parentElement!;
    const secondWrapper = screen.getByRole('tab', { name: /^Calculator 2(?: - [^ ]+)? (?!copy)/ }).parentElement!;

    fireEvent.pointerDown(firstWrapper, { button: 0 });
    expect(firstWrapper).toHaveClass('calculator-tab-wrapper--dragging');
    fireEvent.pointerEnter(secondWrapper);
    expect(secondWrapper).not.toHaveClass('calculator-tab-wrapper--drag-over');
    fireEvent.pointerUp(window);
    expect(firstWrapper).not.toHaveClass('calculator-tab-wrapper--dragging');
  });

  it('keeps one sequence section enabled at all times', () => {
    render(<CalculatorWorkspace />);
    expect(screen.queryByLabelText('Enabled')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add attack (1/5)' }));
    const [first, last] = screen.getAllByLabelText('Enabled');
    fireEvent.click(first!);
    expect(first).not.toBeChecked();
    fireEvent.click(last!);
    expect(last).not.toBeChecked();
    expect(first).toBeChecked();
  });
});

describe('reusable autocomplete lookup', () => {
  it('filters options and accepts the highlighted option with Enter', () => {
    const onChange = vi.fn();
    render(<AutocompleteLookup id="lookup" value="" options={options} onChange={onChange} />);
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'be' } });
    expect(screen.getByRole('option', { name: 'Beta' })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('beta');
    expect(input).toHaveValue('Beta');
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('moves the highlight with arrows and accepts it with Tab', () => {
    const onChange = vi.fn();
    render(<AutocompleteLookup id="lookup" value="" options={options} onChange={onChange} />);
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Tab' });
    expect(onChange).toHaveBeenLastCalledWith('beta');
  });

  it('closes on Escape and rejects invalid typed values', () => {
    const onChange = vi.fn();
    render(<AutocompleteLookup id="lookup" value="" options={options} onChange={onChange} />);
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Not a team' } });
    expect(onChange).toHaveBeenLastCalledWith('');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });
});

// Preserve preset fixtures while the browser QA exercises the real styled dialogs.
vi.mock('../src/app/CalculatorDialog', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/app/CalculatorDialog')>();
  return { ...actual, requestCalculatorDialog: (title: string, value?: string) => Promise.resolve(value === undefined ? (window.confirm(title) ? 'confirmed' : null) : window.prompt(title, value)) };
});
