// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalculatorProfileCombobox, type CalculatorProfileOption } from '../src/app/CalculatorProfileCombobox';
import { CalculatorWorkspace } from '../src/app/CalculatorWorkspace';
import { createDefaultFightProfile, createDefaultShootAttacker, createDefaultShootTarget } from '../src/domain/calculator/defaults';
import type { CalculatorTarget, CalculatorWeapon } from '../src/domain/calculator/types';
import type { CalculatorRepository } from '../src/repositories/calculator-repository';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const timestamp = '2026-01-01T00:00:00.000Z';

function repositoryWithProfiles(): CalculatorRepository {
  const weapons: CalculatorWeapon[] = [
    { id: 'weapon-bolt', mode: 'shoot', name: 'Bolt rifle', nameKey: 'bolt rifle', profile: { ...createDefaultShootAttacker(), weaponName: 'Bolt rifle', attack: 2, hit: 3 }, createdAt: timestamp, updatedAt: timestamp },
    { id: 'weapon-plasma', mode: 'shoot', name: 'Plasma gun', nameKey: 'plasma gun', profile: { ...createDefaultShootAttacker(), weaponName: 'Plasma gun', attack: 3, hit: 4 }, createdAt: timestamp, updatedAt: timestamp },
    ...(['Fight blade', 'Power fist', 'Lightning claws'] as const).map((name, index): CalculatorWeapon => ({ id: `weapon-fight-${index}`, mode: 'fight', name, nameKey: name.toLowerCase(), profile: { ...createDefaultFightProfile(), weaponName: name, attack: index + 2, hit: index + 3 }, operativeHealth: 8 + index, createdAt: timestamp, updatedAt: timestamp })),
  ];
  const target: CalculatorTarget = { id: 'target-guard', name: 'Guard', nameKey: 'guard', targetHealth: 12, profile: { ...createDefaultShootTarget(), targetName: 'Guard' }, createdAt: timestamp, updatedAt: timestamp };
  return {
    workspace: { loadWorkspace: async () => null, saveWorkspace: async () => undefined },
    pins: { list: async () => [], create: async (input) => ({ ...input, id: 'pin', createdAt: timestamp, updatedAt: timestamp }), update: async (input) => input, delete: async () => undefined, reorder: async () => undefined },
    recent: { list: async () => [], append: async (input) => ({ ...input, id: 'recent', createdAt: timestamp }), trim: async () => undefined },
    weapons: { list: async () => weapons, create: async (input) => ({ ...input, id: 'created', createdAt: timestamp, updatedAt: timestamp } as CalculatorWeapon), update: async (input) => input, delete: async () => undefined },
    targets: { list: async () => [target], create: async (input) => ({ ...input, id: 'created', createdAt: timestamp, updatedAt: timestamp }), update: async (input) => input, delete: async () => undefined },
  };
}

