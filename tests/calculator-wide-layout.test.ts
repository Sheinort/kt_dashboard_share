import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const wideLayoutCss = readFileSync('src/app/calculator-large-screen.css', 'utf8');

describe('wide calculator layout source contract', () => {
  it('preserves reference fonts, grows side tracks, and keeps the paired form centered and bounded', () => {
    expect(wideLayoutCss).toContain('@media (width > 1420px)');
    expect(wideLayoutCss).toContain('--calculator-large-unit: 1px;');
    expect(wideLayoutCss).toContain('grid-template-columns: minmax(0, 1fr) var(--calculator-results-track);');
    expect(wideLayoutCss).toContain('--calculator-tabs-track: clamp(250px,');
    expect(wideLayoutCss).toContain('--calculator-results-track: clamp(434.52px,');
    expect(wideLayoutCss).toContain('width: min(100%, 574.27px);\n      margin-inline: auto;');
  });

  it('scales both side tracks by the control-height ratio with bounded endpoints', () => {
    for (const [name, start] of [['tabs', 250], ['results', 434.52]] as const) {
      const match = new RegExp(`--calculator-${name}-track: clamp\\(([\\d.]+)px, calc\\(([\\d.]+)px \\+ ([\\d.]+)vw\\), ([\\d.]+)px\\)`).exec(wideLayoutCss);
      expect(match).not.toBeNull();
      const [min, intercept, slope, max] = match!.slice(1).map(Number);
      const width = (viewport: number) => Math.max(min!, Math.min(max!, intercept! + slope! * viewport / 100));
      expect(width(1420)).toBeCloseTo(start, 4);
      expect(width(2560)).toBeCloseTo(start * 37.04 / 31.04, 4);
      expect(width(1990)).toBeCloseTo(start * 34.04 / 31.04, 4);
      expect(width(3200)).toBeCloseTo(width(2560), 4);
    }
  });

  it('fills both equal profile widths instead of centering unequal intrinsic tracks', () => {
    expect(wideLayoutCss).not.toContain('justify-content: center;');
    // Intrinsic max-content minimums let the mode fields widen the Shooter grid
    // past its 545px panel and drag full-span search/reroll/rule rows with them.
    expect(wideLayoutCss).toContain('grid-template-columns: 42.47px 42.47px var(--calculator-damage-group-width) 42.47px repeat(2, minmax(0, 1fr));');
    expect(wideLayoutCss).not.toContain('repeat(2, minmax(max-content, 1fr))');
    expect(wideLayoutCss).toContain('grid-template-columns: 42.47px 42.47px 64.07px 100px minmax(max-content, 1fr) 153px;');
    expect(wideLayoutCss).toContain('grid-template-columns: 42.47px 42.47px 42.47px var(--calculator-damage-group-width) 153px minmax(132px, 1fr);');
    expect(wideLayoutCss).toContain('& .calculator-target-options-row > .calculator-cov-mode-stat {\n        width: 100%;\n        min-width: 0;');
  });

  it('uses one container-fit threshold for the synchronized Shoot/Fight rows', () => {
    const damageWidth = 2 * 42.47 + 12.8 + 8;
    const fightRowWidth = 3 * 42.47 + damageWidth + 153 + 132 + 5 * 7;
    const requiredBothProfiles = fightRowWidth * 2 + 28;
    const profileAtThreshold = (1140 - 28) / 2;

    expect(fightRowWidth).toBeCloseTo(553.15);
    expect(requiredBothProfiles).toBeCloseTo(1134.3);
    expect(profileAtThreshold).toBe(556);
    expect(profileAtThreshold - fightRowWidth).toBeCloseTo(2.85);
    expect(wideLayoutCss).toContain('@container calculator-attack-inputs (min-width: 1140px)');
    expect(wideLayoutCss).toContain('& .calculator-form-stack {\n        width: min(100%, 1140px);\n        margin-inline: auto;\n      }');
    expect(wideLayoutCss).toContain('& .calculator-shoot-columns .calculator-profile-panel {\n        display: grid;\n        grid-template-rows: auto auto auto auto;\n        /* Fill the equal-width profile panels, not unequal intrinsic row widths.\n           Centering fixed tracks inset Shooter farther than Target and detached\n           both profile edges from the toolbar and central divider. */\n        justify-content: stretch;');
    expect(wideLayoutCss).toContain('& .calculator-shooter-mode-row > :nth-child(1) { grid-row: 3; grid-column: 5; }');
    expect(wideLayoutCss).toContain('& .calculator-target-profile-panel:has(> .calculator-target-defense-row--without-health) {\n        grid-template-columns: 42.47px 64.07px 100px minmax(max-content, 1fr) 153px;\n      }');
    expect(wideLayoutCss).toContain('& .calculator-target-defense-row--without-health + .calculator-target-options-row > :first-child { grid-row: 3; grid-column: 4; }');
    expect(wideLayoutCss).toContain('& .calculator-target-defense-row--without-health + .calculator-target-options-row > :last-child { grid-row: 3; grid-column: 5; }');
    expect(wideLayoutCss).toContain('& .calculator-target-options-row > :last-child { grid-row: 3; grid-column: 6; }');
    expect(wideLayoutCss).toContain('& .calculator-fight-strategy-row { grid-row: 3; grid-column: 6; }');
    expect(wideLayoutCss).toContain('& .calculator-shooter-reroll-row,\n      & .calculator-target-reroll-row { grid-row: 4; grid-column: 1 / -1; justify-self: start; width: calc((100% - 7px) / 2); margin-top: 11px; }');
    expect(wideLayoutCss).toContain('& .calculator-shoot-columns .calculator-rules { grid-row: 4; grid-column: 1 / -1; justify-self: end; width: calc((100% - 7px) / 2); margin-top: 11px; }');
    expect(wideLayoutCss).toContain('& .calculator-fight-settings-primary > .calculator-reroll-field { grid-row: 4; grid-column: 1 / 5; margin-top: 11px; }');
    expect(wideLayoutCss).toContain('& .calculator-fight-profile-panel:has(> .calculator-rules[data-rule-presentation="buttons"]) > .calculator-fight-settings > .calculator-fight-settings-primary > .calculator-reroll-field { grid-row: 4; grid-column: 1 / -1; }');
    expect(wideLayoutCss).toContain('& .calculator-fight-profile-panel > .calculator-rules { grid-row: 4; grid-column: 5 / -1; margin-top: 11px; }');
    expect(wideLayoutCss).toContain('& .calculator-shooter-primary-row > *,\n      & .calculator-shooter-mode-row > *,\n      & .calculator-target-defense-row > *,\n      & .calculator-target-options-row > *,\n      & .calculator-fight-primary-row > *,\n      & .calculator-fight-strategy-row,\n      & .calculator-fight-settings-reduction > .calculator-rule-mode-stat { align-self: end; }');
  });
});
