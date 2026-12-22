import { describe, expect, it } from 'vitest';
import { formatProbability } from '../src/domain/calculator/analytics';
import { calculateDiceComparisonProbability, faceMatchProbability, probabilityAtLeast } from '../src/domain/dice/comparison';

describe('inline dice probability toy math', () => {
  it('calculates at least one 5+ on four d6', () => {
    const probability = calculateDiceComparisonProbability(4, 1, '>=', 5);
    expect(probability).toBeCloseTo(1 - (4 / 6) ** 4, 12);
    expect(formatProbability(probability)).toBe('80.25%');
  });

  it('maps each comparison operator to the matching d6 outcomes', () => {
    expect(faceMatchProbability('=', 5)).toBeCloseTo(1 / 6);
    expect(faceMatchProbability('>', 5)).toBeCloseTo(1 / 6);
    expect(faceMatchProbability('>=', 5)).toBeCloseTo(2 / 6);
    expect(faceMatchProbability('<', 5)).toBeCloseTo(4 / 6);
    expect(faceMatchProbability('<=', 5)).toBeCloseTo(5 / 6);
  });

  it('handles zero and one required successes without enumerating outcomes', () => {
    expect(probabilityAtLeast(4, 0, 1 / 6)).toBe(1);
    expect(probabilityAtLeast(4, 5, 1 / 6)).toBe(0);
    expect(probabilityAtLeast(1, 1, 1)).toBe(1);
    expect(probabilityAtLeast(1, 1, 0)).toBe(0);
  });
});
