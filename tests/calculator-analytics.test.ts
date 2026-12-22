import { describe, expect, it } from 'vitest';
import { formatExpected, formatProbability } from '../src/domain/calculator/analytics';

describe('calculator analytics formatting', () => {
  it('formats percentages with at most two decimals and no trailing zeroes', () => {
    expect(formatProbability(0.25)).toBe('25%');
    expect(formatProbability(0.255)).toBe('25.5%');
    expect(formatProbability(0.2537)).toBe('25.37%');
    expect(formatProbability(0)).toBe('0%');
  });

  it('uses the small nonzero probability marker', () => {
    expect(formatProbability(0.0000001)).toBe('<0.01%');
  });

  it('formats expected values compactly', () => {
    expect(formatExpected(3)).toBe('3');
    expect(formatExpected(3.5)).toBe('3.5');
    expect(formatExpected(3.57)).toBe('3.57');
  });
});