describe('calculator profile search and management', () => {
  it('removes inline save controls, never prompts for a profile name, and uses full-width Shoot search rows', () => {
    const prompt = vi.spyOn(window, 'prompt');
    render(<CalculatorWorkspace />);
    expect(screen.queryByRole('button', { name: 'Save shooter weapon' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save target' })).not.toBeInTheDocument();
    const searchRows = Array.from(document.querySelectorAll('.calculator-shoot-columns .calculator-profile-search-row'));
    expect(searchRows).toHaveLength(2);
    expect(searchRows.every(row => row.classList.contains('calculator-profile-search-row--full-width'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Shoot' }));
    expect(screen.queryByRole('button', { name: 'Save fighter weapon' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save retaliator weapon' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Swap Fighter and Retaliator' })).toHaveLength(2);
    expect(prompt).not.toHaveBeenCalled();
  });

  it('keeps search text local until a saved profile is selected', () => {
    const onSelect = vi.fn();
    render(<CalculatorProfileCombobox id="weapon" label="Shooter weapon" selectedName="Bolt rifle" options={[
      { id: 'bolt', name: 'Bolt rifle', value: { attack: 2 } },
      { id: 'plasma', name: 'Plasma gun', value: { attack: 3 } },
    ]} onSelect={onSelect} />);
    const input = screen.getByRole('combobox', { name: 'Shooter weapon' });

    fireEvent.focus(input);
    expect(screen.getAllByRole('option')).toHaveLength(2);
    fireEvent.change(input, { target: { value: 'plasma' } });
    expect(input).toHaveValue('plasma');
    expect(screen.getByRole('option', { name: 'Plasma gun' })).toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledWith({ id: 'plasma', name: 'Plasma gun', value: { attack: 3 } });
    expect(input).toHaveValue('Plasma gun');
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('dismisses the profile menu and keyboard on an outside touch, but not an inside touch', () => {
    render(<><CalculatorProfileCombobox id="weapon" label="Shooter weapon" options={[{ id: 'bolt', name: 'Bolt rifle', value: 1 }]} onSelect={vi.fn()} /><button>Outside</button></>);
    const input = screen.getByRole('combobox', { name: 'Shooter weapon' });
    fireEvent.focus(input);
    fireEvent.touchStart(screen.getByRole('option', { name: 'Bolt rifle' }));
    expect(input).toHaveAttribute('aria-expanded', 'true');
    fireEvent.touchStart(screen.getByRole('button', { name: 'Outside' }));
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).not.toHaveFocus();
  });

  it('selects the first filtered profile on Tab', () => {
    const onSelect = vi.fn();
    const options: CalculatorProfileOption<{ attack: number }>[] = [
      { id: 'bolt', name: 'Bolt rifle', value: { attack: 2 } },
      { id: 'plasma', name: 'Plasma gun', value: { attack: 3 } },
    ];
    render(<CalculatorProfileCombobox id="weapon" label="Shooter weapon" options={options} onSelect={onSelect} />);
    const input = screen.getByRole('combobox', { name: 'Shooter weapon' });
    fireEvent.click(input);
    fireEvent.change(input, { target: { value: 'bolt' } });
    fireEvent.keyDown(input, { key: 'Tab' });
    expect(onSelect).toHaveBeenCalledWith(options[0]);
  });

  it('searches and selects loaded shooter and target profiles without prompting', async () => {
    const prompt = vi.spyOn(window, 'prompt');
    render(<CalculatorWorkspace repository={repositoryWithProfiles()} />);
    const weapon = await screen.findByRole('combobox', { name: 'shoot-attack-1 shooter weapon' });
    fireEvent.focus(weapon);
    fireEvent.change(weapon, { target: { value: 'bolt' } });
    fireEvent.click(screen.getByRole('option', { name: 'Bolt rifle' }));
    expect(weapon).toHaveValue('Bolt rifle');
    expect(screen.getByRole('combobox', { name: 'Attack dice' })).toHaveValue('2');
    expect(screen.getByRole('combobox', { name: 'Weapon skill' })).toHaveValue('3+');

    const target = screen.getByRole('combobox', { name: 'shoot-attack-1 target profile' });
    fireEvent.focus(target);
    fireEvent.click(screen.getByRole('option', { name: 'Guard' }));
    expect(target).toHaveValue('Guard');
    expect(screen.getByRole('combobox', { name: 'Health' })).toHaveValue('12');
    expect(prompt).not.toHaveBeenCalled();
  });

  it('keeps loaded profiles sorted and searchable with no library dialogs or sidebar buttons', async () => {
    const prompt = vi.spyOn(window, 'prompt');
    render(<CalculatorWorkspace repository={repositoryWithProfiles()} />);
    const weaponSearch = await screen.findByRole('combobox', { name: 'shoot-attack-1 shooter weapon' });
    fireEvent.click(weaponSearch);
    const weaponList = screen.getByRole('listbox', { name: 'shoot-attack-1 shooter weapon saved profiles' });
    expect(within(weaponList).getAllByRole('option').map(option => option.getAttribute('aria-label'))).toEqual(['Bolt rifle', 'Plasma gun']);
    fireEvent.change(weaponSearch, { target: { value: 'plasma' } });
    expect(within(weaponList).getAllByRole('option').map(option => option.getAttribute('aria-label'))).toEqual(['Plasma gun']);
    expect(screen.queryByRole('button', { name: 'Weapons' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Targets' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(prompt).not.toHaveBeenCalled();
  });

  it('applies a loaded target preset to every attack and disables Target 2+', async () => {
    render(<CalculatorWorkspace repository={repositoryWithProfiles()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add attack (1/5)' }));
    const target = screen.getByRole('combobox', { name: 'shoot-attack-1 target profile' });
    fireEvent.focus(target);
    fireEvent.click(screen.getByRole('option', { name: 'Guard' }));
    expect(target).toHaveValue('Guard');
    expect(screen.getByRole('combobox', { name: 'shoot-attack-2 target profile' })).toHaveValue('Guard');
    expect(screen.getByRole('combobox', { name: 'shoot-attack-2 target profile' })).toBeDisabled();
  });

  it('keeps actions separate from selection and supports rename and delete', async () => {
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('Renamed rifle');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<CalculatorWorkspace repository={repositoryWithProfiles()} />);
    const search = await screen.findByRole('combobox', { name: 'shoot-attack-1 shooter weapon' });
    fireEvent.click(search);
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Bolt rifle' }));
    expect(search).toHaveValue('');
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Actions for Renamed rifle' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Renamed rifle' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(confirm).toHaveBeenCalledWith('Delete Renamed rifle?');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Actions for Renamed rifle' })).not.toBeInTheDocument());
    expect(screen.getByRole('combobox', { name: 'shoot-attack-1 shooter weapon' })).toHaveValue('');
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it('keeps initial shared wounds when later-fight operatives are selected', async () => {
    render(<CalculatorWorkspace repository={repositoryWithProfiles()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Shoot' }));
    const fighterHealth = screen.getByRole('combobox', { name: 'Fighter Health' });
    fireEvent.change(fighterHealth, { target: { value: '12' } });
    fireEvent.keyDown(fighterHealth, { key: 'Enter' });
    const fighter = screen.getByRole('combobox', { name: 'Fighter weapon' });
    fireEvent.focus(fighter);
    fireEvent.click(screen.getByRole('option', { name: 'Power fist' }));
    fireEvent.change(fighterHealth, { target: { value: '8' } });
    fireEvent.keyDown(fighterHealth, { key: 'Enter' });
    const retaliatorHealth = screen.getByRole('combobox', { name: 'Retaliator Health' });
    fireEvent.change(retaliatorHealth, { target: { value: '13' } });
    fireEvent.keyDown(retaliatorHealth, { key: 'Enter' });
    const retaliator = screen.getByRole('combobox', { name: 'Retaliator weapon' });
    fireEvent.focus(retaliator);
    fireEvent.click(screen.getByRole('option', { name: 'Lightning claws' }));
    fireEvent.change(retaliatorHealth, { target: { value: '8' } });
    fireEvent.keyDown(retaliatorHealth, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Add fight (1/3)' }));
    const laterFighter = screen.getAllByRole('combobox', { name: 'Fighter weapon' })[1]!;
    fireEvent.click(laterFighter);
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Fighter weapon saved profiles' })).getByRole('option', { name: 'Power fist' }));
    const laterRetaliator = screen.getAllByRole('combobox', { name: 'Retaliator weapon' })[1]!;
    fireEvent.click(laterRetaliator);
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Retaliator weapon saved profiles' })).getByRole('option', { name: 'Lightning claws' }));
    expect(screen.getAllByRole('combobox', { name: 'Fighter Health' })[0]).toHaveValue('8');
    expect(screen.getAllByRole('combobox', { name: 'Retaliator Health' })[0]).toHaveValue('8');
    expect(screen.getAllByRole('combobox', { name: 'Fighter Health' })[1]).toBeDisabled();
    expect(screen.getAllByRole('combobox', { name: 'Retaliator Health' })[1]).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Fighter strategy' })).toHaveValue('optimal');
    expect(screen.getByRole('combobox', { name: 'Retaliator strategy' })).toHaveValue('optimal');
    expect(screen.getAllByRole('button', { name: 'Swap Fighter and Retaliator' })).toHaveLength(4);
  });
});

// Preserve preset fixtures while the browser QA exercises the real styled dialogs.
vi.mock('../src/app/CalculatorDialog', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/app/CalculatorDialog')>();
  return { ...actual, requestCalculatorDialog: (title: string, value?: string) => Promise.resolve(value === undefined ? (window.confirm(title) ? 'confirmed' : null) : window.prompt(title, value)) };
});
