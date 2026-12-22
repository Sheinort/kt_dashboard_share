import { createContext, useContext } from 'react';
import { DEFAULT_UI_SETTINGS } from '../../domain/settings-defaults';
import type { UiSettings } from '../../domain/settings-types';
import type { ThemeChoice } from './theme-catalog';
import { useRulePresentationStore, type RulePresentation } from './rule-presentation-store';
import { useStepperPreferenceStore } from './stepper-preference-store';

export type SettingsSurface = 'dashboard' | 'calculator';
export type SettingsLoadStatus = 'loading' | 'ready' | 'error';
export type SettingsContextValue = {
  settings: UiSettings;
  themes: ThemeChoice[];
  surface: SettingsSurface;
  status: SettingsLoadStatus;
  error: string;
  saveError: string;
  updateSettings: (update: (current: UiSettings) => UiSettings) => void;
  retryLoad: () => void;
  retrySave: () => void;
};

const DEFAULT_CONTEXT: SettingsContextValue = {
  settings: DEFAULT_UI_SETTINGS,
  themes: [],
  surface: 'calculator',
  status: 'ready',
  error: '',
  saveError: '',
  updateSettings: () => undefined,
  retryLoad: () => undefined,
  retrySave: () => undefined,
};

export const SettingsContext = createContext<SettingsContextValue>(DEFAULT_CONTEXT);

export function useAppSettings(): SettingsContextValue {
  return useContext(SettingsContext);
}

/**
 * The calculator and SettingsProvider intentionally live in separate React roots.
 * Prefer a real context ancestor (including unit fixtures); otherwise read the
 * tiny cross-root presentation subscription published by SettingsProvider.
 */
export function useStepperPreference(): boolean | null {
  const context = useContext(SettingsContext);
  const bridged = useStepperPreferenceStore();
  return context === DEFAULT_CONTEXT ? bridged : context.settings.stepperButtons;
}

export function useRulePresentation(): RulePresentation {
  const context = useContext(SettingsContext);
  const bridgedPresentation = useRulePresentationStore();
  return context === DEFAULT_CONTEXT ? bridgedPresentation : context.settings.rulePresentation;
}
