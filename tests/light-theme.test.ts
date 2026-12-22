import { describe, expect, it } from 'vitest';
import { inferColorScheme, makeBuiltInThemes, makeLightPalette, makeOrangePalette } from '../src/app/settings/theme-catalog';
import darkPalette from '../src-tauri/src/theme-template.json';

const lightPalette = makeLightPalette(darkPalette.colors);
const orangePalette = makeOrangePalette(darkPalette.colors);

type Rgba = [number, number, number, number];

function color(value: string): Rgba {
  if (value === 'transparent') return [0, 0, 0, 0];
  const hex = /^#([\da-f]{3,8})$/i.exec(value);
  if (hex) {
    const digits = hex[1]!;
    if (digits.length === 3 || digits.length === 4) {
      const channels = [...digits].map((digit) => Number.parseInt(digit + digit, 16));
      return [channels[0]!, channels[1]!, channels[2]!, channels[3] === undefined ? 1 : channels[3]! / 255];
    }
    if (digits.length === 6 || digits.length === 8) {
      return [
        Number.parseInt(digits.slice(0, 2), 16),
        Number.parseInt(digits.slice(2, 4), 16),
        Number.parseInt(digits.slice(4, 6), 16),
        digits.length === 8 ? Number.parseInt(digits.slice(6, 8), 16) / 255 : 1,
      ];
    }
  }
  const rgb = /^rgba?\((.+)\)$/i.exec(value);
  if (!rgb) throw new Error(`Test does not understand color: ${value}`);
  const parts = rgb[1]!.replaceAll('/', ',').split(/[\s,]+/).filter(Boolean);
  const channel = (part: string) => part.endsWith('%') ? Number.parseFloat(part) * 2.55 : Number.parseFloat(part);
  return [channel(parts[0]!), channel(parts[1]!), channel(parts[2]!), parts[3] === undefined ? 1 : Number.parseFloat(parts[3]!)];
}

function composite(foreground: Rgba, background: Rgba): Rgba {
  const alpha = foreground[3] + background[3] * (1 - foreground[3]);
  if (alpha === 0) return [0, 0, 0, 0];
  return [0, 1, 2].map((index) => (foreground[index]! * foreground[3] + background[index]! * background[3] * (1 - foreground[3])) / alpha).concat(alpha) as Rgba;
}

