// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { SettingsProvider } from '../src/app/settings/SettingsProvider';
import { DEFAULT_UI_SETTINGS } from '../src/domain/settings-defaults';
import { toggleCalculatorWindow } from '../src/app/calculator-window';

vi.mock('../src/app/calculator-window', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/app/calculator-window')>(),
  toggleCalculatorWindow: vi.fn(async () => {}),
}));

vi.mock('../src/app/settings/theme-catalog', () => ({
  readCurrentPalette: () => ({}),
  makeBuiltInThemes: () => [{ id: 'dark', name: 'Dark', palette: {}, builtIn: true, preview: [] }],
  applyThemePalette: vi.fn(),
  inferColorScheme: () => 'dark',
}));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('Ctrl+N opens the real Add match dialog while the history search has focus', async () => {
  // Prepare the deferred form explicitly; this test exercises shortcut routing, not cold module timing.
  await import('../src/app/MatchDialog');
  const create = vi.fn();
  render(<SettingsProvider surface="dashboard" repository={{
    load: async () => structuredClone(DEFAULT_UI_SETTINGS), save: vi.fn(),
    listUserThemes: async () => [], subscribe: () => () => {},
  }}><App startupRepository={{ connect: async () => ({ initializedAt: '', sqliteVersion: '' }) }}
    matchRepository={{ list: async () => [], get: vi.fn(), getSource: vi.fn(), create, update: vi.fn(), delete: vi.fn() }}
    lookupRepository={{ list: async () => [], get: vi.fn(), resolve: vi.fn() }} /></SettingsProvider>);
  await screen.findByText('Local storage ready');
  await waitFor(() => expect(document.documentElement.dataset.dashboardAddMatch).toBe('Ctrl+N'));
  const search = screen.getByRole('textbox', { name: 'Search match history' });
  search.focus();
  expect(fireEvent.keyDown(search, { key: 'n', ctrlKey: true })).toBe(false);
  const dialog = await screen.findByRole('dialog', { name: 'Add match' }, { timeout: 5000 });
  expect(dialog).toBeInTheDocument();
  expect(within(dialog).queryByRole('button', { name: 'Close form' })).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add match' })).not.toBeInTheDocument());
  expect(create).not.toHaveBeenCalled();
});

it('routes dashboard Ctrl+R through the calculator toggle rather than an open-only action', async () => {
  render(<SettingsProvider surface="dashboard" repository={{
    load: async () => structuredClone(DEFAULT_UI_SETTINGS), save: vi.fn(),
    listUserThemes: async () => [], subscribe: () => () => {},
  }}><App startupRepository={null} /></SettingsProvider>);
  const search = screen.getByRole('textbox', { name: 'Search match history' });
  expect(fireEvent.keyDown(search, { key: 'r', ctrlKey: true })).toBe(false);
  expect(toggleCalculatorWindow).toHaveBeenCalledOnce();
  fireEvent.keyDown(window, { key: 'r', ctrlKey: true, repeat: true });
  expect(toggleCalculatorWindow).toHaveBeenCalledOnce();
  fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
  expect(toggleCalculatorWindow).toHaveBeenCalledTimes(2);
});
