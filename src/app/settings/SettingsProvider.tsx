import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { DEFAULT_UI_SETTINGS } from '../../domain/settings-defaults';
import { shortcutConflicts } from '../../domain/settings-shortcut-editor';
import { shortcutMatchesEvent } from '../../domain/settings-shortcuts';
import type { UiSettings } from '../../domain/settings-types';
import type { SettingsRepository } from '../../repositories/settings-repository';
import type { ColorPalette, ThemeChoice } from './theme-catalog';
import { SettingsContext } from './SettingsContext';
import type { SettingsContextValue, SettingsLoadStatus, SettingsSurface } from './SettingsContext';
import { publishRulePresentation } from './rule-presentation-store';
import { publishStepperPreference } from './stepper-preference-store';
import SettingsHost from './SettingsHost';
import { isTextEditingTarget } from './keyboard-shortcut';
import '../settings.css';

function nativeColor(value: string): string | [number, number, number, number] {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return value;
  context.fillStyle = '#000';
  context.fillStyle = value;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
  return [red!, green!, blue!, alpha!];
}

function exposeSettingsToWindow(settings: UiSettings): void {
  const data = document.documentElement.dataset;
  data.stepUpModifier = settings.bindings.common.stepUpModifier;
  data.stepDownModifier = settings.bindings.common.stepDownModifier;
  data.dashboardAddMatch = settings.bindings.dashboard.addMatch;
  data.dashboardOpenCalculator = settings.bindings.dashboard.openCalculator;
  data.calculatorNewTab = settings.bindings.calculator.newTab;
}

async function updateNativeBackground(palette: ColorPalette, surface: SettingsSurface): Promise<void> {
  if (!isTauri()) return;
  const color = palette[surface === 'dashboard' ? '--native-dashboard' : '--native-calculator'];
  if (!color) throw new Error('The selected theme is missing its native window background color.');
  const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
  await getCurrentWebviewWindow().setBackgroundColor(nativeColor(color));
}

