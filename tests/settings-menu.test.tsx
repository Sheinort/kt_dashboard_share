// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_UI_SETTINGS } from '../src/domain/settings';
import type { UiSettings } from '../src/domain/settings';
import type { SettingsRepository } from '../src/repositories/settings-repository';
import { SettingsProvider } from '../src/app/settings/SettingsProvider';
import { CalculatorWorkspace } from '../src/app/CalculatorWorkspace';
import { SettingsContext } from '../src/app/settings/SettingsContext';
import SettingsDialog from '../src/app/settings/SettingsDialog';
import type { ThemeChoice } from '../src/app/settings/theme-catalog';

const settingsStyles = readFileSync('src/app/settings.css', 'utf8');

const themeMocks = vi.hoisted(() => {
  const palette = {
    '--c0': 'transparent', '--c1': '#6687a3', '--c7': '#fff', '--c13': '#05090b',
    '--ui-text': '#eef0f2', '--ui-control-border': '#304754', '--ui-text-label': '#d3d7da', '--ui-control-fill': '#0e171c',
    '--native-dashboard': '#151719', '--native-calculator': '#080d11',
  };
  return { palette, applyThemePalette: vi.fn() };
});

vi.mock('../src/app/settings/theme-catalog', () => ({
  readCurrentPalette: () => themeMocks.palette,
  makeBuiltInThemes: (dark: Record<string, string>) => [
    { id: 'dark', name: 'Dark', palette: dark, builtIn: true, preview: ['#fff', '#304754', '#eef0f2', '#6687a3', '#d3d7da', '#0e171c'] },
    { id: 'light', name: 'Light', palette: { ...dark, '--c13': '#f4f6f7', '--native-dashboard': '#f1f3f4' }, builtIn: true, preview: ['#222', '#aaa', '#202b32', '#286f9c', '#303b42', '#fff'] },
  ],
  parseUserThemes: () => [],
  applyThemePalette: themeMocks.applyThemePalette,
  inferColorScheme: (palette: Record<string, string>) => palette['--c13'] === '#f4f6f7' ? 'light' : 'dark',
}));

afterEach(() => { cleanup(); delete document.documentElement.dataset.calculatorLayoutMode; vi.clearAllMocks(); });

function repository(initial: UiSettings = DEFAULT_UI_SETTINGS): SettingsRepository & { current: UiSettings; saves: UiSettings[] } {
  let current = structuredClone(initial);
  const listeners = new Set<() => void>();
  const result = {
    saves: [] as UiSettings[],
    get current() { return current; },
    async load() { return structuredClone(current); },
    async save(settings: UiSettings) {
      current = structuredClone(settings);
      result.saves.push(structuredClone(settings));
      for (const listener of listeners) listener();
    },
    async listUserThemes() { return []; },
    subscribe(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener); },
  };
  return result;
}

function mountSettings(repo: SettingsRepository, surface: 'dashboard' | 'calculator' = 'calculator', content: ReactNode = <main>Application</main>) {
  return render(<SettingsProvider repository={repo} surface={surface}>{content}</SettingsProvider>);
}

async function openSettings() {
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  const dialog = await screen.findByRole('dialog', { name: 'Settings' });
  await waitFor(() => expect(within(dialog).queryByRole('status')).not.toBeInTheDocument());
  return dialog;
}

// Check selector contracts directly: jsdom cannot prove rendered contrast or alignment.
function settingsStyle(selector: string, mediaQuery?: string): CSSStyleDeclaration {
  const style = document.createElement('style');
  style.textContent = settingsStyles;
  document.head.append(style);
  try {
    const rules = Array.from(style.sheet?.cssRules ?? []);
    const scope = mediaQuery
      ? (rules.find((rule) => rule.type === CSSRule.MEDIA_RULE && (rule as CSSMediaRule).conditionText === mediaQuery) as CSSMediaRule | undefined)?.cssRules
      : rules;
    const rule = Array.from(scope ?? []).find((rule): rule is CSSStyleRule =>
      rule.type === CSSRule.STYLE_RULE && (rule as CSSStyleRule).selectorText === selector);
    if (!rule) throw new Error(`Missing settings style rule: ${selector}${mediaQuery ? ` in ${mediaQuery}` : ''}`);
    return rule.style;
  } finally {
    style.remove();
  }
}

