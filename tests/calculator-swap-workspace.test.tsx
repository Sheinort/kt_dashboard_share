// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CalculatorTab, CalculatorWorkspace as Workspace } from '../src/domain/calculator/types';
import { createDefaultWorkspace } from '../src/domain/calculator/defaults';
import { originKey } from '../src/domain/calculator/profile-identity';
import type { CalculatorRepository } from '../src/repositories/calculator-repository';
import type { CalculatorWorkerSuccess } from '../src/workers/calculator-contract';

const execution = vi.hoisted(() => ({ requests: [] as CalculatorTab[] }));
vi.mock('../src/workers/calculator-client', () => ({
  CalculatorWorkerClient: class {
    calculate(tab: CalculatorTab): Promise<CalculatorWorkerSuccess> {
      execution.requests.push(structuredClone(tab));
      return new Promise(() => {});
    }
    dispose() {}
  },
}));
import { CalculatorWorkspace } from '../src/app/CalculatorWorkspace';

afterEach(() => { cleanup(); execution.requests.length = 0; vi.unstubAllGlobals(); });

it('swaps live workspace inputs atomically, recalculates, and restores them from either side', async () => {
  vi.stubGlobal('Worker', class {});
  render(<CalculatorWorkspace />);
  expect(screen.queryByRole('button', { name: 'Save shooter weapon' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save target' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Shoot' }));
  await waitFor(() => expect(execution.requests.at(-1)?.mode).toBe('fight'));
  for (const [name, value] of [['Fighter Health', '12'], ['Retaliator Health', '7']] as const) {
    const input = screen.getByRole('combobox', { name });
    fireEvent.change(input, { target: { value } });
    fireEvent.keyDown(input, { key: 'Enter' });
  }
  const fighterAttack = screen.getAllByRole('combobox', { name: 'Attack dice' })[0]!;
  fireEvent.change(fighterAttack, { target: { value: '5' } });
  fireEvent.keyDown(fighterAttack, { key: 'Enter' });
  await waitFor(() => {
    const current = execution.requests.at(-1)!;
    expect(current.fight.fighterHealth).toBe(12);
    expect(current.fight.retaliatorHealth).toBe(7);
    expect(current.fight.fights[0]!.fighter.attack).toBe(5);
  });
  const before = structuredClone(execution.requests.at(-1)!);
  expect(screen.queryByRole('button', { name: 'Save fighter weapon' })).not.toBeInTheDocument();
  const swaps = screen.getAllByRole('button', { name: /Swap Fighter and Retaliator/i });
  expect(swaps).toHaveLength(2);
  fireEvent.click(swaps[0]!);
  await waitFor(() => {
    const swapped = execution.requests.at(-1)!.fight;
    expect(swapped.fighterHealth).toBe(before.fight.retaliatorHealth);
    expect(swapped.retaliatorHealth).toBe(before.fight.fighterHealth);
    expect(swapped.fights[0]!.fighter).toEqual(before.fight.fights[0]!.retaliator);
    expect(swapped.fights[0]!.retaliator).toEqual(before.fight.fights[0]!.fighter);
  });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(swaps[1]!);
  await waitFor(() => expect(execution.requests.at(-1)!.fight).toEqual(before.fight));
});

it('autosaves swapped loaded profiles without creating profiles or adding spurious modified-name markers', async () => {
  vi.stubGlobal('Worker', class {});
  const stored = createDefaultWorkspace();
  const tab = stored.tabs[0]!;
  tab.mode = 'fight';
  tab.fight.fighterHealth = 12;
  tab.fight.retaliatorHealth = 7;
  const section = tab.fight.fights[0]!;
  section.fighter.weaponName = 'Alpha';
  section.fighter.attack = 5;
  section.retaliator.weaponName = 'Beta';
  section.retaliator.attack = 3;
  tab.profileOrigins = Object.fromEntries((['fighter', 'retaliator'] as const).map(side => [
    originKey('fight', section.id, side),
    { weaponId: `saved-${side}`, name: section[side].weaponName, mode: 'fight' as const,
      profile: structuredClone(section[side]), operativeHealth: side === 'fighter' ? 12 : 7 },
  ]));
  const saveWorkspace = vi.fn(async (_input: Workspace) => {});
  const createWeapon = vi.fn();
  const repository = {
    workspace: { loadWorkspace: async () => structuredClone(stored), saveWorkspace },
    recent: { list: async () => [], append: vi.fn(), trim: vi.fn() },
    pins: { list: async () => [], create: vi.fn(), update: vi.fn(), delete: vi.fn(), reorder: vi.fn() },
    weapons: { list: async () => [], create: createWeapon, update: vi.fn(), delete: vi.fn() },
    targets: { list: async () => [], create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  } satisfies CalculatorRepository;
  render(<CalculatorWorkspace repository={repository} />);
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Fighter weapon' })).toHaveValue('Alpha'));
  const swaps = screen.getAllByRole('button', { name: /Swap Fighter and Retaliator/i });
  fireEvent.click(swaps[0]!);
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Fighter weapon' })).toHaveValue('Beta'));
  expect(screen.getByRole('combobox', { name: 'Retaliator weapon' })).toHaveValue('Alpha');
  await waitFor(() => {
    const saved = saveWorkspace.mock.calls.at(-1)?.[0].tabs[0];
    expect(saved?.fight.fighterHealth).toBe(7);
    expect(saved?.fight.retaliatorHealth).toBe(12);
    expect(saved?.profileOrigins?.[originKey('fight', section.id, 'fighter')]?.weaponId).toBe('saved-retaliator');
  });
  expect(createWeapon).not.toHaveBeenCalled();
  fireEvent.click(swaps[1]!);
  await waitFor(() => expect(saveWorkspace.mock.calls.at(-1)?.[0].tabs[0]?.fight).toEqual(tab.fight));
});
