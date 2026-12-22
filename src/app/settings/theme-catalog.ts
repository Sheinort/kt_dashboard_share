import { z } from 'zod';
import type { UserThemeFile } from '../../repositories/settings-repository';

export type ColorPalette = Record<string, string>;
export type ThemeChoice = { id: string; name: string; palette: ColorPalette; builtIn: boolean; preview: string[] };
type RawUserTheme = UserThemeFile;

const COLOR_VARIABLE = /^--(?:c\d+|ui-(?:mode|rule|enabled|text|control|border|focus|bar|scroll)[\w-]*|native-(?:dashboard|calculator))$/;
// Preview swatches follow approximate screen coverage: dashboard and calculator
// canvases first, then card/control surfaces, broad text, and finally the sparse accent.
const PREVIEW_VARIABLES = ['--c13', '--c89', '--c51', '--ui-control-fill', '--ui-text', '--c14'] as const;
const userThemeSchema = z.strictObject({ name: z.string().trim().min(1).max(48), colors: z.record(z.string(), z.string()) });

function colorVariableNames(document: Document): string[] {
  const names = new Set<string>();
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        if (!(rule instanceof CSSStyleRule) || !rule.selectorText.split(',').some((selector) => selector.trim() === ':root')) continue;
        for (let index = 0; index < rule.style.length; index += 1) {
          const property = rule.style.item(index);
          if (COLOR_VARIABLE.test(property)) names.add(property);
        }
      }
    } catch {
      // Cross-origin stylesheets cannot be inspected. Local app stylesheets remain available.
    }
  }
  return [...names].sort((left, right) => {
    const leftNumber = /^--c(\d+)$/.exec(left)?.[1];
    const rightNumber = /^--c(\d+)$/.exec(right)?.[1];
    if (leftNumber !== undefined && rightNumber !== undefined) return Number(leftNumber) - Number(rightNumber);
    if (leftNumber !== undefined) return 1;
    if (rightNumber !== undefined) return -1;
    return left.localeCompare(right);
  });
}

export function readCurrentPalette(document: Document): ColorPalette {
  const names = colorVariableNames(document);
  if (names.length < 100) throw new Error('The application color palette could not be loaded.');
  const computed = document.defaultView?.getComputedStyle(document.documentElement);
  if (!computed) throw new Error('The application color palette is unavailable.');
  const palette: ColorPalette = {};
  for (const name of names) {
    const value = computed.getPropertyValue(name).trim();
    if (!value) throw new Error(`The application color ${name} is missing.`);
    palette[name] = value;
  }
  return palette;
}

function parseColor(value: string): [number, number, number, number] | undefined {
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value.trim());
  if (hex) {
    const digits = hex[1]!;
    if (digits.length === 3 || digits.length === 4) {
      const channels = [...digits].map((digit) => Number.parseInt(digit + digit, 16));
      return [channels[0]!, channels[1]!, channels[2]!, channels[3] === undefined ? 255 : channels[3]!];
    }
    if (digits.length === 6 || digits.length === 8) {
      return [
        Number.parseInt(digits.slice(0, 2), 16), Number.parseInt(digits.slice(2, 4), 16),
        Number.parseInt(digits.slice(4, 6), 16), digits.length === 8 ? Number.parseInt(digits.slice(6, 8), 16) : 255,
      ];
    }
  }
  if (value.trim().toLowerCase() === 'transparent') return [0, 0, 0, 0];
  const rgb = /^rgba?\((.+)\)$/i.exec(value.trim());
  if (!rgb) return undefined;
  const channels = rgb[1]!.replaceAll('/', ',').split(/[\s,]+/).filter(Boolean);
  if (channels.length < 3) return undefined;
  const parseChannel = (channel: string) => channel.endsWith('%') ? Number.parseFloat(channel) * 2.55 : Number.parseFloat(channel);
  const red = parseChannel(channels[0]!);
  const green = parseChannel(channels[1]!);
  const blue = parseChannel(channels[2]!);
  const alphaValue = channels[3] === undefined ? 1 : channels[3]!.endsWith('%') ? Number.parseFloat(channels[3]!) / 100 : Number.parseFloat(channels[3]!);
  if (![red, green, blue, alphaValue].every(Number.isFinite)) return undefined;
  return [red, green, blue, Math.round(Math.max(0, Math.min(1, alphaValue)) * 255)];
}

