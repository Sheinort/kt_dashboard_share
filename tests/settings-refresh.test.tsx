// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_UI_SETTINGS } from '../src/domain/settings-defaults';
import type { UiSettings } from '../src/domain/settings-types';
import type { SettingsRepository, UserThemeFile } from '../src/repositories/settings-repository';
import { useAppSettings } from '../src/app/settings/SettingsContext';
import { SettingsProvider } from '../src/app/settings/SettingsProvider';

const themeMocks = vi.hoisted(() => ({
  palette: {
    '--c0': 'transparent', '--c13': '#05090b', '--ui-text': '#eef0f2',
    '--native-dashboard': '#151719', '--native-calculator': '#080d11',
  },
  apply: vi.fn(), background: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }));
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: () => ({ setBackgroundColor: themeMocks.background }) }));
vi.mock('../src/app/settings/SettingsHost', () => ({ default: () => null }));
vi.mock('../src/app/settings/theme-catalog', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/app/settings/theme-catalog')>(),
  readCurrentPalette: () => ({ ...themeMocks.palette }),
  applyThemePalette: themeMocks.apply,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function repository(initial: UiSettings = DEFAULT_UI_SETTINGS) {
  let current = structuredClone(initial);
  const subscribers = new Set<() => void>();
  const repo = {
    get current() { return current; },
    set current(settings: UiSettings) { current = structuredClone(settings); },
    userThemes: [] as UserThemeFile[],
    notify() { for (const subscriber of subscribers) subscriber(); },
    load: vi.fn(async () => structuredClone(current)),
    save: vi.fn(async (settings: UiSettings) => { repo.current = settings; repo.notify(); }),
    listUserThemes: vi.fn(async (): Promise<UserThemeFile[]> => structuredClone(repo.userThemes)),
    subscribe(listener: () => void) { subscribers.add(listener); return () => { subscribers.delete(listener); }; },
  } satisfies SettingsRepository & { current: UiSettings; userThemes: UserThemeFile[]; notify(): void };
  return repo;
}

function customTheme(color = '#123456'): UserThemeFile {
  return { id: 'ocean', contents: JSON.stringify({ name: 'Ocean', colors: { ...themeMocks.palette, '--native-calculator': color } }) };
}

// Exercise the provider contract without coupling these regressions to the settings dialog.
function Probe() {
  const { settings, themes, status, error, saveError, updateSettings, retryLoad, retrySave } = useAppSettings();
  return <>
    <output data-testid="status">{status}</output>
    <output data-testid="settings">{JSON.stringify(settings)}</output>
    {error && <p role="alert">{error}</p>}
    {saveError && <p role="alert">{saveError}</p>}
    <button disabled={status !== 'ready'} onClick={() => updateSettings((current) => ({ ...current, layoutMode: current.layoutMode === 'desktop' ? 'mobile' : 'desktop' }))}>Layout</button>
    <button disabled={status !== 'ready'} onClick={() => updateSettings((current) => ({ ...current, bindings: { ...current.bindings, common: { ...current.bindings.common, stepUpModifier: 'shift' } } }))}>Modifier</button>
    <button disabled={status !== 'ready'} onClick={() => updateSettings((current) => ({ ...current, bindings: { ...current.bindings, calculator: { newTab: 'Ctrl+Shift+T' } } }))}>Shortcut</button>
    <button onClick={retryLoad}>Retry load</button><button onClick={retrySave}>Retry save</button>
    {status === 'ready' && <div role="group" aria-label="Themes">{themes.map((theme) => <button key={theme.id} aria-pressed={settings.themeId === theme.id} onClick={() => updateSettings((current) => ({ ...current, themeId: theme.id }))}>{theme.name}</button>)}</div>}
  </>;
}

function mount(repo: SettingsRepository, strict = false) {
  const provider = <SettingsProvider repository={repo} surface="calculator"><Probe /></SettingsProvider>;
  return render(strict ? <StrictMode>{provider}</StrictMode> : provider);
}

function settings(): UiSettings {
  return JSON.parse(screen.getByTestId('settings').textContent!) as UiSettings;
}

async function ready() {
  await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'));
  await waitFor(() => expect(themeMocks.background).toHaveBeenCalled());
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

describe('SettingsProvider refresh ownership', () => {
  it('keeps authoritative initial loading until custom themes are discovered, including StrictMode startup', async () => {
    const repo = repository({ ...DEFAULT_UI_SETTINGS, themeId: 'custom:ocean' });
    const themes = deferred<UserThemeFile[]>();
    repo.listUserThemes.mockReturnValue(themes.promise);
    mount(repo, true);
    await waitFor(() => expect(repo.load).toHaveBeenCalled());
    expect(screen.getByTestId('status')).toHaveTextContent('loading');
    expect(screen.getByRole('button', { name: 'Layout' })).toBeDisabled();
    expect(repo.save).not.toHaveBeenCalled();
    await act(async () => themes.resolve([customTheme()]));
    await ready();
    expect(screen.getByRole('button', { name: 'Ocean' })).toHaveAttribute('aria-pressed', 'true');
    expect(settings().themeId).toBe('custom:ocean');
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('does not tear down ready controls or repaint the theme after an own-save notification', async () => {
    const repo = repository();
    mount(repo);
    await ready();
    const reload = deferred<UiSettings>();
    repo.load.mockReturnValueOnce(reload.promise);
    const dark = screen.getByRole('button', { name: 'Dark' });
    dark.focus();
    fireEvent.click(screen.getByRole('button', { name: 'Layout' }));
    await waitFor(() => expect(repo.load).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
    expect(screen.getByRole('button', { name: 'Dark' })).toBe(dark);
    expect(dark).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Layout' })).toBeEnabled();
    expect(themeMocks.apply).toHaveBeenCalledTimes(1);
    expect(themeMocks.background).toHaveBeenCalledTimes(1);
    await act(async () => reload.resolve(repo.current));
    expect(settings().layoutMode).toBe('mobile');
    expect(themeMocks.apply).toHaveBeenCalledTimes(1);
    expect(themeMocks.background).toHaveBeenCalledTimes(1);
  });

  it('does not repaint for shortcuts, a repeated theme selection, focus, or visibility refresh', async () => {
    const repo = repository();
    mount(repo);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Shortcut' }));
    fireEvent.click(screen.getByRole('button', { name: 'Modifier' }));
    await waitFor(() => expect(repo.current).toMatchObject({
      bindings: { calculator: { newTab: 'Ctrl+Shift+T' }, common: { stepUpModifier: 'shift' } },
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    const reload = deferred<UiSettings>();
    repo.load.mockReturnValueOnce(reload.promise);
    fireEvent.focus(window);
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(repo.load).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
    await act(async () => reload.resolve(repo.current));
    expect(document.documentElement.dataset.calculatorNewTab).toBe('Ctrl+Shift+T');
    expect(document.documentElement.dataset.stepUpModifier).toBe('shift');
    expect(themeMocks.apply).toHaveBeenCalledTimes(1);
    expect(themeMocks.background).toHaveBeenCalledTimes(1);
  });

  it('synchronizes external selections and changed custom palettes, but not unchanged palettes', async () => {
    const repo = repository();
    repo.userThemes = [customTheme()];
    mount(repo);
    await ready();
    repo.current = { ...repo.current, themeId: 'custom:ocean', layoutMode: 'mobile' };
    act(() => repo.notify());
    await waitFor(() => expect(settings().themeId).toBe('custom:ocean'));
    await waitFor(() => expect(themeMocks.background).toHaveBeenCalledTimes(2));
    expect(settings().layoutMode).toBe('mobile');
    expect(repo.save).not.toHaveBeenCalled();
    repo.userThemes = [customTheme('#abcdef')];
    act(() => repo.notify());
    await waitFor(() => expect(themeMocks.background).toHaveBeenCalledTimes(3));
    expect(themeMocks.background).toHaveBeenLastCalledWith('#abcdef');
    act(() => repo.notify());
    await waitFor(() => expect(repo.load).toHaveBeenCalledTimes(4));
    await act(async () => undefined);
    expect(themeMocks.apply).toHaveBeenCalledTimes(3);
    expect(themeMocks.background).toHaveBeenCalledTimes(3);
  });

  it('rejects a read started before a local edit even if the save has already succeeded', async () => {
    const repo = repository();
    mount(repo);
    await ready();
    const oldSettings = repo.current;
    const stale = deferred<UiSettings>();
    repo.load.mockReturnValueOnce(stale.promise);
    fireEvent.focus(window);
    await waitFor(() => expect(repo.load).toHaveBeenCalledTimes(2));
    // A refresh must leave edits possible while its old disk snapshot is in flight.
    fireEvent.click(screen.getByRole('button', { name: 'Layout' }));
    await waitFor(() => expect(repo.current.layoutMode).toBe('mobile'));
    await act(async () => stale.resolve(oldSettings));
    expect(settings().layoutMode).toBe('mobile');
    await waitFor(() => expect(repo.load).toHaveBeenCalledTimes(3));
    expect(settings().layoutMode).toBe('mobile');
  });

  it('rejects a read that starts during an unsaved edit even when that save finishes before the read', async () => {
    const repo = repository();
    const saveGate = deferred<void>();
    repo.save.mockImplementationOnce(async (value) => {
      await saveGate.promise;
      repo.current = value;
      repo.notify();
    });
    mount(repo);
    await ready();
    const oldSettings = repo.current;
    const stale = deferred<UiSettings>();
    const fresh = deferred<UiSettings>();
    repo.load.mockReturnValueOnce(stale.promise).mockReturnValueOnce(fresh.promise);

    fireEvent.click(screen.getByRole('button', { name: 'Layout' }));
    await waitFor(() => expect(repo.save).toHaveBeenCalledTimes(1));
    fireEvent.focus(window);
    await waitFor(() => expect(repo.load).toHaveBeenCalledTimes(2));
    await act(async () => saveGate.resolve());
    await waitFor(() => expect(repo.current.layoutMode).toBe('mobile'));
    // The successful local write emits a refresh while the pre-write snapshot remains pending.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
    await act(async () => stale.resolve(oldSettings));

    await waitFor(() => expect(repo.load).toHaveBeenCalledTimes(3));
    expect(settings().layoutMode).toBe('mobile');
    await act(async () => fresh.resolve(repo.current));
    expect(settings().layoutMode).toBe('mobile');
  });

  it('does not reuse a native-style shared pending read after a newer save', async () => {
    const repo = repository();
    mount(repo);
    await ready();
    const stale = deferred<UiSettings>();
    const oldSettings = repo.current;
    let pending = true;
    repo.load.mockImplementation(async () => pending ? stale.promise : structuredClone(repo.current));
    fireEvent.focus(window);
    await waitFor(() => expect(repo.load).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('button', { name: 'Layout' }));
    await waitFor(() => expect(repo.current.layoutMode).toBe('mobile'));
    // Give the own-save notification enough time to request another reload.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
    await act(async () => { pending = false; stale.resolve(oldSettings); });
    await waitFor(() => expect(repo.load).toHaveBeenCalledTimes(3));
    expect(settings().layoutMode).toBe('mobile');
  });

  it('serializes saves and never reloads an older saved revision over the latest pending edit', async () => {
    const repo = repository();
    const first = deferred<void>();
    const second = deferred<void>();
    repo.save.mockImplementationOnce(async (value) => { await first.promise; repo.current = value; repo.notify(); })
      .mockImplementationOnce(async (value) => { await second.promise; repo.current = value; repo.notify(); });
    mount(repo);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Layout' }));
    fireEvent.click(screen.getByRole('button', { name: 'Shortcut' }));
    await waitFor(() => expect(repo.save).toHaveBeenCalledTimes(1));
    await act(async () => first.resolve());
    await waitFor(() => expect(repo.save).toHaveBeenCalledTimes(2));
    fireEvent.focus(window);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
    expect(settings().bindings.calculator.newTab).toBe('Ctrl+Shift+T');
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
    await act(async () => second.resolve());
    await waitFor(() => expect(repo.load.mock.calls.length).toBeGreaterThan(1));
    expect(settings()).toEqual(repo.current);
    expect(repo.current).toMatchObject({ layoutMode: 'mobile', bindings: { calculator: { newTab: 'Ctrl+Shift+T' } } });
  });

  it('preserves the latest failed save across external/focus refresh and supports explicit retry', async () => {
    const repo = repository();
    repo.save.mockRejectedValueOnce(new Error('Settings file is locked.'));
    mount(repo);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Layout' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Settings file is locked.');
    repo.current = { ...repo.current, rulePresentation: 'buttons' };
    act(() => repo.notify());
    fireEvent.focus(window);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 70)); });
    expect(settings().layoutMode).toBe('mobile');
    expect(screen.getByRole('alert')).toHaveTextContent('Settings file is locked.');
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
    fireEvent.click(screen.getByRole('button', { name: 'Retry save' }));
    await waitFor(() => expect(repo.current.layoutMode).toBe('mobile'));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('surfaces initial and refresh read failures, retains values, and recovers on retry', async () => {
    const repo = repository({ ...DEFAULT_UI_SETTINGS, themeId: 'custom:ocean' });
    repo.listUserThemes.mockRejectedValueOnce(new Error('Cannot read theme directory.'));
    repo.userThemes = [customTheme()];
    mount(repo);
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot read theme directory.');
    expect(screen.getByTestId('status')).toHaveTextContent('error');
    expect(screen.getByRole('button', { name: 'Layout' })).toBeDisabled();
    expect(repo.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry load' }));
    await ready();
    expect(settings().themeId).toBe('custom:ocean');
    repo.load.mockRejectedValueOnce(new Error('Cannot read settings file.'));
    fireEvent.focus(window);
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot read settings file.');
    expect(screen.getByTestId('status')).toHaveTextContent('ready');
    expect(screen.getByRole('button', { name: 'Layout' })).toBeEnabled();
    expect(settings().themeId).toBe('custom:ocean');
    expect(repo.save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry load' }));
    await ready();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(themeMocks.background).toHaveBeenCalledTimes(1);
  });

  it('retries a failed native theme application instead of treating the palette as applied', async () => {
    const repo = repository();
    themeMocks.background.mockRejectedValueOnce(new Error('Native background is unavailable.'));
    mount(repo);
    await ready();
    expect(await screen.findByRole('alert')).toHaveTextContent('Theme could not be fully applied: Native background is unavailable.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry save' }));
    await waitFor(() => expect(themeMocks.background).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(themeMocks.apply).toHaveBeenCalledTimes(2);
  });

  it('keeps a failed theme application visible after a later slow settings save and retries it', async () => {
    const repo = repository();
    const saveGate = deferred<void>();
    repo.save.mockImplementationOnce(async (value) => {
      await saveGate.promise;
      repo.current = value;
    });
    mount(repo);
    await ready();
    themeMocks.background.mockRejectedValueOnce(new Error('Native background is unavailable.'));
    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Theme could not be fully applied: Native background is unavailable.');

    await act(async () => saveGate.resolve());
    await waitFor(() => expect(repo.current.themeId).toBe('light'));
    expect(screen.getByRole('alert')).toHaveTextContent('Theme could not be fully applied: Native background is unavailable.');

    fireEvent.click(screen.getByRole('button', { name: 'Retry save' }));
    await waitFor(() => expect(themeMocks.background).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('persists a genuinely missing theme fallback through the same serialized save queue', async () => {
    const repo = repository({ ...DEFAULT_UI_SETTINGS, themeId: 'custom:removed' });
    const fallback = deferred<void>();
    repo.save.mockImplementationOnce(async (value) => { await fallback.promise; repo.current = value; repo.notify(); });
    mount(repo);
    await ready();
    await waitFor(() => expect(repo.save).toHaveBeenCalledTimes(1));
    expect(settings().themeId).toBe('dark');
    fireEvent.click(screen.getByRole('button', { name: 'Layout' }));
    await act(async () => undefined);
    expect(repo.save).toHaveBeenCalledTimes(1);
    await act(async () => fallback.resolve());
    await waitFor(() => expect(repo.save).toHaveBeenCalledTimes(2));
    expect(repo.current).toMatchObject({ themeId: 'dark', layoutMode: 'mobile' });
  });
});
