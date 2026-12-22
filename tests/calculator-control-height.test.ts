import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const wide = readFileSync('src/app/calculator-large-screen.css', 'utf8');
const controls = readFileSync('src/app/calculator-form-controls.css', 'utf8');
const geometry = readFileSync('src/app/calculator-geometry.css', 'utf8');

describe('shared calculator control height', () => {
  it('interpolates from the reference A/WS height to the measured fullscreen Severe height', () => {
    const match = /--calculator-control-height: clamp\(([\d.]+)px, calc\(([\d.]+)px \+ ([\d.]+)vw\), ([\d.]+)px\)/.exec(wide);
    expect(match).not.toBeNull();
    const [, min, intercept, slope, max] = match!.map(Number);
    const height = (width: number) => Math.min(max!, Math.max(min!, intercept! + slope! * width / 100));
    expect(height(1420)).toBeCloseTo(31.04, 5);
    expect(height(1990)).toBeCloseTo(34.04, 5);
    expect(height(2560)).toBeCloseTo(37.04, 5);
    expect(height(3200)).toBeCloseTo(37.04, 5);
    expect(height(1903) - height(1902)).toBeLessThan(0.01);
  });

  it('shares the height across role controls without a padding-inflated Lethal row', () => {
    expect(wide).toContain('--calculator-profile-search-size: var(--calculator-control-height);');
    expect(wide).toContain('--calculator-section-action-size: var(--calculator-control-height);');
    expect(geometry).toContain('--calculator-section-action-size: var(--calculator-control-height);');
    expect(controls).toContain('.calculator-form-stack .calculator-rule-button-groups .calculator-rule-state-button,');
    expect(controls).toContain('.calculator-form-stack .calculator-rule-button-groups .calculator-rule-control-tile {\n  height: var(--calculator-control-height);');
    expect(controls).toContain('.calculator-rule-control-tile .calculator-field.calculator-lethal-stat { height: 100%; min-height: 0; }');
    expect(wide).not.toContain('.calculator-rules--buttons .calculator-rule-state-button { height: auto;');
  });

  it('matches DMG cell width to A/WS in every regime and derives the containing group width', () => {
    for (const css of [geometry, wide]) {
      expect(css).toContain('--calculator-damage-subcell-width: var(--calculator-stat-cell-width);');
      expect(css).toContain('--calculator-damage-group-width: calc(2 * var(--calculator-damage-subcell-width) + var(--calculator-damage-divider-width) + 8px);');
    }
    expect(wide).not.toContain('--calculator-damage-subcell-width: 37.04px;');
  });

  it('uses the normal profile row gap for wrapped rule lines and centers Reduce on one grid row', () => {
    expect(controls).toContain('row-gap: var(--calculator-profile-row-gap);');
    expect(controls).toContain('.calculator-form-stack .calculator-field.calculator-rule-mode-stat { grid-template-rows: minmax(0, 1fr); }');
    expect(controls).toContain('.calculator-rule-mode-stat > .calculator-toggle-field-label { height: 100%; min-height: 0; align-self: stretch; display: flex; align-items: center; line-height: 1; }');
  });

  it('keeps the profile swap control square as the shared height grows', () => {
    expect(controls).toContain('.calculator-profile-search-row .calculator-swap-sides-button { width: var(--calculator-control-height); height: var(--calculator-control-height); }');
  });
});
