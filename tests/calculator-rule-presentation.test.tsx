// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { ShootCalculatorForm } from '../src/app/CalculatorForms';
import { CalculatorWorkspace } from '../src/app/CalculatorWorkspace';
import { SettingsContext } from '../src/app/settings/SettingsContext';
import { DEFAULT_UI_SETTINGS } from '../src/domain/settings-defaults';
import { createDefaultCalculatorTab } from '../src/domain/calculator/defaults';
import { ruleTileSize } from '../src/app/calculator-rule-grid';
import type { SelectedRule } from '../src/domain/calculator/types';
import type { SettingsContextValue } from '../src/app/settings/SettingsContext';

afterEach(cleanup);

function SettingsHarness({ presentation, children }: { presentation: 'list' | 'buttons'; children: ReactNode }) {
  const settings = { ...DEFAULT_UI_SETTINGS, rulePresentation: presentation };
  const context: SettingsContextValue = {
    settings,
    themes: [],
    surface: 'calculator',
    status: 'ready',
    error: '',
    saveError: '',
    updateSettings: () => undefined,
    retryLoad: () => undefined,
    retrySave: () => undefined,
  };
  return <SettingsContext.Provider value={context}>{children}</SettingsContext.Provider>;
}

function ShootFormHarness({ initialRules = [], initialTargetRules = [], presentation = 'buttons' }: { initialRules?: SelectedRule[]; initialTargetRules?: SelectedRule[]; presentation?: 'list' | 'buttons' }) {
  const [tab, setTab] = useState(() => {
    const initial = createDefaultCalculatorTab('rule-presentation');
    initial.shoot.attacks[0]!.attacker.rules = initialRules;
    initial.shoot.attacks[0]!.target.rules = initialTargetRules;
    return initial;
  });
  return <SettingsHarness presentation={presentation}><ShootCalculatorForm tab={tab} onChange={(update) => setTab((current) => update(current))} /></SettingsHarness>;
}