/*
 * Light is a semantic palette, not a per-channel inversion of Dark. The legacy
 * --cN tokens are still in wide use, so keep their role mapping explicit here:
 * each token's value is chosen for the UI role that consumes it (including the
 * foregrounds used over selected states, chart fills, and calculator meters).
 * Keep this table complete with ui-colors.css; user-authored palettes are not
 * transformed by this map.
 */
const LIGHT_ROLE_OVERRIDES: ColorPalette = {
  '--ui-mode-fill': '#f2f4f5',
  '--ui-mode-shoot-fill': '#eaf2f7',
  '--ui-mode-shoot-tile': '#dceaf2',
  '--ui-mode-shoot-border': '#4e7892',
  '--ui-mode-fight-tile': '#f1e8db',
  '--ui-mode-fight-border': '#8a6b48',
  '--ui-mode-tile-border': '#8a6b48',
  '--ui-rule-panel': '#edf2f4',
  '--ui-rule-tile': '#fbfcfd',
  '--ui-rule-selected': '#d9ece7',
  '--ui-rule-selected-border': '#3e7d70',
  '--ui-rule-search': '#ffffff',
  '--ui-enabled-check': '#236e59',
  '--ui-text': '#1d2b35',
  '--ui-text-secondary': '#53616b',
  '--ui-text-label': '#293943',
  '--ui-text-disabled': '#5e6c76',
  '--ui-text-off': '#596a74',
  '--ui-control-fill': '#ffffff',
  '--ui-control-on': '#e3eef4',
  '--ui-control-off': '#eef2f4',
  '--ui-control-border': '#a6b4bc',
  '--ui-border': '#c6d0d5',
  '--ui-focus': '#286e96',
  '--ui-bar-start': '#5a9e89',
  '--ui-bar-end': '#64a894',
  '--ui-scroll-thumb': '#aab8bf',
  '--ui-scroll-hover': '#72848d',

  '--c0': 'transparent',
  '--c1': '#a9c1cf', // Tac Op / game series and blue control emphasis
  '--c2': '#b6a9cf', // Crit Op series
  '--c3': '#c8ad84', // Primary series
  '--c4': '#84bfa9', // Wins, primary/selected fills, and meter fill
  '--c5': '#d9c17f', // Draws
  '--c6': '#d18f99', // Losses
  '--c7': '#1d2b35', // Shared foreground for light selected and chart fills
  '--c8': '#596973', // Secondary chart-center label
  '--c9': '#52616b', // Chart axis and legend labels
  '--c10': '#aab7be', // Chart axis rules
  '--c11': '#40515c', // Chart/table labels
  '--c12': '#79ad9d', // Category-average chart series
  '--c13': '#f6f8f9', // Page canvas
  '--c14': '#a65d1f', // Accent
  '--c15': '#eef2f4', // Subtle surface
  '--c16': 'rgba(111, 151, 173, .12)', // Cool page-background wash
  '--c17': 'rgba(145, 163, 174, .08)', // Neutral page-background wash
  '--c18': 'rgba(0, 0, 0, .4)', // Pressed-control inset shadow
  '--c19': '#a34d55', // Error borders
  '--c20': '#fff0f1', // Error surface
  '--c21': '#963c46', // Error copy
  '--c22': '#f4e5e6', // Error notice button surface
  '--c23': '#b7797e', // Error notice button border
  '--c24': '#438a75', // Positive border / activity emphasis
  '--c25': 'rgba(117, 163, 185, .32)', // Progressive-history skeleton wash
  '--c26': 'rgba(207, 220, 228, .1)', // Progressive-history skeleton wash
  '--c27': '#e8f0f4', // Hover surface
  '--c28': '#426f8e', // Calculator preview label
  '--c29': '#3f789a', // Drag outline
  '--c30': '#deedf4', // Dragged tab surface
  '--c31': 'rgba(64, 130, 168, .2)', // Dragged-tab outline tint
  '--c32': 'rgba(0, 0, 0, .42)', // Shadow/backdrop utility
  '--c33': '#3c4d57', // Inactive calculator-tab text
  '--c34': '#6b8ba0', // Tab hover border
  '--c35': '#e1edf3', // Tab hover surface
  '--c36': '#477e9f', // Selected calculator-tab border
  '--c37': '#dceaf2', // Selected calculator-tab surface
  '--c38': '#ffffff', // Dropdown and popover surfaces
  '--c39': 'rgba(0, 0, 0, .32)', // Popover shadow
  '--c40': '#d9e7ee', // Menu hover surface
  '--c41': '#ffffff', // Calculator rename input
  '--c42': '#728da2', // Rename action border
  '--c43': '#e0ebf1', // Rename action surface
  '--c44': '#3c7395', // Add-tab glyph and text
  '--c45': '#e1e7ea', // Unselected mode-toggle track
  '--c46': 'rgba(0, 0, 0, .25)', // Toggle inset shadow
  '--c47': 'rgba(29, 43, 53, .78)', // Unselected mode-toggle label
  '--c48': '#d8e8f1', // Selected-control surface
  '--c49': '#263b46', // Calculator/dashboard headings and toggle-knob surface
  '--c50': 'rgba(0, 0, 0, .35)', // Toggle-knob shadow
  '--c51': '#f0f4f6', // Calculator card / section surface
  '--c52': '#c5d0d6', // Form and rule separators
  '--c53': '#344a57', // Recent-profile copy
  '--c54': '#e2edf2', // Menu selection surface
  '--c55': '#3c7395', // Add-section action
  '--c56': '#c1cfd6', // Section separator
  '--c57': '#3b5361', // Fieldset and rule-group labels
  '--c58': '#3e7599', // Shoot section heading
  '--c59': '#c0d0d8', // Shoot/profile separators
  '--c60': '#f3f6f7', // Number suffix surface
  '--c61': '#526570', // Inline-toggle glyph
  '--c62': '#7590a2', // Rule/action borders
  '--c63': '#a34d55', // Invalid-field border
  '--c64': '#fff0f1', // Invalid-field surface
  '--c65': '#344e60', // Weapon-tool copy
  '--c66': '#d9e1e5', // Switch track
  '--c67': '#8798a1', // Switch knob
  '--c68': '#536d7c', // Calculation-status copy
  '--c69': '#e9eff2', // Result skeleton
  '--c70': '#dce7ec', // Result skeleton highlight
  '--c71': '#6c8ba0', // Calculator-stat rule
  '--c72': '#f0f4f6', // Calculator-stat surface
  '--c73': 'rgba(233, 242, 246, .32)', // Calculator canvas wash (not a dark overlay)
  '--c74': '#216b58', // Probability labels, dice result, and teal result series
  '--c75': '#e1edf2', // Active-control hover surface
  '--c76': '#64737d', // Profile-search placeholder
  '--c77': 'rgba(0, 0, 0, .45)', // Profile/value-menu shadow
  '--c78': '#293d48', // Profile-option name
  '--c79': '#52636d', // Profile statistics and compact values
  '--c80': '#8297a3', // Profile action border
  '--c81': '#e5edf1', // Profile action hover surface
  '--c82': 'rgba(0, 0, 0, .48)', // Profile-action shadow
  '--c83': '#3b505c', // Profile-action menu copy
  '--c84': '#dfeaf0', // Profile-action hover surface
  '--c85': '#c6d0d5', // Disabled-input border
  '--c86': '#5e6d76', // Disabled-input copy
  '--c87': '#216b58', // Enabled/toggle label
  '--c88': 'rgba(19, 91, 70, .88)', // Hovered toggle label
  '--c89': '#f4f7f8', // Calculator canvas and native window
  '--c90': 'rgba(0, 0, 0, .45)', // Floating calculator panel shadow
  '--c91': 'rgba(88, 139, 174, .1)', // Calculator canvas blue wash
  '--c92': '#a3424c', // Error copy and Help close control
  '--c93': '#b5c3ca', // Probability-track border
  '--c94': 'rgba(0, 0, 0, .3)', // Probability-track inset shadow
  '--c95': 'transparent', // Avoid dark text blur across light meter tracks
  '--c96': 'rgba(20, 34, 43, .16)', // Health-icon shadow
  '--c97': '#cbd5da', // Distribution-table rules
  '--c98': '#455762', // Distribution-table values
  '--c99': 'rgba(38, 111, 91, .12)', // Restrained health-meter glow
  '--c100': '#80bea9', // Highlighted health-meter fill
  '--c101': 'rgba(38, 111, 91, .18)', // Restrained highlighted-meter glow
  '--c102': 'rgba(55, 133, 110, .18)', // Highlighted probability row
  '--c103': '#40535e', // Fight-section table labels
  '--c104': '#95734d', // Dashboard mark border
  '--c105': '#f2ece3', // Dashboard mark surface
  '--c106': '#398461', // Storage-ready glyph
  '--c107': '#b94f58', // Storage-error glyph
  '--c108': '#edf1f3', // Activity-chart background
  '--c109': '#455862', // Analytics summary
  '--c110': '#61727c', // Search glyph
  '--c111': '#aebbc2', // Search-control border
  '--c112': '#65747d', // Search placeholder
  '--c113': 'rgba(54, 118, 153, .24)', // Search focus halo
  '--c114': '#ffffff', // Team-filter control
  '--c115': '#a28a67', // Empty-state glyph border
  '--c116': '#dce2e5', // Chart-placeholder track
  '--c117': '#9b7851', // Chart-placeholder active arc
  '--c118': '#4d907b', // Add-match border
  '--c119': 'rgba(105, 177, 148, .43)', // Add-match pale teal surface
  '--c120': '#286f5e', // Add-match glyph
  '--c121': '#438d79', // Add-match hover border
  '--c122': 'rgba(102, 174, 146, .4)', // Add-match hover surface
  '--c123': 'rgba(108, 151, 185, .45)', // Calculator-button pale blue surface
  '--c124': '#3d6e91', // Calculator mask glyph
  '--c125': '#4d7898', // Calculator-button hover border
  '--c126': 'rgba(99, 148, 184, .55)', // Calculator-button hover surface
  '--c127': '#d8eee6', // Win result badge
  '--c128': '#f5e1e4', // Loss result badge
  '--c129': '#f3eddc', // Draw result badge
  '--c130': '#edf2f3', // Match-row hover surface
  '--c131': 'rgba(53, 128, 105, .16)', // Selected-row first tint
  '--c132': 'rgba(53, 128, 105, .12)', // Selected-row second tint
  '--c133': 'rgba(53, 128, 105, .3)', // Selected-row top rule
  '--c134': 'rgba(53, 128, 105, .22)', // Selected-row bottom rule
  '--c135': '#536d7b', // Dashboard action glyphs
  '--c136': '#cbd4d8', // Match-detail rule
  '--c137': '#bdc9cf', // Operation-meter border
  '--c138': '#eef2f4', // Operation-meter track
  '--c139': '#e8edef', // Empty activity cell
  '--c140': '#78ac9e', // Low-activity border
  '--c141': '#e0eee9', // Low-activity fill
  '--c142': '#83bda9', // Medium-activity fill
  '--c143': '#3e826f', // High-activity fill
  '--c144': '#293c46', // Form and preview text
  '--c145': '#ffffff', // Light chart-label halo
  '--c146': '#e4f0eb', // Selected team row
  '--c147': '#2e424d', // Team headings
  '--c148': '#586a74', // Team metadata
  '--c149': '#d9ebe3', // Selected team hover
  '--c150': '#c8d2d7', // Matchup separator
  '--c151': '#aab7be', // Form-control border
  '--c152': '#ffffff', // Form-control surface
  '--c153': '#a3424c', // Field validation copy
  '--c154': '#a77b6b', // Autocomplete invalid border
  '--c155': '#a5b3ba', // Autocomplete border
  '--c156': '#d3dadd', // Autocomplete row separator
  '--c157': '#f3f6f7', // Dashboard canvas and native window
  '--c158': '#347651', // Win preview copy
  '--c159': '#a1444d', // Loss preview copy
  '--c160': '#80621e', // Draw preview copy
  '--c161': 'rgba(0, 0, 0, .6)', // Modal backdrop
  '--c162': '#9abdb8', // Category-average chart series
  '--c163': 'rgba(0, 0, 0, .53)', // Shared floating-control shadow

  '--native-dashboard': '#f3f6f7',
  '--native-calculator': '#f4f7f8',
};

