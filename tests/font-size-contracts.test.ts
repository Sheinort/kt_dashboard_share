import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const calculatorTypography = readFileSync('src/app/calculator-typography.css', 'utf8');
const calculatorEntry = readFileSync('src/calculator-main.tsx', 'utf8');
const calculatorLargeScreen = readFileSync('src/app/calculator-large-screen.css', 'utf8');
const baseStyles = readFileSync('src/app/base.css', 'utf8');
const settingsStyles = readFileSync('src/app/settings.css', 'utf8');
const helpStyles = readFileSync('src/app/guided-help.css', 'utf8');
const visualRoles = readFileSync('src/app/ui-style-config.css', 'utf8');

describe('scoped font-size proposal', () => {
  it('loads calculator typography after wide-layout reference overrides without changing geometry', () => {
    expect(calculatorEntry.indexOf("import './app/calculator-large-screen.css';"))
      .toBeLessThan(calculatorEntry.indexOf("import './app/calculator-typography.css';"));
    expect(calculatorTypography).toContain('@container calculator-attack-inputs (min-width: 560px)');
    expect(calculatorTypography).toContain('@media (width > 1420px)');
    expect(calculatorTypography).toContain('font-size: 11.8px;');
    expect(calculatorTypography).toContain('font-size: 13.8px;');
    expect(calculatorTypography).toContain('font-size: 12.4px;');
    expect(calculatorTypography).toContain('font-size: 12.8px;');
    expect(calculatorLargeScreen).toContain('@container calculator-attack-inputs (min-width: 1140px)');

    // This file owns typography only; geometry and the 1140px paired-form fit
    // contract stay in their existing owners until rendered evidence says otherwise.
    expect(calculatorTypography).not.toMatch(/^\s*(?:width|height|min-width|max-width|padding|margin|gap|grid-template-columns|grid-template-rows|overflow)\s*:/m);
  });

  it('lifts stat, profile and control text while preserving use-count and menu-option exceptions', () => {
    expect(calculatorTypography).toContain('.calculator-form-stack .calculator-field.calculator-compact-stat');
    expect(calculatorTypography).toContain('.calculator-form-stack .calculator-profile-combobox > input');
    expect(calculatorTypography).toContain('.calculator-form-stack .calculator-compact-stat .calculator-number-control > input');
    expect(calculatorTypography).toContain('.calculator-form-stack .calculator-damage-control > .calculator-value-combobox > input');
    expect(calculatorTypography).toContain('.calculator-form-stack .calculator-field.calculator-mode-stat .calculator-value-combobox > input');
    expect(calculatorTypography).toContain('.calculator-form-stack .calculator-toggle-field-label');
    expect(calculatorTypography).toContain('.calculator-form-stack .calculator-cov-mode-stat .calculator-toggle-field-label');
    expect(calculatorTypography).toContain('.calculator-form-stack .calculator-state-button');
    expect(calculatorTypography).toContain('.calculator-rule-menu .calculator-rule-tile');
    expect(calculatorTypography).toContain('.calculator-profile-option-stats');
    expect(calculatorTypography).toContain('.calculator-profile-option-modifiers');
    expect(calculatorTypography).toContain('.calculator-dice-line .calculator-value-combobox > input');
    expect(calculatorTypography).toContain('.calculator-workspace .calculator-dice-line select');
    expect(calculatorTypography).toContain('font-size: 13.8px;');

    expect(calculatorTypography).not.toContain('.calculator-use-count');
    expect(calculatorTypography).not.toContain('.calculator-value-option');
    expect(calculatorTypography).toContain('font-size: clamp(11px, calc(4.88px + 1.09cqi), 12.6px);');
    expect(calculatorTypography).toContain('font-size: clamp(13px, calc(6.88px + 1.09cqi), 14.4px);');
    expect(calculatorTypography).toContain('font-size: clamp(12px, calc(8.94px + .55cqi), 12.6px);');
    expect(calculatorTypography).toContain('font-size: clamp(12px, calc(5.88px + 1.09cqi), 13.5px);');
  });

  it('raises compact result captions, table headings and values without scaling main result numbers', () => {
    expect(calculatorTypography).toContain('.calculator-results .calculator-health-chart-heading--compact h5');
    expect(calculatorTypography).toContain('.calculator-results .calculator-health-probability > span:last-child');
    expect(calculatorTypography).toContain('.calculator-results .calculator-fight-section-table thead th');
    expect(calculatorTypography).toContain('.calculator-results .calculator-fight-section-table tbody th');
    expect(calculatorTypography).toContain('.calculator-results .calculator-fight-section-table tbody td');
    expect(calculatorTypography).not.toContain('.calculator-result-bar-label');
    expect(calculatorTypography).not.toContain('.calculator-result-number');
  });

  it('scopes larger reading sizes to calculator rename dialogs, Settings, Help and shared tooltips', () => {
    expect(baseStyles).toContain('background: var(--ui-control-fill); color: var(--ui-text); font-size: 13px; }');
    expect(baseStyles).toContain('font: inherit; font-size: 12px; }');
    expect(settingsStyles).toContain('color: var(--ui-text); font-size: 13px; line-height: 1.4;');
    expect(settingsStyles).toContain('color: var(--ui-text); font-size: 12px; line-height: 1.4; overflow-wrap: anywhere;');
    expect(settingsStyles).toContain('.settings-load-error button { flex: 0 0 auto; min-height: 28px;');
    expect(helpStyles).toContain('font-size: 13px;');
    expect(helpStyles).toContain('font-size: 12px;');
    expect(visualRoles).toContain('background: var(--c38); color: var(--ui-text); font-size: 12px;');
  });
});
