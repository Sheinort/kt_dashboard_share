import { describe, expect, it } from 'vitest';
import { filledRuleWidths } from '../src/app/calculator-rule-row-fill';

describe('conditional rule row fill', () => {
  it('shares a small remainder equally, not proportionally', () => {
    expect(filledRuleWidths([100, 150], 280, 6)).toEqual([112, 162]);
  });
  it('keeps a sparse row compact', () => {
    expect(filledRuleWidths([60, 70], 280, 6)).toEqual([60, 70]);
  });
  it('fills each near-full wrapped row but not its sparse last row', () => {
    expect(filledRuleWidths([100, 150, 90], 280, 6)).toEqual([112, 162, 90]);
  });
  it('includes the 60 percent boundary and excludes the width below it', () => {
    expect(filledRuleWidths([60], 100, 6)).toEqual([100]);
    expect(filledRuleWidths([59], 100, 6)).toEqual([59]);
  });
  it('fills the target protection row and a three-button common row', () => {
    const target = filledRuleWidths([115, 115, 115], 545, 6);
    expect(target.reduce((sum, width) => sum + width, 12)).toBeCloseTo(545);
    expect(target[0]).toBeCloseTo(target[1]!);
    const common = filledRuleWidths([73, 63, 57], 273, 6);
    expect(common.reduce((sum, width) => sum + width, 12)).toBeCloseTo(273);
    expect(common[0]! - 73).toBeCloseTo(common[1]! - 63);
  });
  it('handles empty input, exact fits and oversized controls without shrinking', () => {
    expect(filledRuleWidths([], 100, 6)).toEqual([]);
    expect(filledRuleWidths([47, 47], 100, 6)).toEqual([47, 47]);
    expect(filledRuleWidths([120], 100, 6)).toEqual([120]);
  });
});