export function makeLightPalette(dark: ColorPalette): ColorPalette {
  // Only transform known palette keys. This leaves partial test palettes and
  // unknown future variables intact instead of guessing at their semantic role.
  return Object.fromEntries(Object.entries(dark).map(([name, color]) => [name, LIGHT_ROLE_OVERRIDES[name] ?? color]));
}

/*
 * Kill Team Orange keeps the photographed black-and-white foundation, with
 * warm orange for interactive emphasis. Neutralize the legacy blue-tinted
 * surfaces and redirect blue/teal action colors while preserving semantic
 * success, warning, and error colors.
 */
const ORANGE_ROLE_OVERRIDES: ColorPalette = {
  '--ui-mode-fill': '#171512',
  '--ui-mode-shoot-fill': '#1c1712',
  '--ui-mode-shoot-tile': '#302013',
  '--ui-mode-shoot-border': '#ff780f',
  '--ui-mode-fight-tile': '#292117',
  '--ui-mode-fight-border': '#c98542',
  '--ui-mode-tile-border': '#c98542',
  '--ui-rule-panel': '#131313',
  '--ui-rule-tile': '#202020',
  '--ui-rule-selected': '#38200f',
  '--ui-rule-selected-border': '#ff780f',
  '--ui-rule-search': '#111111',
  '--ui-enabled-check': '#ff9a45',
  '--ui-text': '#ffffff',
  '--ui-text-secondary': '#b2b2b2',
  '--ui-text-label': '#e2e2e2',
  '--ui-text-disabled': '#858585',
  '--ui-text-off': '#aaaaaa',
  '--ui-control-fill': '#151515',
  '--ui-control-on': '#38200f',
  '--ui-control-off': '#101010',
  '--ui-control-border': '#414141',
  '--ui-border': '#303030',
  '--ui-focus': '#ff8b2e',
  '--ui-bar-start': '#913500',
  '--ui-bar-end': '#a83e00',
  '--ui-scroll-thumb': '#4a4a4a',
  '--ui-scroll-hover': '#777777',

  '--c1': '#77350d',
  '--c2': '#574a3c',
  '--c3': '#70491f',
  '--c4': '#a83e00',
  '--c5': '#79500d',
  '--c6': '#8f4a5a',
  '--c7': '#ffffff',
  '--c8': '#c4c4c4',
  '--c9': '#eeeeee',
  '--c10': '#4a4a4a',
  '--c11': '#d0d0d0',
  '--c12': '#43866e',
  '--c13': '#080808',
  '--c14': '#ff780f',
  '--c15': '#101010',
  '--c16': 'rgba(255, 120, 15, .07)',
  '--c17': 'rgba(255, 255, 255, .025)',
  '--c19': '#7b4848',
  '--c20': '#2b2022',
  '--c21': '#f5b9b9',
  '--c22': '#3f3033',
  '--c23': '#906161',
  '--c24': '#3eaa94',
  '--c25': 'rgba(100, 100, 100, .35)',
  '--c26': 'rgba(255, 255, 255, .04)',
  '--c27': '#191919',
  '--c28': '#ff9a45',
  '--c29': '#ff9b4a',
  '--c30': '#48230d',
  '--c31': 'rgba(255, 120, 15, .2)',
  '--c33': '#bdbdbd',
  '--c34': '#59432f',
  '--c35': '#21170f',
  '--c36': '#a64b12',
  '--c37': '#28190f',
  '--c38': '#151515',
  '--c40': '#26221e',
  '--c41': '#101010',
  '--c42': '#80502e',
  '--c43': '#312012',
  '--c44': '#ff9138',
  '--c45': '#4b4b4b',
  '--c48': '#38210f',
  '--c49': '#f4f4f4',
  '--c51': '#111111',
  '--c52': '#393939',
  '--c53': '#e2e2e2',
  '--c54': '#241a12',
  '--c55': '#ff8b2e',
  '--c56': '#333333',
  '--c57': '#d2d2d2',
  '--c58': '#ff8b2e',
  '--c59': '#3b3b3b',
  '--c60': '#1b1b1b',
  '--c61': '#a0a0a0',
  '--c62': '#80502e',
  '--c63': '#a75f5f',
  '--c64': '#24191b',
  '--c65': '#e0e0e0',
  '--c66': '#353535',
  '--c67': '#b4b4b4',
  '--c68': '#c9c9c9',
  '--c69': '#181818',
  '--c70': '#292929',
  '--c71': '#a85419',
  '--c72': '#151515',
  '--c73': 'rgba(0, 0, 0, .22)',
  '--c74': '#55cda5',
  '--c75': '#302012',
  '--c76': '#999999',
  '--c78': '#f4f4f4',
  '--c79': '#c0c0c0',
  '--c80': '#806044',
  '--c81': '#211d19',
  '--c83': '#d7d7d7',
  '--c84': '#302116',
  '--c85': '#383838',
  '--c86': '#929292',
  '--c87': '#ff9b4a',
  '--c88': 'rgba(255, 120, 15, .72)',
  '--c89': '#090909',
  '--c91': 'rgba(255, 120, 15, .06)',
  '--c93': '#3a3a3a',
  '--c97': '#252525',
  '--c98': '#e0e0e0',
  '--c103': '#c5c5c5',
  '--c104': '#a65d20',
  '--c105': '#1d1814',
  '--c108': '#090909',
  '--c109': '#b7b7b7',
  '--c110': '#a0a0a0',
  '--c111': '#464646',
  '--c112': '#999999',
  '--c113': 'rgba(255, 120, 15, .28)',
  '--c114': '#111111',
  '--c115': '#8d5a2a',
  '--c116': '#3d3d3d',
  '--c117': '#a95317',
  '--c118': '#a8460c',
  '--c119': 'rgba(255, 120, 15, .28)',
  '--c120': '#ffab68',
  '--c121': '#ff8b2e',
  '--c122': 'rgba(255, 120, 15, .32)',
  '--c123': 'rgba(255, 120, 15, .2)',
  '--c124': '#ffb36b',
  '--c125': '#ff9a45',
  '--c126': 'rgba(255, 120, 15, .38)',
  '--c130': '#191919',
  '--c131': 'rgba(255, 120, 15, .16)',
  '--c132': 'rgba(255, 120, 15, .1)',
  '--c133': 'rgba(255, 120, 15, .38)',
  '--c134': 'rgba(255, 120, 15, .24)',
  '--c135': '#a5a5a5',
  '--c136': '#353535',
  '--c137': '#454545',
  '--c138': '#171717',
  '--c139': '#171717',
  '--c144': '#f4f4f4',
  '--c146': '#25190f',
  '--c147': '#eeeeee',
  '--c148': '#bdbdbd',
  '--c149': '#302013',
  '--c150': '#3a3a3a',
  '--c151': '#505050',
  '--c152': '#141414',
  '--c154': '#80513a',
  '--c155': '#686868',
  '--c156': '#303030',
  '--c157': '#101010',
  '--c160': '#e8aa45',
  '--c162': '#ba5b20',
  '--native-dashboard': '#101010',
  '--native-calculator': '#090909',
};

