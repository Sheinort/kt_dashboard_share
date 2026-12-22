// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_UI_SETTINGS } from '../src/domain/settings-defaults';
import type { UiSettings } from '../src/domain/settings-types';
import type { CalculatorTab } from '../src/domain/calculator/types';
import type { CalculatorWorkerSuccess } from '../src/workers/calculator-contract';
import type { SettingsRepository } from '../src/repositories/settings-repository';

const workerState = vi.hoisted(() => ({
  requests: [] as Array<{ tab: CalculatorTab; resolve: (response: CalculatorWorkerSuccess) => void }>,
}));

vi.mock('../src/workers/calculator-client', () => ({
  CalculatorWorkerClient: class ControlledCalculatorWorkerClient {
    calculate(tab: CalculatorTab): Promise<CalculatorWorkerSuccess> {
      return new Promise((resolve) => workerState.requests.push({ tab, resolve }));
    }

    dispose(): void {}
  },
}));

const settingsThemeMocks = vi.hoisted(() => ({
  palette: { '--c13': '#05090b', '--native-dashboard': '#151719', '--native-calculator': '#080d11' },
  apply: vi.fn(),
}));

vi.mock('../src/app/settings/theme-catalog', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/app/settings/theme-catalog')>(),
  readCurrentPalette: () => settingsThemeMocks.palette,
  makeBuiltInThemes: (palette: Record<string, string>) => [{ id: 'dark', name: 'Dark', palette, builtIn: true, preview: [] }],
  parseUserThemes: () => [],
  applyThemePalette: settingsThemeMocks.apply,
  inferColorScheme: () => 'dark',
}));

import { CalculatorWorkspace } from '../src/app/CalculatorWorkspace';
import { SettingsProvider } from '../src/app/settings/SettingsProvider';
import { toReferenceRequest } from '../src/domain/calculator/reference-adapter';

let separateSettingsRoot: { root: Root; container: HTMLElement } | null = null;