describe('Settings menu', () => {
  it('restores focus without a sticky pointer outline while preserving keyboard focus feedback', async () => {
    mountSettings(repository());
    const button = screen.getByRole('button', { name: 'Settings' });
    expect(button).not.toHaveAttribute('data-tooltip');
    button.focus();
    fireEvent.click(button, { detail: 1 });
    const dialog = await screen.findByRole('dialog', { name: 'Settings' });
    expect(button).toHaveClass('app-settings-button--pointer-focus');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close settings' }));
    expect(button).toHaveFocus();
    expect(button).toHaveClass('app-settings-button--pointer-focus');
    expect(settingsStyle('.app-settings-button--pointer-focus:focus').getPropertyValue('outline')).toBe('none');
    fireEvent.keyDown(button, { key: 'Tab' });
    expect(button).not.toHaveClass('app-settings-button--pointer-focus');
    fireEvent.click(button, { detail: 1 });
    const reopened = await screen.findByRole('dialog', { name: 'Settings' });
    fireEvent.keyDown(reopened, { key: 'Escape' });
    expect(button).toHaveFocus();
    expect(button).not.toHaveClass('app-settings-button--pointer-focus');
  });
  it('keeps the settings and close icons decorative with accessible, working buttons', async () => {
    mountSettings(repository());
    const settingsButton = screen.getByRole('button', { name: 'Settings' });
    expect(settingsButton.querySelector('.app-settings-icon')).toHaveAttribute('aria-hidden', 'true');
    settingsButton.focus();
    await openSettings();
    const close = screen.getByRole('button', { name: 'Close settings' });
    expect(close).toHaveFocus();
    expect(close.querySelector('.settings-close-icon')).toHaveAttribute('aria-hidden', 'true');
    expect(close).not.toHaveTextContent('×');
    expect(within(close).queryByRole('img')).not.toBeInTheDocument();

    fireEvent.click(close);
    expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument();
    expect(settingsButton).toHaveFocus();
  });

  it('centers the SVG close mask and uses the supplied cog without changing floating adjacency', () => {
    const close = settingsStyle('.settings-close-button');
    expect(close.getPropertyValue('display')).toBe('grid');
    expect(close.getPropertyValue('place-items')).toBe('center');
    expect(close.getPropertyValue('width')).toBe('28px');
    expect(close.getPropertyValue('height')).toBe('28px');
    expect(close.getPropertyValue('padding')).toBe('0px');
    const icon = settingsStyle('.settings-close-icon');
    expect(icon.getPropertyValue('width')).toBe(icon.getPropertyValue('height'));
    expect(icon.getPropertyValue('mask')).toContain('../assets/icons/cancel.svg');
    expect(icon.getPropertyValue('mask')).toContain('center / contain no-repeat');
    for (const property of ['-webkit-mask', 'mask']) {
      expect(icon.getPropertyValue(property)).toContain('../assets/icons/cancel.svg');
      expect(settingsStyle('.app-settings-icon').getPropertyValue(property)).toContain('../assets/icons/cog.svg');
    }
    const floating = settingsStyle('.app-settings-button');
    expect(floating.getPropertyValue('right')).toBe('calc(var(--ui-floating-edge) + var(--ui-help-button-width) + var(--ui-floating-gap))');
    expect(floating.getPropertyValue('bottom')).toBe('var(--ui-floating-edge)');
  });

  it('anchors settings preparation feedback above the floating controls without taking layout space', () => {
    const feedback = settingsStyle('.settings-load-status, .settings-load-error');
    expect(feedback.getPropertyValue('position')).toBe('fixed');
    expect(feedback.getPropertyValue('z-index')).toBe('75');
    expect(feedback.getPropertyValue('right')).toBe('calc(var(--ui-floating-edge) + var(--ui-help-button-width) + var(--ui-floating-gap))');
    expect(feedback.getPropertyValue('bottom')).toBe('calc(var(--ui-floating-edge) + var(--ui-floating-control-height) + var(--ui-floating-gap))');
    expect(feedback.getPropertyValue('box-sizing')).toBe('border-box');
    expect(feedback.getPropertyValue('width')).toContain('320px');
    expect(feedback.getPropertyValue('width')).toContain('100vw');

    const error = settingsStyle('.settings-load-error');
    expect(error.getPropertyValue('border-color')).toBe('var(--c19)');
    const retry = settingsStyle('.settings-load-error button');
    expect(retry.getPropertyValue('flex')).toBe('0 0 auto');
    const retryFocus = settingsStyle('.settings-load-error button:focus-visible');
    expect(retryFocus.getPropertyValue('outline')).toBe('2px solid var(--ui-focus)');
    expect(retryFocus.getPropertyValue('outline-offset')).toBe('2px');
  });

  it('keeps the Settings launcher shadow-free across focus states without changing its geometry', () => {
    const launcher = settingsStyle('.app-settings-button');
    expect(launcher.getPropertyValue('box-shadow')).toBe('none');
    expect(launcher.getPropertyValue('position')).toBe('fixed');
    expect(launcher.getPropertyValue('right')).toBe('calc(var(--ui-floating-edge) + var(--ui-help-button-width) + var(--ui-floating-gap))');
    expect(launcher.getPropertyValue('bottom')).toBe('var(--ui-floating-edge)');
    expect(launcher.getPropertyValue('min-width')).toBe('94px');
    expect(launcher.getPropertyValue('height')).toBe('var(--ui-floating-control-height)');
    expect(launcher.getPropertyValue('min-height')).toBe('var(--ui-floating-control-height)');

    for (const selector of [
      '.app-settings-button:hover',
      '.app-settings-button--pointer-focus:focus',
      '.settings-dialog :focus-visible, .app-settings-button:focus-visible',
    ]) {
      expect(settingsStyle(selector).getPropertyValue('box-shadow')).toBe('');
    }
    expect(settingsStyle('.app-settings-button--pointer-focus:focus').getPropertyValue('outline')).toBe('none');
    const keyboardFocus = settingsStyle('.settings-dialog :focus-visible, .app-settings-button:focus-visible');
    expect(keyboardFocus.getPropertyValue('outline')).toBe('2px solid var(--ui-focus)');
    expect(settingsStyle('.app-settings-button', '(max-width: 480px)').getPropertyValue('min-width')).toBe('38px');
    expect(settingsStyle('.settings-dialog').getPropertyValue('box-shadow')).toBe('0 18px 56px var(--c163)');
  });

  it('uses the page foreground on the error badge so both Light and Dark red fills remain readable', () => {
    const indicator = settingsStyle('.app-settings-error-indicator');
    expect(indicator.getPropertyValue('background')).toBe('var(--c92)');
    expect(indicator.getPropertyValue('color')).toBe('var(--c13)');
  });

  it('uses inset non-interactive select chevrons and brighter instruction text without changing the two-column grids', () => {
    const select = settingsStyle('.settings-binding-row select');
    expect(select.getPropertyValue('appearance')).toBe('none');
    expect(select.getPropertyValue('-webkit-appearance')).toBe('none');
    expect(Number.parseInt(select.getPropertyValue('padding-right'), 10)).toBeGreaterThanOrEqual(28);
    const arrow = settingsStyle('.settings-modifier-control::after');
    expect(arrow.getPropertyValue('right')).toBe('9px');
    expect(arrow.getPropertyValue('top')).toBe('50%');
    expect(arrow.getPropertyValue('pointer-events')).toBe('none');
    expect(arrow.getPropertyValue('width')).toBe('14px');
    expect(arrow.getPropertyValue('mask')).toContain('data:image/svg+xml');
    expect(arrow.getPropertyValue('mask')).toContain('m4 6 4 4 4-4');
    expect(arrow.getPropertyValue('mask')).toContain("stroke-width='1.5'");
    expect(arrow.getPropertyValue('mask')).toContain('center / contain no-repeat');
    expect(arrow.getPropertyValue('background')).toBe('var(--ui-text-label)');
    expect(settingsStyle('.settings-binding-help').getPropertyValue('color')).toBe('var(--ui-text-label)');
    for (const selector of ['.settings-dialog-body', '.settings-shortcut-groups']) {
      expect(settingsStyle(selector).getPropertyValue('grid-template-columns')).toBe('repeat(2, minmax(0, 1fr))');
    }
    expect(settingsStyle('.settings-dialog-body, .settings-shortcut-groups', '(max-width: 600px)').getPropertyValue('grid-template-columns')).toBe('minmax(0, 1fr)');
  });
  it('shows the built-in palettes and persists the selected theme immediately', async () => {
    const repo = repository();
    mountSettings(repo);
    await openSettings();
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    await waitFor(() => expect(repo.current.themeId).toBe('light'));
    expect(repo.saves.at(-1)?.themeId).toBe('light');
    expect(themeMocks.applyThemePalette).toHaveBeenCalled();
  });

  it('keeps a long custom theme name accessible and its selected state visible', () => {
    const name = 'Ocean Night — Extended High Contrast Palette';
    const theme: ThemeChoice = { id: 'custom:ocean', name, palette: themeMocks.palette, builtIn: false, preview: ['#123456', '#abcdef'] };
    render(<SettingsContext.Provider value={{
      settings: { ...DEFAULT_UI_SETTINGS, themeId: theme.id }, themes: [theme], surface: 'calculator',
      status: 'ready', error: '', saveError: '', updateSettings: vi.fn(), retryLoad: vi.fn(), retrySave: vi.fn(),
    }}><SettingsDialog onClose={vi.fn()} /></SettingsContext.Provider>);

    const option = screen.getByRole('button', { name });
    expect(option).toHaveTextContent(name);
    expect(option).toHaveAttribute('data-tooltip', name);
    expect(option).toHaveAttribute('aria-pressed', 'true');
    expect(option).toHaveClass('settings-theme-option--selected');
  });

  it.each(['dashboard', 'calculator'] as const)('groups %s settings and shares the common gesture description', async (surface) => {
    mountSettings(repository(), surface);
    const dialog = await openSettings();
    expect(within(dialog).getByRole('region', { name: 'Color theme' })).toContainElement(screen.getByRole('group', { name: 'Color theme presets' }));
    expect(within(dialog).queryByRole('switch', { name: /Mobile layout/ })).not.toBeInTheDocument();
    const calculatorPreferences = within(dialog).queryByRole('region', { name: 'Layout preferences' });
    if (surface === 'calculator') expect(calculatorPreferences).toContainElement(screen.getByRole('switch', { name: /Special rules as a list/ }));
    else expect(calculatorPreferences).not.toBeInTheDocument();
    const keybindings = within(dialog).getByRole('region', { name: 'Keybindings' });
    const common = within(keybindings).getByRole('group', { name: 'Common controls' });
    const help = 'Hold the modifier and click or middle-click a number or die face.';
    const commonHelp = within(keybindings).getByText(help);
    expect(commonHelp).toBeVisible();
    expect(commonHelp).toHaveClass('settings-binding-help');
    for (const label of ['Increase a value modifier', 'Decrease a value modifier']) {
      const select = within(common).getByRole('combobox', { name: label });
      expect(select).toHaveAccessibleDescription(help);
      expect(select).toHaveAttribute('aria-describedby', commonHelp.id);
      expect(select.parentElement).toHaveClass('settings-modifier-control');
      expect(commonHelp.compareDocumentPosition(select) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
      expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['Ctrl', 'Alt', 'Shift', 'Meta']);
    }
    const context = within(keybindings).getByRole('group', { name: surface === 'dashboard' ? 'Dashboard' : 'Calculator' });
    const shortcutHelp = within(keybindings).getByText('Choose a shortcut, then press its replacement');
    expect(shortcutHelp).toBeVisible();
    expect(shortcutHelp).toHaveClass('settings-binding-help');
    expect(shortcutHelp.compareDocumentPosition(context) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(commonHelp.compareDocumentPosition(common) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(commonHelp.compareDocumentPosition(context) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    for (const button of within(context).getAllByRole('button')) {
      expect(button).toHaveAttribute('aria-describedby', shortcutHelp.id);
      expect(button).toHaveAccessibleDescription(shortcutHelp.textContent ?? '');
    }
  });

  it('preserves focus wrapping, recording cancellation, and focus restoration', async () => {
    mountSettings(repository());
    const settingsButton = screen.getByRole('button', { name: 'Settings' });
    settingsButton.focus();
    const dialog = await openSettings();
    const close = screen.getByRole('button', { name: 'Close settings' });
    const restore = screen.getByRole('button', { name: 'Restore default shortcuts' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(restore).toHaveFocus();
    fireEvent.keyDown(restore, { key: 'Tab' });
    expect(close).toHaveFocus();

    fireEvent.click(screen.getByRole('button', { name: 'Change shortcut for New calculator tab' }));
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change shortcut for New calculator tab' })).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(settingsButton).toHaveFocus();
  });

  it('keeps controls disabled after a load failure and exposes retry within the dialog', async () => {
    const repo = repository();
    vi.spyOn(repo, 'load').mockRejectedValueOnce(new Error('Unable to read settings file.'));
    mountSettings(repo);
    const dialog = await openSettings();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Unable to read settings file.');
    expect(screen.queryByRole('switch', { name: /Mobile layout/ })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Increase a value modifier' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Restore default shortcuts' })).toBeDisabled();
    expect(repo.saves).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('combobox', { name: 'Increase a value modifier' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows refresh errors with retry while keeping ready controls and themes mounted', () => {
    const retryLoad = vi.fn();
    const theme: ThemeChoice = { id: 'dark', name: 'Dark', palette: themeMocks.palette, builtIn: true, preview: ['#fff'] };
    const view = (error: string) => <SettingsContext.Provider value={{
      settings: DEFAULT_UI_SETTINGS, themes: [theme], surface: 'calculator', status: 'ready',
      error, saveError: '', updateSettings: vi.fn(), retryLoad, retrySave: vi.fn(),
    }}><SettingsDialog onClose={vi.fn()} /></SettingsContext.Provider>;
    const { rerender } = render(view(''));
    const dark = screen.getByRole('button', { name: 'Dark' });
    rerender(view('External settings file could not be read.'));
    expect(screen.getByRole('alert')).toHaveTextContent('Settings could not be refreshed.');
    expect(screen.getByRole('alert')).toHaveTextContent('External settings file could not be read.');
    expect(screen.getByRole('button', { name: 'Dark' })).toBe(dark);
    expect(screen.getByRole('switch', { name: /Special rules as a list/ })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retryLoad).toHaveBeenCalledOnce();
    rerender(view(''));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dark' })).toBe(dark);
  });

  it('retains an unsaved preference and legacy layout metadata across save retry', async () => {
    const repo = repository({ ...DEFAULT_UI_SETTINGS, layoutMode: 'mobile' });
    vi.spyOn(repo, 'save').mockRejectedValueOnce(new Error('Settings file is locked.'));
    mountSettings(repo);
    const dialog = await openSettings();
    fireEvent.click(screen.getByRole('switch', { name: /Special rules as a list/ }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Settings file is locked.');
    expect(screen.getByRole('switch', { name: /Special rules as a list/ })).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('switch', { name: /Mobile layout/ })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retry save' }));
    await waitFor(() => expect(repo.current).toMatchObject({ layoutMode: 'mobile', rulePresentation: 'buttons' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(dialog).toBeInTheDocument();
  });

  it('falls back to Dark when the saved theme is no longer available', async () => {
    const repo = repository({ ...DEFAULT_UI_SETTINGS, themeId: 'custom:removed' });
    mountSettings(repo);
    await openSettings();
    await waitFor(() => expect(repo.current.themeId).toBe('dark'));
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    expect(repo.saves.at(-1)?.themeId).toBe('dark');
  });

  it('switches the mounted calculator presentation without losing its selected rule', async () => {
    const repo = repository();
    mountSettings(repo, 'calculator', <CalculatorWorkspace />);
    const trigger = screen.getAllByRole('button', { name: 'Add a rule' })[0]!;
    fireEvent.click(trigger);
    const severe = screen.getByRole('option', { name: 'Severe' });
    fireEvent.click(severe);
    expect(severe).toHaveAttribute('aria-selected', 'true');

    const dialog = await openSettings();
    const preference = within(dialog).getByRole('switch', { name: /Special rules as a list/ });
    fireEvent.click(preference);
    expect(preference).toHaveAttribute('aria-checked', 'false');
    const directSevere = screen.getByRole('button', { name: 'Severe' });
    expect(directSevere).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('listbox', { name: 'Special rules options' })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Attack dice' })).toHaveValue('4');

    fireEvent.click(preference);
    expect(preference).toHaveAttribute('aria-checked', 'true');
    const reopenedTrigger = screen.getAllByRole('button', { name: 'Add a rule' })[0]!;
    fireEvent.click(reopenedTrigger);
    expect(screen.getByRole('option', { name: 'Severe' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(repo.current.rulePresentation).toBe('list'));
  });

  it('persists the stepper toggle and updates the calculator without losing input', async () => {
    const repo = repository();
    render(<><SettingsProvider repository={repo} surface="calculator"><main>Settings runtime</main></SettingsProvider><CalculatorWorkspace /></>);
    const input = screen.getByRole('combobox', { name: 'Attack dice' });
    const dialog = await openSettings();
    const toggle = within(dialog).getByRole('switch', { name: /Add increase\/decrease buttons/ });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('calculator-app')).toHaveAttribute('data-stepper-preference', 'on');
    expect(input).toHaveValue('4');
    await waitFor(() => expect(repo.current.stepperButtons).toBe(true));
    fireEvent.click(toggle);
    expect(screen.getByTestId('calculator-app')).toHaveAttribute('data-stepper-preference', 'off');
    await waitFor(() => expect(repo.current.stepperButtons).toBe(false));
  });

  it('ignores a saved mobile layout preference and preserves it when another preference changes', async () => {
    const repo = repository({ ...DEFAULT_UI_SETTINGS, layoutMode: 'mobile' });
    mountSettings(repo);
    await openSettings();
    expect(screen.queryByRole('switch', { name: /Mobile layout/ })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Layout preferences' })).toBeInTheDocument();
    expect(document.documentElement.dataset.calculatorLayoutMode).toBeUndefined();
    expect(repo.saves).toHaveLength(0);
    const rules = screen.getByRole('switch', { name: /Special rules as a list/ });
    expect(rules).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(rules);
    await waitFor(() => expect(repo.current).toMatchObject({ layoutMode: 'mobile', rulePresentation: 'buttons' }));
    expect(repo.saves).toHaveLength(1);
    expect(document.documentElement.dataset.calculatorLayoutMode).toBeUndefined();
  });

  it('rebinds a dashboard shortcut and rejects a duplicate in that context', async () => {
    const repo = repository();
    const addMatch = vi.fn();
    mountSettings(repo, 'dashboard', <><label className="history-search"><input aria-label="Search match history" /></label><button className="add-match-button" onClick={addMatch}>Add match</button></>);
    const dialog = await openSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Change shortcut for Add match' }));
    fireEvent.keyDown(dialog, { key: 'm', ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(repo.current.bindings.dashboard.addMatch).toBe('Ctrl+Shift+M'));
    expect(repo.saves.at(-1)?.bindings.dashboard.addMatch).toBe('Ctrl+Shift+M');

    fireEvent.click(screen.getByRole('button', { name: 'Change shortcut for Add match' }));
    fireEvent.keyDown(dialog, { key: 'r', ctrlKey: true });
    expect(await within(screen.getByRole('region', { name: 'Keybindings' })).findByRole('alert')).toHaveTextContent('already assigned');
    expect(repo.current.bindings.dashboard.addMatch).toBe('Ctrl+Shift+M');
    fireEvent.click(screen.getByRole('button', { name: 'Close settings' }));
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Search match history' }), { key: 'm', ctrlKey: true, shiftKey: true });
    expect(addMatch).toHaveBeenCalledOnce();
  });

  it('runs the default dashboard shortcuts from the search box and team filter, preserving common edit chords', () => {
    const addMatch = vi.fn();
    const openCalculator = vi.fn();
    mountSettings(repository(), 'dashboard', <>
      <label className="history-search"><input aria-label="Search match history" /></label>
      <button className="add-match-button" onClick={addMatch}>Add match</button>
      <label className="team-filter"><select aria-label="Filter by team"><option value="">All teams</option></select></label>
      <button className="calculator-button" onClick={openCalculator}>Calculator</button>
    </>);

    const search = screen.getByRole('textbox', { name: 'Search match history' });
    const filter = screen.getByRole('combobox', { name: 'Filter by team' });
    search.focus();
    const addEvent = new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true });
    search.dispatchEvent(addEvent);
    expect(addEvent.defaultPrevented).toBe(true);
    expect(addMatch).toHaveBeenCalledOnce();

    const calculatorEvent = new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true, cancelable: true });
    search.dispatchEvent(calculatorEvent);
    expect(calculatorEvent.defaultPrevented).toBe(true);
    expect(openCalculator).toHaveBeenCalledOnce();

    filter.focus();
    filter.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true }));
    filter.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(addMatch).toHaveBeenCalledTimes(2);
    expect(openCalculator).toHaveBeenCalledTimes(2);

    const selectAll = new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true });
    search.dispatchEvent(selectAll);
    expect(selectAll.defaultPrevented).toBe(false);
    expect(addMatch).toHaveBeenCalledTimes(2);
  });

  it('keeps dashboard shortcut guards for composition, repeat, disabled actions, modals, and descendant vetoes', () => {
    const addMatch = vi.fn();
    const openCalculator = vi.fn();
    mountSettings(repository(), 'dashboard', <>
      <label className="history-search"><input aria-label="Search match history" onKeyDown={(event) => {
        if (event.key === 'r' && event.ctrlKey) event.preventDefault();
      }} /></label>
      <button className="add-match-button" onClick={addMatch}>Add match</button>
      <label className="team-filter"><select aria-label="Filter by team"><option value="">All teams</option></select></label>
      <button className="calculator-button" onClick={openCalculator}>Calculator</button>
    </>);
    const search = screen.getByRole('textbox', { name: 'Search match history' });
    const addButton = screen.getByRole('button', { name: 'Add match' });

    const composing = new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true, isComposing: true });
    search.dispatchEvent(composing);
    expect(composing.defaultPrevented).toBe(false);
    expect(addMatch).not.toHaveBeenCalled();

    const repeated = new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true, repeat: true });
    search.dispatchEvent(repeated);
    expect(repeated.defaultPrevented).toBe(true);
    expect(addMatch).not.toHaveBeenCalled();

    addButton.setAttribute('disabled', '');
    const disabled = new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true });
    search.dispatchEvent(disabled);
    expect(disabled.defaultPrevented).toBe(true);
    expect(addMatch).not.toHaveBeenCalled();
    addButton.removeAttribute('disabled');

    const modal = document.createElement('dialog');
    modal.setAttribute('open', '');
    document.body.append(modal);
    const blocked = new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true });
    search.dispatchEvent(blocked);
    expect(blocked.defaultPrevented).toBe(false);
    expect(addMatch).not.toHaveBeenCalled();
    modal.remove();

    const vetoed = new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, bubbles: true, cancelable: true });
    search.dispatchEvent(vetoed);
    expect(vetoed.defaultPrevented).toBe(true);
    expect(openCalculator).not.toHaveBeenCalled();
  });

  it('applies a recorded calculator shortcut to its action and ignores shortcuts while editing text', async () => {
    const repo = repository();
    const action = vi.fn();
    mountSettings(repo, 'calculator', <><button type="button" className="calculator-add-tab" onClick={action}>Add tab</button><input aria-label="Text entry" /></>);
    const dialog = await openSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Change shortcut for New calculator tab' }));
    fireEvent.keyDown(dialog, { key: 't', ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(repo.current.bindings.calculator.newTab).toBe('Ctrl+Shift+T'));
    fireEvent.click(screen.getByRole('button', { name: 'Close settings' }));

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Text entry' }), { key: 't', ctrlKey: true, shiftKey: true });
    expect(action).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 't', ctrlKey: true, shiftKey: true });
    expect(action).toHaveBeenCalledOnce();
    fireEvent.keyDown(window, { key: 't', ctrlKey: true, shiftKey: true, repeat: true });
    expect(action).toHaveBeenCalledOnce();
  });

  it('rejects conflicting common gestures and restores default keybindings', async () => {
    const repo = repository();
    mountSettings(repo);
    await openSettings();
    fireEvent.change(screen.getByRole('combobox', { name: 'Decrease a value modifier' }), { target: { value: 'ctrl' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('must use different modifiers');
    expect(repo.saves).toHaveLength(0);

    fireEvent.change(screen.getByRole('combobox', { name: 'Increase a value modifier' }), { target: { value: 'shift' } });
    await waitFor(() => expect(repo.current.bindings.common.stepUpModifier).toBe('shift'));
    fireEvent.click(screen.getByRole('button', { name: 'Restore default shortcuts' }));
    await waitFor(() => expect(repo.current.bindings).toEqual(DEFAULT_UI_SETTINGS.bindings));
  });

  it('keeps dashboard-only shortcuts and special-rule presentation out of calculator settings', async () => {
    const repo = repository();
    mountSettings(repo, 'calculator');
    await openSettings();
    expect(screen.getByRole('button', { name: 'Change shortcut for New calculator tab' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change shortcut for Add match' })).not.toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /Special rules as a list/ })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Mobile layout/ })).not.toBeInTheDocument();
  });
});