export function makeOrangePalette(dark: ColorPalette): ColorPalette {
  return Object.fromEntries(Object.entries(dark).map(([name, color]) => [name, ORANGE_ROLE_OVERRIDES[name] ?? color]));
}

function supportsColor(value: string): boolean {
  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') return CSS.supports('color', value) && !value.includes('var(');
  return /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value) || /^(?:rgb|rgba|hsl|hsla)\(/i.test(value) || value === 'transparent';
}

function createChoice(id: string, name: string, palette: ColorPalette, builtIn: boolean): ThemeChoice {
  return { id, name, palette, builtIn, preview: PREVIEW_VARIABLES.map((key) => palette[key] ?? 'transparent') };
}

export function inferColorScheme(palette: ColorPalette): 'dark' | 'light' {
  const color = parseColor(palette['--c13'] ?? palette['--native-dashboard'] ?? '#000');
  if (!color) return 'dark';
  const linear = color.slice(0, 3).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
  return luminance >= 0.5 ? 'light' : 'dark';
}

export function makeBuiltInThemes(darkPalette: ColorPalette): ThemeChoice[] {
  return [
    createChoice('dark', 'Dark', darkPalette, true),
    createChoice('light', 'Light', makeLightPalette(darkPalette), true),
    createChoice('kill-team-orange', 'Kill Team Orange', makeOrangePalette(darkPalette), true),
  ];
}

export function parseUserThemes(files: readonly RawUserTheme[], colorKeys: readonly string[]): ThemeChoice[] {
  const expected = new Set(colorKeys);
  const names = new Set(['dark', 'light', 'kill team orange']);
  const ids = new Set(['dark', 'light', 'kill-team-orange']);
  const themes: ThemeChoice[] = [];
  for (const file of files) {
    try {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(file.id)) continue;
      const parsed = userThemeSchema.safeParse(JSON.parse(file.contents) as unknown);
      if (!parsed.success) continue;
      const normalizedName = parsed.data.name.toLocaleLowerCase();
      const id = `custom:${file.id}`;
      if (ids.has(id) || names.has(normalizedName)) continue;
      const entries = Object.entries(parsed.data.colors);
      if (entries.length !== expected.size || entries.some(([key, value]) => !expected.has(key) || !supportsColor(value))) continue;
      const palette = Object.fromEntries(entries) as ColorPalette;
      names.add(normalizedName);
      ids.add(id);
      themes.push(createChoice(id, parsed.data.name, palette, false));
    } catch {
      // Invalid user-authored theme files are deliberately omitted from the picker.
    }
  }
  return themes.sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }));
}

export function colorKeysFromPalette(palette: ColorPalette): string[] {
  return Object.keys(palette);
}

export function applyThemePalette(document: Document, palette: ColorPalette, colorScheme: 'dark' | 'light'): void {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(palette)) root.style.setProperty(name, value);
  root.style.colorScheme = colorScheme;
}