function settingsRepository(initial: UiSettings = DEFAULT_UI_SETTINGS): SettingsRepository {
  let current = structuredClone(initial);
  const listeners = new Set<() => void>();
  return {
    async load() { return structuredClone(current); },
    async save(settings) {
      current = structuredClone(settings);
      for (const listener of listeners) listener();
    },
    async listUserThemes() { return []; },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

afterEach(() => {
  cleanup();
  if (separateSettingsRoot) {
    act(() => separateSettingsRoot!.root.unmount());
    separateSettingsRoot.container.remove();
    separateSettingsRoot = null;
  }
  vi.unstubAllGlobals();
  workerState.requests.length = 0;
  vi.restoreAllMocks();
});

function responseFor(tab: CalculatorTab, killProbability: number): CalculatorWorkerSuccess {
  return {
    ok: true,
    requestId: `test-${killProbability}`,
    cacheVersion: 'test',
    mode: tab.mode,
    distribution: { totalWeight: '1', outcomes: [] },
    display: tab.mode === 'shoot' ? {
      mode: 'shoot',
      killProbability,
      expectedDamage: 1,
      health: [[tab.shoot.targetHealth, 1]],
      sections: [{ attackerNormals: 1, attackerCrits: 0, normalSaves: 0, criticalSaves: 0, anyDamageProbability: 1, criticalThroughSavesProbability: 0, incrementalDamage: 0, additionalKillProbability: 0, standaloneExpectedDamage: 1, standaloneKillProbability: killProbability, targetDeadAfter: killProbability }],
    } : {
      mode: 'fight',
      fighterDeathProbability: killProbability,
      retaliatorDeathProbability: 0,
      fighterAverageHealth: 1,
      retaliatorAverageHealth: 1,
      fighterHealth: [[tab.fight.fighterHealth, 1]],
      retaliatorHealth: [[tab.fight.retaliatorHealth, 1]],
      sections: [{ fighterNormals: 1, fighterCrits: 0, retaliatorNormals: 0, retaliatorCrits: 0, fighterHealthAfter: 1, retaliatorHealthAfter: 1, fighterDeadAfter: killProbability, retaliatorDeadAfter: 0 }],
    },
  };
}

describe('probabilities in automatic tab titles', () => {
  it.each(['shoot', 'fight'] as const)('shows the current %s chance and removes stale percentages while calculating', async mode => {
    vi.stubGlobal('Worker', class {});
    render(<CalculatorWorkspace />);
    if (mode === 'fight') fireEvent.click(screen.getByRole('button', { name: /^Shoot$/ }));
    await waitFor(() => expect(workerState.requests.at(-1)?.tab.mode).toBe(mode));
    const request = workerState.requests.at(-1)!;
    const response = responseFor(request.tab, 0.25);
    if (response.display?.mode === 'fight') response.display.retaliatorDeathProbability = 0.75;
    request.resolve(response);
    await waitFor(() => expect(screen.getByRole('tab')).toHaveAccessibleName(new RegExp(`^${mode === 'shoot' ? 'Shoot - 25%' : 'Fight - 75%'}`)));
    const health = screen.getByRole('combobox', { name: mode === 'shoot' ? 'Health' : 'Fighter Health' });
    fireEvent.change(health, { target: { value: '7' } });
    fireEvent.keyDown(health, { key: 'Enter' });
    await waitFor(() => expect(workerState.requests.at(-1)).not.toBe(request));
    expect(screen.getByRole('tab')).not.toHaveAccessibleName(/%/);
    fireEvent.contextMenu(screen.getByRole('tab'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Tab name' }), { target: { value: 'Manual' } });
    fireEvent.submit(screen.getByRole('textbox', { name: 'Tab name' }).closest('form')!);
    const latest = workerState.requests.at(-1)!;
    latest.resolve(responseFor(latest.tab, 0.5));
    await waitFor(() => expect(screen.getByRole('tab')).toHaveAccessibleName(new RegExp(`^Manual - ${mode === 'shoot' ? '50%' : '0%'}`)));
    expect(screen.getByRole('tab').querySelectorAll('.calculator-tab-label-line')).toHaveLength(3);
  });
});

describe('calculator workspace recalculation stability', () => {
  it('does not start calculations for uncommitted numeric query typing', async () => {
    vi.stubGlobal('Worker', class {});
    render(<CalculatorWorkspace />);
    await waitFor(() => expect(workerState.requests).toHaveLength(1));
    const health = screen.getByRole('combobox', { name: 'Health' });
    fireEvent.change(health, { target: { value: '1' } });
    fireEvent.change(health, { target: { value: '12' } });
    fireEvent.change(health, { target: { value: '7' } });
    await Promise.resolve();
    expect(workerState.requests).toHaveLength(1);
    fireEvent.keyDown(health, { key: 'Enter' });
    await waitFor(() => expect(workerState.requests).toHaveLength(2));
    expect(workerState.requests[1]!.tab.shoot.targetHealth).toBe(7);
  });
  it('keeps an oversized full result visible while the next calculation is pending', async () => {
    vi.stubGlobal('Worker', class {});
    render(<CalculatorWorkspace />);
    await waitFor(() => expect(workerState.requests).toHaveLength(1));
    const initial = workerState.requests[0]!;
    initial.resolve({ ...responseFor(initial.tab, 0.5), referenceResult: { full: 'x'.repeat(2_000_001) } });
    await waitFor(() => expect(screen.getByLabelText('Kill probability: 50.00%')).toBeInTheDocument());
    const health = screen.getByRole('combobox', { name: 'Health' });
    fireEvent.change(health, { target: { value: '7' } });
    fireEvent.keyDown(health, { key: 'Enter' });
    await waitFor(() => expect(workerState.requests).toHaveLength(2));
    expect(screen.getByLabelText('Kill probability: 50.00%')).toBeInTheDocument();
    expect(screen.getByLabelText('Calculating')).toBeInTheDocument();
  });
  it('does not prompt to save Shoot profiles from the calculator form', () => {
    const prompt = vi.spyOn(window, 'prompt');
    render(<CalculatorWorkspace />);
    expect(screen.queryByRole('button', { name: 'Save shooter weapon' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save target' })).not.toBeInTheDocument();
    expect(prompt).not.toHaveBeenCalled();
  });
  it.each(['Obscured', 'Inv'])('keeps %s independent across shooting sections and shared defence edits', async label => {
    vi.stubGlobal('Worker', class {});
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Add attack (1/5)' }));
    fireEvent.click(screen.getAllByRole('button', { name: label })[1]!);
    const enabled = (tab: CalculatorTab) => tab.shoot.attacks.map(attack => label === 'Obscured' ? attack.target.obscured : attack.target.rules.some(rule => rule.id === 'ignorePiercing'));
    await waitFor(() => expect(enabled(workerState.requests.at(-1)!.tab)).toEqual([false, true]));
    fireEvent.click(screen.getAllByRole('button', { name: 'Add a rule' })[1]!);
    fireEvent.click(screen.getByRole('option', { name: 'Ignore First Any Damage' }));
    await waitFor(() => expect(workerState.requests.at(-1)?.tab.shoot.attacks[0]?.target.rules.some(rule => rule.id === 'ignoreAnyDamage')).toBe(true));
    expect(workerState.requests.at(-1)?.tab.shoot.attacks[1]?.target.rules.some(rule => rule.id === 'ignoreAnyDamage')).toBe(false);
    expect(enabled(workerState.requests.at(-1)!.tab)).toEqual([false, true]);
    expect(() => toReferenceRequest(workerState.requests.at(-1)!.tab)).not.toThrow();
  });

  it.each(['Ignore First Any Damage', 'Ignore First Normal Damage', 'Halve First Received Damage'])('keeps %s local to a fight row and side', async rule => {
    vi.stubGlobal('Worker', class {});
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Shoot' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add fight (1/3)' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Add a rule' })[0]!);
    fireEvent.click(screen.getByRole('option', { name: rule }));
    await waitFor(() => expect(workerState.requests.at(-1)?.tab.fight.fights[0]?.fighter.rules.some(r => r.id !== 'reduceDamage')).toBe(true));
    expect(() => toReferenceRequest(workerState.requests.at(-1)!.tab)).not.toThrow();
    const latest = workerState.requests.at(-1)!.tab;
    expect(latest.fight.fights[0]!.fighter.rules).not.toEqual(latest.fight.fights[1]!.fighter.rules);
    expect(latest.fight.fights[0]!.retaliator.rules).not.toEqual(latest.fight.fights[0]!.fighter.rules);
  });

  it('keeps shooting target protection grants local to their attack rows', async () => {
    vi.stubGlobal('Worker', class {});
    render(<CalculatorWorkspace />);
    fireEvent.click(screen.getByRole('button', { name: 'Add attack (1/5)' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Add a rule' })[1]!);
    fireEvent.click(screen.getByRole('option', { name: 'Ignore First Any Damage' }));
    await waitFor(() => expect(workerState.requests.at(-1)?.tab.shoot.attacks[0]?.target.rules.some(r => r.id === 'ignoreAnyDamage')).toBe(true));
    expect(workerState.requests.at(-1)?.tab.shoot.attacks[1]?.target.rules.some(r => r.id === 'ignoreAnyDamage')).toBe(false);
    expect(() => toReferenceRequest(workerState.requests.at(-1)!.tab)).not.toThrow();
  });

  it('keeps completed results mounted while newer input requests resolve out of order', async () => {
    vi.stubGlobal('Worker', class {});
    render(<CalculatorWorkspace />);

    expect(screen.queryByText('Exact results are being calculated…')).not.toBeInTheDocument();
    await waitFor(() => expect(workerState.requests).toHaveLength(1));
    expect(screen.getByLabelText('Calculating')).toHaveAttribute('data-calculation-state','busy');
    const initial = workerState.requests[0]!;
    initial.resolve(responseFor(initial.tab, 0.5));
    await waitFor(() => expect(screen.getByLabelText('Kill probability: 50.00%')).toBeInTheDocument());
    expect(screen.getByLabelText('Calculation complete')).toHaveAttribute('data-calculation-state','complete');

    const health = screen.getByRole('combobox', { name: 'Health' });
    fireEvent.change(health, { target: { value: '7' } });
    fireEvent.keyDown(health, { key: 'Enter' });
    await waitFor(() => expect(workerState.requests).toHaveLength(2));
    expect(screen.getByLabelText('Calculating')).toHaveAttribute('data-calculation-state','busy');
    expect(screen.queryByText('Updating exact results…')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Kill probability: 50.00%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Obscured' }));
    await waitFor(() => expect(workerState.requests).toHaveLength(3));

    workerState.requests[1]!.resolve(responseFor(workerState.requests[1]!.tab, 0.2));
    await Promise.resolve();
    expect(screen.queryByText('Updating exact results…')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Kill probability: 50.00%')).toBeInTheDocument();

    workerState.requests[2]!.resolve(responseFor(workerState.requests[2]!.tab, 0.75));
    expect(screen.getByLabelText('Calculating')).toHaveAttribute('data-calculation-state','busy');
    await waitFor(() => expect(screen.getByLabelText('Kill probability: 75.00%')).toBeInTheDocument());
    expect(screen.getByLabelText('Calculation complete')).toHaveAttribute('data-calculation-state','complete');
    expect(screen.queryByText('Updating exact results…')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Kill probability: 50.00%')).not.toBeInTheDocument();
  });

  it('bridges the rule presentation preference between the actual separate application roots', async () => {
    vi.stubGlobal('Worker', class {});
    render(<CalculatorWorkspace />);

    const settingsContainer = document.createElement('div');
    document.body.append(settingsContainer);
    separateSettingsRoot = { container: settingsContainer, root: createRoot(settingsContainer) };
    const repository = settingsRepository();
    await act(async () => {
      separateSettingsRoot!.root.render(<SettingsProvider repository={repository} surface="calculator">{null}</SettingsProvider>);
    });

    await waitFor(() => expect(workerState.requests).toHaveLength(1));
    const shooter = screen.getByRole('group', { name: 'Shooter' });
    fireEvent.click(within(shooter).getByRole('button', { name: 'Add a rule' }));
    fireEvent.click(screen.getByRole('option', { name: 'Punishing' }));
    await waitFor(() => expect(workerState.requests).toHaveLength(2));
    expect(workerState.requests[1]!.tab.shoot.attacks[0]!.attacker.rules.some((rule) => rule.id === 'punishing')).toBe(true);
    const requestsWithRuleSelected = workerState.requests.length;

    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    const dialog = await screen.findByRole('dialog', { name: 'Settings' });
    const presentationSwitch = await within(dialog).findByRole('switch', { name: /Special rules as a list/ });
    await waitFor(() => expect(presentationSwitch).toBeEnabled());
    fireEvent.click(presentationSwitch);

    await waitFor(() => expect(shooter.querySelector('.calculator-rules')).toHaveAttribute('data-rule-presentation', 'buttons'));
    expect(within(shooter).getByRole('button', { name: 'Punishing' })).toHaveAttribute('aria-pressed', 'true');
    expect(workerState.requests).toHaveLength(requestsWithRuleSelected);
  });
});

// Preserve preset fixtures while the browser QA exercises the real styled dialogs.
vi.mock('../src/app/CalculatorDialog', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/app/CalculatorDialog')>();
  return { ...actual, requestCalculatorDialog: (title: string, value?: string) => Promise.resolve(value === undefined ? (window.confirm(title) ? 'confirmed' : null) : window.prompt(title, value)) };
});
