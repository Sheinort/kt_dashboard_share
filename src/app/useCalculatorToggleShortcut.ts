import { useEffect } from 'react';
import { DEFAULT_UI_SETTINGS } from '../domain/settings-defaults';
import { configuredShortcutMatchesEvent } from './settings/keyboard-shortcut';

/** Embedded calculator receives focus on open; the same dashboard binding must close it there. */
export function useCalculatorToggleShortcut(enabled: boolean, toggle: () => Promise<void>, onError: (message: string) => void): void {
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const handle = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return;
      const data = document.documentElement.dataset;
      const shortcut = data.dashboardOpenCalculator ?? DEFAULT_UI_SETTINGS.bindings.dashboard.openCalculator;
      const newTab = data.calculatorNewTab ?? DEFAULT_UI_SETTINGS.bindings.calculator.newTab;
      // A calculator-specific binding takes precedence if the user reused a dashboard key.
      if (configuredShortcutMatchesEvent(newTab, event) || !configuredShortcutMatchesEvent(shortcut, event)) return;
      event.preventDefault();
      if (event.repeat) return;
      void Promise.resolve().then(toggle).catch((error: unknown) => {
        if (active) onError(error instanceof Error ? error.message : String(error));
      });
    };
    window.addEventListener('keydown', handle);
    return () => { active = false; window.removeEventListener('keydown', handle); };
  }, [enabled, toggle, onError]);
}
