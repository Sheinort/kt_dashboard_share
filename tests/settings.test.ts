import { describe, expect, it } from 'vitest';
import { DEFAULT_UI_SETTINGS, parseShortcut, parseUiSettings, shortcutConflicts, shortcutMatchesEvent, shortcutFromKeyboardEvent } from '../src/domain/settings';
import { inferColorScheme, makeBuiltInThemes, makeLightPalette, parseUserThemes } from '../src/app/settings/theme-catalog';
import themeTemplate from '../src-tauri/src/theme-template.json';

describe('UI settings contract', () => {
  it('provides stable defaults and rejects unknown persisted fields', () => {
    expect(DEFAULT_UI_SETTINGS).toMatchObject({ themeId: 'dark', layoutMode: 'desktop', rulePresentation: 'list' });
    expect(() => parseUiSettings({ ...DEFAULT_UI_SETTINGS, unexpected: true })).toThrow(/unexpected/i);
  });

  it('defaults missing stepper preferences to automatic and preserves explicit choices', () => {
    const { stepperButtons: _stepperButtons, ...oldSettings } = DEFAULT_UI_SETTINGS;
    expect(parseUiSettings(oldSettings).stepperButtons).toBeNull();
    expect(parseUiSettings({ ...oldSettings, stepperButtons: true }).stepperButtons).toBe(true);
    expect(parseUiSettings({ ...oldSettings, stepperButtons: false }).stepperButtons).toBe(false);
    expect(() => parseUiSettings({ ...oldSettings, stepperButtons: 'yes' })).toThrow();
  });

  it('continues accepting legacy mobile layout metadata without changing its value', () => {
    const legacy = { ...DEFAULT_UI_SETTINGS, layoutMode: 'mobile' as const };
    expect(parseUiSettings(legacy)).toEqual(legacy);
  });

  it('matches configured keyboard shortcuts exactly and normalizes recorded keys', () => {
    const chord = shortcutFromKeyboardEvent({ key: 'n', ctrlKey: true, altKey: false, shiftKey: true, metaKey: false });
    expect(chord).toBe('Ctrl+Shift+N');
    expect(shortcutMatchesEvent(chord!, { key: 'N', ctrlKey: true, altKey: false, shiftKey: true, metaKey: false })).toBe(true);
    expect(shortcutMatchesEvent(chord!, { key: 'n', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false })).toBe(false);
    expect(parseShortcut('Ctrl+Space')?.key).toBe('Space');
    expect(shortcutFromKeyboardEvent({ key: ' ', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false })).toBe('Ctrl+Space');
    expect(parseShortcut('Ctrl+ArrowUp')).toBeNull();
    expect(shortcutFromKeyboardEvent({ key: 'Tab', ctrlKey: true, altKey: false, shiftKey: false, metaKey: false })).toBeNull();
  });

  it('rejects duplicate bindings in the same context but permits dashboard/calculator duplicates', () => {
    expect(shortcutConflicts(DEFAULT_UI_SETTINGS)).toBe(false);
    expect(shortcutConflicts({
      ...DEFAULT_UI_SETTINGS,
      bindings: { ...DEFAULT_UI_SETTINGS.bindings, common: { stepUpModifier: 'alt', stepDownModifier: 'alt' } },
    })).toBe(true);
    expect(shortcutConflicts({
      ...DEFAULT_UI_SETTINGS,
      bindings: { ...DEFAULT_UI_SETTINGS.bindings, dashboard: { addMatch: 'Ctrl+N', openCalculator: 'Ctrl+N' } },
    })).toBe(true);
    expect(shortcutConflicts({
      ...DEFAULT_UI_SETTINGS,
      bindings: { ...DEFAULT_UI_SETTINGS.bindings, calculator: { newTab: 'Ctrl+N' } },
    })).toBe(false);
  });
});

describe('custom theme contract', () => {
  const colorKeys = ['--c0', '--c1', '--ui-text', '--ui-control-fill', '--native-dashboard', '--native-calculator'];
  const colors = Object.fromEntries(colorKeys.map((key, index) => [key, index === 0 ? 'transparent' : `#${String(index + 1).repeat(6)}`]));

  it('accepts only complete, valid custom palettes and produces the six swatch preview', () => {
    const themes = parseUserThemes([
      { id: 'ocean', contents: JSON.stringify({ name: 'Ocean', colors }) },
      { id: 'missing', contents: JSON.stringify({ name: 'Missing', colors: { '--c1': '#ffffff' } }) },
      { id: 'broken', contents: '{broken' },
      { id: '../escape', contents: JSON.stringify({ name: 'Bad id', colors }) },
    ], colorKeys);
    expect(themes).toHaveLength(1);
    expect(themes[0]).toMatchObject({ id: 'custom:ocean', name: 'Ocean', builtIn: false });
    expect(themes[0]?.preview).toHaveLength(6);
  });

  it('accepts the generated full-palette template as a user theme', () => {
    const colorKeys = Object.keys(themeTemplate.colors);
    const themes = parseUserThemes([{ id: 'sample-theme', contents: JSON.stringify({ ...themeTemplate, name: 'Sample Theme' }) }], colorKeys);
    expect(colorKeys.length).toBeGreaterThan(100);
    expect(themes).toHaveLength(1);
    expect(themes[0]?.palette).toEqual(themeTemplate.colors);
  });

  it('keeps built-in theme IDs and names reserved from custom themes', () => {
    const colorKeys = Object.keys(themeTemplate.colors);
    const themes = parseUserThemes([
      { id: 'orange-copy', contents: JSON.stringify({ ...themeTemplate, name: 'Kill Team Orange' }) },
    ], colorKeys);
    expect(themes).toEqual([]);
    expect(makeBuiltInThemes(themeTemplate.colors).map(({ id, name }) => [id, name])).toEqual([
      ['dark', 'Dark'], ['light', 'Light'], ['kill-team-orange', 'Kill Team Orange'],
    ]);
  });

  it('builds the Light preset from the complete Dark palette and infers native color scheme', () => {
    const dark = { ...colors, '--c13': '#05090b', '--ui-text': '#eef0f2', '--native-dashboard': '#151719' };
    const light = makeLightPalette(dark);
    expect(Object.keys(light)).toEqual(Object.keys(dark));
    expect(light['--c13']).toBe('#f6f8f9');
    expect(inferColorScheme(dark)).toBe('dark');
    expect(inferColorScheme(light)).toBe('light');
  });

  it('round-trips built-in Light and Kill Team Orange selections in saved UI settings', () => {
    for (const themeId of ['light', 'kill-team-orange']) {
      const saved = JSON.parse(JSON.stringify({ ...DEFAULT_UI_SETTINGS, themeId })) as unknown;
      expect(parseUiSettings(saved)).toMatchObject({ themeId });
    }
  });
});