describe('calculator special-rule presentations', () => {
  it('omits visible category headings in button mode while retaining accessible groups', () => {
    const { container } = render(<ShootFormHarness />);
    expect(container.querySelector('.calculator-rule-button-groups')).not.toBeNull();
    expect(container.querySelector('.calculator-rule-group-label')).toBeNull();
    expect(screen.getByRole('group', { name: 'Core rules' })).toContainElement(screen.getByRole('button', { name: 'Punishing' }));
  });

  it('keeps visible category headings in dropdown mode', () => {
    const { container } = render(<ShootFormHarness presentation="list" />);
    const shooter = screen.getByRole('group', { name: 'Shooter' });
    fireEvent.click(within(shooter).getByRole('button', { name: 'Add a rule' }));
    expect(container.querySelector('.calculator-rule-group-label')).toHaveTextContent('Core');
  });

  it('renders only applicable supported rules as text-only state buttons and exposes saved unsupported/unknown rules for removal', () => {
    render(<ShootFormHarness initialRules={[{ id: 'punishing' }, { id: 'saturate' }, { id: 'plaguesPoison' }, { id: 'fightFirst' }, { id: 'futureRule' }]} />);

    const punishing = screen.getByRole('button', { name: 'Punishing' });
    expect(punishing).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Saturate' })).not.toBeInTheDocument();
    expect(punishing.querySelector('.calculator-toggle-visual')).toBeNull();
    expect(screen.getByRole('group', { name: 'Core rules' })).toContainElement(punishing);
    const shortened = screen.getByRole('button', { name: 'Halve First Received Damage' });
    expect(shortened).toHaveTextContent('Halve First Damage');
    expect(shortened).toHaveAttribute('data-tooltip', expect.stringContaining('Halve First Received Damage'));
    expect(screen.queryByRole('button', { name: 'Plagues Poison' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fight First' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove unavailable rule saturate' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove unavailable rule Plagues Poison' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove unavailable rule Fight First' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove unavailable rule futureRule' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a rule' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove unavailable rule futureRule' }));
    expect(screen.queryByRole('button', { name: 'Remove unavailable rule futureRule' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Punishing' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Punishing' }));
    expect(screen.getByRole('button', { name: 'Punishing' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('uses medium tile metadata for short damage-protection labels without shortening their accessible names or tooltips', () => {
    expect(ruleTileSize('halveFirstReceivedDamage')).toBe('medium');
    expect(ruleTileSize('ignoreFirstNormalDamage')).toBe('medium');
    expect(ruleTileSize('ignoreAnyDamage')).toBe('medium');

    render(<ShootFormHarness />);
    const target = screen.getByRole('group', { name: 'Target' });
    for (const [role, name, label, tooltipText] of [
      [target, 'Halve First Received Damage', 'Halve First Damage', 'Halve First Received Damage'],
      [target, 'Ignore First Normal Damage', 'Ignore First Normal', 'Ignore First Normal Damage'],
      [target, 'Ignore First Any Damage', 'Ignore One Damage', 'Ignore one normal or critical damage instance'],
    ] as const) {
      const button = within(role).getByRole('button', { name });
      expect(button).toHaveTextContent(label);
      expect(button).toHaveAttribute('data-tooltip', expect.stringContaining(tooltipText));
    }
  });

  it.each(['list', 'buttons'] as const)('never offers Lethal for the Shoot Target in %s presentation', (presentation) => {
    render(<ShootFormHarness presentation={presentation} />);
    const target = screen.getByRole('group', { name: 'Target' });
    expect(within(target).queryByRole('combobox', { name: 'Lethal threshold' })).not.toBeInTheDocument();

    if (presentation === 'list') {
      fireEvent.click(within(target).getByRole('button', { name: 'Add a rule' }));
      const menu = within(target).getByRole('listbox', { name: 'Special rules options' });
      expect(within(menu).queryByRole('combobox', { name: 'Lethal threshold' })).not.toBeInTheDocument();
      expect(within(menu).queryByRole('group', { name: 'Core rules' })).not.toBeInTheDocument();
    } else {
      expect(within(target).queryByRole('group', { name: 'Core rules' })).not.toBeInTheDocument();
    }
  });

  it('offers a removal path for a saved Lethal selection on an inapplicable Shoot Target', () => {
    render(<ShootFormHarness initialTargetRules={[{ id: 'lethal3' }]} />);
    const target = screen.getByRole('group', { name: 'Target' });
    expect(within(target).queryByRole('combobox', { name: 'Lethal threshold' })).not.toBeInTheDocument();
    expect(within(target).getByRole('alert')).toHaveTextContent('Not available for shootTarget: Lethal 3+.');
    fireEvent.click(within(target).getByRole('button', { name: 'Remove unavailable rule Lethal 3+' }));
    expect(within(target).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the single Core Lethal control in Buttons presentation for Shoot and Fight', () => {
    render(<SettingsHarness presentation="buttons"><CalculatorWorkspace /></SettingsHarness>);

    const lethal = screen.getByRole('combobox', { name: 'Lethal threshold' });
    expect(lethal).toHaveValue('6+');
    expect(screen.queryByRole('button', { name: 'Add a rule' })).not.toBeInTheDocument();
    fireEvent.focus(lethal);
    fireEvent.click(screen.getByRole('option', { name: '3+' }));
    expect(lethal).toHaveValue('3+');

    fireEvent.click(screen.getByRole('button', { name: /^Shoot$/ }));
    const fightLethal = screen.getAllByRole('combobox', { name: 'Lethal threshold' });
    expect(fightLethal).toHaveLength(2);
    expect(fightLethal[0]).toHaveValue('6+');
    expect(fightLethal[1]).toHaveValue('6+');
    fireEvent.focus(fightLethal[1]!);
    fireEvent.click(screen.getByRole('option', { name: '5+' }));
    expect(fightLethal[1]).toHaveValue('5+');
    expect(screen.queryByRole('listbox', { name: 'Special rules options' })).not.toBeInTheDocument();
  });
});