function paletteIdentity(palette: ColorPalette, surface: SettingsSurface): string {
  return `${surface}:${JSON.stringify(Object.keys(palette).sort().map((key) => [key, palette[key]]))}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isDashboardShortcutControl(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.matches('.history-search input, .team-filter select');
}

function isNativeTextEditingShortcut(event: KeyboardEvent): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
  return ['a', 'c', 'v', 'x', 'y', 'z', 'insert', 'backspace', 'delete', 'arrowleft', 'arrowright', 'home', 'end'].includes(event.key.toLowerCase());
}

export function SettingsProvider({ repository, surface, children }: { repository: SettingsRepository; surface: SettingsSurface; children: ReactNode }) {
  const basePalette = useRef<ColorPalette | null>(null);
  const builtIns = useRef<ThemeChoice[] | null>(null);
  const [state, setState] = useState<{ settings: UiSettings; themes: ThemeChoice[]; status: SettingsLoadStatus; error: string; saveError: string; themeError: string }>({
    settings: DEFAULT_UI_SETTINGS, themes: [], status: 'loading', error: '', saveError: '', themeError: '',
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const settingsParser = useRef<((value: unknown) => UiSettings) | null>(null);
  const revision = useRef(0);
  const savedRevision = useRef(0);
  const loadInFlight = useRef(false);
  const reloadQueued = useRef(false);
  const appliedPalette = useRef<string | null>(null);
  const themeApplySequence = useRef(0);
  const pendingThemeApply = useRef<{ identity: string; sequence: number } | null>(null);
  const themeApplyChain = useRef<Promise<void>>(Promise.resolve());

  const commit = useCallback((next: typeof state) => {
    stateRef.current = next;
    publishRulePresentation(next.settings.rulePresentation);
    publishStepperPreference(next.settings.stepperButtons);
    setState(next);
  }, []);

  const getBuiltinThemes = useCallback(async () => {
    if (!builtIns.current) {
      const catalog = await import('./theme-catalog');
      basePalette.current = catalog.readCurrentPalette(document);
      builtIns.current = catalog.makeBuiltInThemes(basePalette.current);
    }
    return builtIns.current;
  }, []);

  // Shortcut exposure is cheap and must track every settings revision. Palette application is
  // deliberately independent: shortcut edits and background refreshes must not repaint.
  const applySettings = useCallback((settings: UiSettings, themes: ThemeChoice[]) => {
    exposeSettingsToWindow(settings);
    // Missing IDs are normalized to Dark by an authoritative, clean load. During a local
    // unsaved revision, keep the existing appearance if its custom theme vanishes rather
    // than silently substituting a different palette underneath that user's selection.
    const selected = themes.find((theme) => theme.id === settings.themeId);
    if (!selected) return;

    const identity = paletteIdentity(selected.palette, surface);
    const pending = pendingThemeApply.current;
    if (identity === appliedPalette.current && !pending) return;
    if (pending?.identity === identity) return;

    const sequence = ++themeApplySequence.current;
    pendingThemeApply.current = { identity, sequence };
    const run = themeApplyChain.current.catch(() => undefined).then(async () => {
      if (sequence !== themeApplySequence.current) return;
      const { applyThemePalette, inferColorScheme } = await import('./theme-catalog');
      if (sequence !== themeApplySequence.current) return;
      applyThemePalette(document, selected.palette, inferColorScheme(selected.palette));
      await updateNativeBackground(selected.palette, surface);
      if (sequence === themeApplySequence.current) {
        appliedPalette.current = identity;
        commit({ ...stateRef.current, themeError: '' });
      }
    });
    themeApplyChain.current = run;
    void run.catch((error: unknown) => {
      if (sequence !== themeApplySequence.current) return;
      commit({ ...stateRef.current, themeError: `Theme could not be fully applied: ${errorMessage(error)}` });
    }).finally(() => {
      if (pendingThemeApply.current?.sequence === sequence) pendingThemeApply.current = null;
    });
  }, [commit, surface]);

  const persist = useCallback((settings: UiSettings, settingsRevision: number) => {
    const themes = stateRef.current.themes;
    commit({ ...stateRef.current, settings, saveError: '' });
    applySettings(settings, themes);
    const save = saveChain.current.catch(() => undefined).then(() => repository.save(settings));
    saveChain.current = save;
    void save.then(() => {
      savedRevision.current = Math.max(savedRevision.current, settingsRevision);
      if (settingsRevision === revision.current) {
        commit({ ...stateRef.current, saveError: '' });
      }
    }, (error: unknown) => {
      // An older failed write is superseded by a newer queued revision; only the latest
      // unsaved revision is actionable and should be offered for retry.
      if (settingsRevision === revision.current) {
        commit({ ...stateRef.current, saveError: errorMessage(error) });
      }
    });
  }, [applySettings, commit, repository]);

  const load = useCallback(async () => {
    if (loadInFlight.current) {
      reloadQueued.current = true;
      return;
    }
    loadInFlight.current = true;
    try {
      do {
        reloadQueued.current = false;
        const revisionAtStart = revision.current;
        // Keep the start-of-read dirty state: a local write can finish while repository.load()
        // is pending, making the current revision look clean even though this snapshot predates it.
        const unsavedAtStart = revisionAtStart > savedRevision.current;
        const wasReady = stateRef.current.status === 'ready';
        commit({ ...stateRef.current, status: wasReady ? 'ready' : 'loading', error: '' });
        try {
          const [builtInThemes, loadedSettings, rawThemes, catalog, validation] = await Promise.all([
            getBuiltinThemes(), repository.load(), repository.listUserThemes(), import('./theme-catalog'), import('../../domain/settings-validation'),
          ]);
          settingsParser.current = validation.parseUiSettings;
          const userThemes = catalog.parseUserThemes(rawThemes, Object.keys(builtInThemes[0]!.palette));
          const themes = [...builtInThemes, ...userThemes];
          const parsed = validation.parseUiSettings(loadedSettings);
          if (shortcutConflicts(parsed)) throw new Error('Saved shortcuts conflict. Use Restore Defaults to recover the standard bindings.');

          const current = stateRef.current;
          const hasNewerLocalRevision = unsavedAtStart || revisionAtStart !== revision.current || revision.current > savedRevision.current;
          if (hasNewerLocalRevision) {
            // Themes are independently refreshable, even while an unsaved local settings
            // revision owns the preference values. Never let the paired stale read roll it back.
            commit({ ...current, themes, status: 'ready', error: '' });
            applySettings(current.settings, themes);
            continue;
          }

          const themeExists = themes.some((theme) => theme.id === parsed.themeId);
          const settings = themeExists ? parsed : { ...parsed, themeId: 'dark' };
          const missingTheme = !themeExists;
          commit({ ...current, settings, themes, status: 'ready', error: '', saveError: '' });
          savedRevision.current = revision.current;
          applySettings(settings, themes);
          if (missingTheme) {
            const nextRevision = ++revision.current;
            persist(settings, nextRevision);
          }
        } catch (error: unknown) {
          const current = stateRef.current;
          commit({ ...current, status: current.status === 'ready' || wasReady ? 'ready' : 'error', error: errorMessage(error) });
        }
      } while (reloadQueued.current);
    } finally {
      loadInFlight.current = false;
      // A refresh can be requested by a save notification just as the final queued pass ends.
      if (reloadQueued.current) void load();
    }
  }, [applySettings, commit, getBuiltinThemes, persist, repository]);

  useEffect(() => {
    let active = true;
    let reloadTimer: ReturnType<typeof setTimeout> | undefined;
    const reloadFromDisk = () => {
      if (!active) return;
      if (reloadTimer !== undefined) clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => { if (active) void load(); }, 35);
    };
    const unsubscribe = repository.subscribe(reloadFromDisk);
    const focus = () => { if (document.visibilityState === 'visible') reloadFromDisk(); };
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    void load();
    return () => {
      active = false;
      if (reloadTimer !== undefined) clearTimeout(reloadTimer);
      unsubscribe();
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', focus);
    };
  }, [load, repository]);

  const handleAppShortcut = useCallback((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return;
    const { settings } = stateRef.current;
    const target = surface === 'dashboard'
      ? shortcutMatchesEvent(settings.bindings.dashboard.addMatch, event) ? document.querySelector<HTMLButtonElement>('.add-match-button')
        : shortcutMatchesEvent(settings.bindings.dashboard.openCalculator, event) ? document.querySelector<HTMLButtonElement>('.calculator-button') : null
      : shortcutMatchesEvent(settings.bindings.calculator.newTab, event) ? document.querySelector<HTMLButtonElement>('.calculator-add-tab') : null;
    if (!target) return;

    const isDashboardFilter = surface === 'dashboard' && isDashboardShortcutControl(event.target);
    if (isTextEditingTarget(event.target) && (!isDashboardFilter || isNativeTextEditingShortcut(event))) return;
    event.preventDefault();
    if (!event.repeat && !target.disabled) target.click();
  }, [surface]);

  useEffect(() => {
    // Bubble phase intentionally lets descendants veto a shortcut with preventDefault().
    // Matching the configured dashboard action also cancels WebView defaults (notably Ctrl+N/R).
    window.addEventListener('keydown', handleAppShortcut);
    return () => window.removeEventListener('keydown', handleAppShortcut);
  }, [handleAppShortcut]);

  const updateSettings = useCallback((update: (current: UiSettings) => UiSettings) => {
    if (stateRef.current.status !== 'ready') return;
    try {
      const parseSettings = settingsParser.current;
      if (!parseSettings) return;
      const next = parseSettings(update(stateRef.current.settings));
      if (shortcutConflicts(next)) throw new Error('That shortcut conflicts with another action in this context.');
      const themeExists = stateRef.current.themes.some((theme) => theme.id === next.themeId);
      if (!themeExists) throw new Error('That color preset is no longer available.');
      const nextRevision = ++revision.current;
      persist(next, nextRevision);
    } catch (error: unknown) {
      commit({ ...stateRef.current, saveError: errorMessage(error) });
    }
  }, [commit, persist]);

  const retrySave = useCallback(() => {
    if (stateRef.current.status !== 'ready') return;
    persist(stateRef.current.settings, revision.current);
  }, [persist]);

  const value = useMemo<SettingsContextValue>(() => ({
    settings: state.settings,
    themes: state.themes,
    surface,
    status: state.status,
    error: state.error,
    saveError: [state.saveError, state.themeError].filter(Boolean).join(' '),
    updateSettings,
    retryLoad: () => void load(),
    retrySave,
  }), [load, retrySave, state, surface, updateSettings]);

  return <SettingsContext.Provider value={value}>{children}<SettingsHost /></SettingsContext.Provider>;
}