function luminance([red, green, blue]: Rgba): number {
  const linear = [red, green, blue].map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

function contrast(foreground: string, background: string): number {
  const backdrop = color(background);
  const foregroundColor = composite(color(foreground), backdrop);
  const backgroundColor = composite(backdrop, [255, 255, 255, 1]);
  const [lighter, darker] = [luminance(foregroundColor), luminance(backgroundColor)].sort((a, b) => b - a);
  return (lighter! + 0.05) / (darker! + 0.05);
}

function expectReadable(text: string, background: string, palette: Record<string, string> = lightPalette): void {
  expect(contrast(palette[text]!, palette[background]!)).toBeGreaterThanOrEqual(4.5);
}

describe('built-in theme palettes', () => {
  it('maps the complete existing palette without adding, dropping, or renaming keys', () => {
    expect(Object.keys(lightPalette)).toEqual(Object.keys(darkPalette.colors));
    expect(Object.keys(lightPalette)).toHaveLength(194);
    expect(lightPalette['--c0']).toBe('transparent');
    expect(lightPalette['--native-dashboard']).toBe(lightPalette['--c157']);
    expect(lightPalette['--native-calculator']).toBe(lightPalette['--c89']);
  });

  it('uses near-white application canvases and gently separated white controls/panels', () => {
    for (const key of ['--c13', '--c89', '--c157', '--native-dashboard', '--native-calculator']) {
      expect(luminance(color(lightPalette[key]!))).toBeGreaterThan(0.9);
    }
    expect(luminance(color(lightPalette['--ui-control-fill']!))).toBeGreaterThan(0.98);
    expect(luminance(color(lightPalette['--c51']!))).toBeLessThan(luminance(color(lightPalette['--ui-control-fill']!)));
    expect(luminance(color(lightPalette['--c51']!))).toBeGreaterThan(0.88);

    // This token paints the whole calculator layout. Preserve a pale translucent
    // wash, not the original near-black overlay that made the canvas gray.
    const calculatorCanvas = composite(color(lightPalette['--c73']!), color(lightPalette['--c89']!));
    expect(calculatorCanvas.slice(0, 3).every((channel) => channel >= 235)).toBe(true);
    expect(Math.max(...calculatorCanvas.slice(0, 3)) - Math.min(...calculatorCanvas.slice(0, 3))).toBeLessThan(18);
  });

  it('keeps normal, muted, off, and disabled copy readable on the surfaces that use it', () => {
    expectReadable('--ui-text', '--c13');
    expectReadable('--ui-text-secondary', '--c13');
    expectReadable('--ui-text-label', '--ui-control-fill');
    expectReadable('--ui-text-disabled', '--ui-control-off');
    expectReadable('--ui-text-off', '--ui-control-off');
    expectReadable('--c33', '--c89');
    expectReadable('--c53', '--ui-control-fill');
    expectReadable('--c57', '--c51');
    expectReadable('--c76', '--ui-control-fill');
    expectReadable('--c78', '--c38');
    expectReadable('--c79', '--c51');
    expectReadable('--c86', '--c41');
    expectReadable('--c9', '--c13');
    expectReadable('--c11', '--c13');
    expectReadable('--c98', '--c51');
    expectReadable('--c103', '--c51');
    expectReadable('--c109', '--c157');
    expectReadable('--c112', '--c114');
    expectReadable('--c135', '--c157');
    expectReadable('--c144', '--c152');
    expectReadable('--c147', '--c157');
    expectReadable('--c148', '--c157');
    expectReadable('--c153', '--c152');
    expectReadable('--c158', '--c157');
    expectReadable('--c159', '--c157');
    expectReadable('--c160', '--c157');
    expectReadable('--c28', '--c89');
    expectReadable('--c49', '--c51');
    expectReadable('--c68', '--c89');
    expectReadable('--c74', '--c51');
    expectReadable('--c87', '--ui-control-fill');
    expectReadable('--c88', '--ui-control-fill');
    expectReadable('--c92', '--c152');
  });

  it('brightens the Light Help close fill while keeping its dark X readable', () => {
    const red = color(lightPalette['--c92']!);
    const surface = color(lightPalette['--ui-control-fill']!);
    const mixed: Rgba = [
      red[0] * 0.65 + surface[0] * 0.35,
      red[1] * 0.65 + surface[1] * 0.35,
      red[2] * 0.65 + surface[2] * 0.35,
      1,
    ];
    expect(luminance(mixed)).toBeGreaterThan(luminance(red));
    expect(contrast(lightPalette['--ui-text']!, `rgb(${mixed[0]}, ${mixed[1]}, ${mixed[2]})`)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps foreground contrast over selected states and result-meter fills/tracks', () => {
    for (const background of ['--c1', '--c2', '--c3', '--c4', '--c12', '--c30', '--c35', '--c37', '--c40', '--c43', '--c48', '--c54', '--c75', '--c81', '--c84', '--c127', '--c128', '--c129', '--c162']) {
      expectReadable('--c7', background);
    }
    expectReadable('--c7', '--ui-bar-start');
    expectReadable('--c7', '--ui-bar-end');
    expectReadable('--c7', '--ui-control-off');
    expectReadable('--c48', '--c49'); // Selected-toggle glyph against the dark knob surface.
    expectReadable('--c13', '--c92'); // Settings error badge foreground against its semantic error fill.
    expect(contrast(lightPalette['--c47']!, lightPalette['--c45']!)).toBeGreaterThanOrEqual(4.5);

    const page = color(lightPalette['--c13']!);
    for (const background of ['--c119', '--c122', '--c123', '--c126']) {
      const composited = composite(color(lightPalette[background]!), page);
      expect(contrast(lightPalette['--c7']!, `rgb(${composited[0]}, ${composited[1]}, ${composited[2]})`)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('preserves distinct Shoot/Fight colors, visible selection, and restrained teal probability accents', () => {
    expect(lightPalette['--ui-mode-shoot-tile']).not.toBe(lightPalette['--ui-mode-fight-tile']);
    expect(lightPalette['--ui-mode-shoot-border']).not.toBe(lightPalette['--ui-mode-fight-border']);
    const shoot = color(lightPalette['--ui-mode-shoot-tile']!);
    const fight = color(lightPalette['--ui-mode-fight-tile']!);
    expect(shoot[2]).toBeGreaterThan(shoot[0]!);
    expect(fight[0]).toBeGreaterThan(fight[2]!);
    expect(lightPalette['--ui-rule-selected']).not.toBe(lightPalette['--ui-rule-tile']);
    expect(lightPalette['--ui-rule-selected-border']).not.toBe(lightPalette['--ui-border']);
    expect(lightPalette['--c74']).toMatch(/^#/);
    expect(lightPalette['--c74']).not.toBe(lightPalette['--c8']);
    expect(lightPalette['--ui-bar-start']).not.toBe(lightPalette['--ui-bar-end']);
  });

  it('keeps meaningful alpha on shadows and translucency while removing heavy text blur and mint glows', () => {
    expect(color(lightPalette['--c0']!)[3]).toBe(0);
    expect(color(lightPalette['--c18']!)[3]).toBeCloseTo(0.4);
    expect(color(lightPalette['--c39']!)[3]).toBeCloseTo(0.32);
    expect(color(lightPalette['--c90']!)[3]).toBeCloseTo(0.45);
    expect(color(lightPalette['--c161']!)[3]).toBeCloseTo(0.6);
    expect(color(lightPalette['--c163']!)[3]).toBeCloseTo(0.53);
    expect(color(lightPalette['--c73']!)[3]).toBeGreaterThan(0);
    expect(color(lightPalette['--c73']!)[3]).toBeLessThan(1);
    expect(color(lightPalette['--c95']!)[3]).toBe(0);
    expect(color(lightPalette['--c99']!)[3]).toBeLessThanOrEqual(0.15);
    expect(color(lightPalette['--c101']!)[3]).toBeLessThanOrEqual(0.2);
  });

  it('creates the Kill Team Orange preset with neutral near-black surfaces and orange emphasis', () => {
    expect(Object.keys(orangePalette)).toEqual(Object.keys(darkPalette.colors));
    expect(orangePalette['--c13']).toBe('#080808');
    expect(orangePalette['--c89']).toBe('#090909');
    expect(orangePalette['--c157']).toBe('#101010');
    expect(orangePalette['--native-dashboard']).toBe('#101010');
    expect(orangePalette['--native-calculator']).toBe('#090909');
    expect(orangePalette['--c51']).toBe('#111111');
    expect(orangePalette['--ui-text']).toBe('#ffffff');
    expect(orangePalette['--c14']).toBe('#ff780f');
    expect(orangePalette['--ui-focus']).toBe('#ff8b2e');
    expect(inferColorScheme(orangePalette)).toBe('dark');

    for (const background of ['--c13', '--c51', '--c89', '--c157', '--ui-control-fill', '--c38', '--c152']) {
      expectReadable('--ui-text', background, orangePalette);
    }
    for (const background of ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c30', '--c35', '--c37', '--c40', '--c43', '--c48', '--c54', '--c75', '--c81', '--c84']) {
      expectReadable('--c7', background, orangePalette);
    }
  });

  it('orders preview swatches from broad canvases to sparse accent details', () => {
    const orangeTheme = makeBuiltInThemes(darkPalette.colors).find((theme) => theme.id === 'kill-team-orange');
    expect(orangeTheme).toMatchObject({ name: 'Kill Team Orange', builtIn: true });
    expect(orangeTheme?.preview).toEqual([
      orangePalette['--c13'], orangePalette['--c89'], orangePalette['--c51'],
      orangePalette['--ui-control-fill'], orangePalette['--ui-text'], orangePalette['--c14'],
    ]);
  });

  it('does not mutate or change the supplied Dark palette', () => {
    const original = structuredClone(darkPalette.colors);
    expect(makeLightPalette(darkPalette.colors)).not.toEqual(darkPalette.colors);
    expect(makeOrangePalette(darkPalette.colors)).not.toEqual(darkPalette.colors);
    const themes = makeBuiltInThemes(darkPalette.colors);
    expect(JSON.stringify(themes[0]?.palette)).toBe(JSON.stringify(darkPalette.colors));
    expect(themes.map(({ id }) => id)).toEqual(['dark', 'light', 'kill-team-orange']);
    expect(darkPalette.colors).toEqual(original);
    expect(darkPalette.colors['--c13']).toBe('#05090b');
    expect(darkPalette.colors['--c89']).toBe('#080d11');
    expect(darkPalette.colors['--ui-bar-start']).toBe('#226759');
  });
});
