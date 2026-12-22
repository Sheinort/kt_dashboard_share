import { describe, expect, it } from 'vitest';
import { groupRuleRows, nextRuleInRow, packRuleRows, ruleTileSize } from '../src/app/calculator-rule-grid';
import { CALCULATOR_RULE_OPTIONS } from '../src/domain/calculator/rule-options';

describe('special rule tile packing', () => {
  it('orders Core with Severe, Rending, Punishing first and treats available Blaze as Special', () => {
    const rules = ['guidance','punishing','severe','lethalThreshold','rending','brutal','shock','sanctifiersBlaze','puritySeals'].map(id => ({ id }));
    const groups = groupRuleRows(rules, new Set());
    expect(groups.map(g => g.category)).toEqual(['Core','Common','Special']);
    expect(groups[0]!.rows.flat().map(r => r.id)).toEqual(['severe','rending','punishing','lethalThreshold','brutal','shock']);
    expect(groups[0]!.rows.find(row => row.some(rule => rule.id === 'lethalThreshold'))).toEqual([{ id: 'lethalThreshold' }]);
    expect(groups[1]!.rows.flat().map(r => r.id)).toEqual(['guidance','puritySeals']);
    expect(groups[2]!.rows.flat().map(r => r.id)).toEqual(['sanctifiersBlaze']);
  });
  it('groups available Core rules before one block of unavailable Special rules regardless of tile size', () => {
    const rules = ['saveParry', 'saturate', 'ignoreFirstNormalDamage', 'brutal', 'plusOneFirstStrikeDamage', 'parryFirst'].map(id => ({ id }));
    const unavailable = new Set(['saturate', 'saveParry', 'plusOneFirstStrikeDamage']);
    const groups = groupRuleRows(rules, unavailable);
    expect(groups.map(group => group.category)).toEqual(['Core', 'Common', 'Special']);
    expect(groups[0]!.rows.flat().map(rule => rule.id)).toEqual(['brutal']);
    // Common rules retain their catalog/input order instead of being size-sorted.
    expect(groups[1]!.rows.flat().map(rule => rule.id)).toEqual(['ignoreFirstNormalDamage', 'parryFirst']);
    expect(groups[2]!.rows.flat().map(rule => rule.id)).toEqual(['saveParry', 'saturate', 'plusOneFirstStrikeDamage']);
    expect(groupRuleRows(rules, new Set()).map(group => group.category)).toEqual(['Core', 'Common']);
    expect(groupRuleRows(rules, new Set(rules.map(rule => rule.id))).map(group => group.category)).toEqual(['Special']);
    expect(groupRuleRows([], unavailable)).toEqual([]);
  });
  it('classifies every catalog rule and keeps short, medium, and long examples in their assigned sizes', () => {
    expect(['guidance', 'shock', 'brutal', 'rending', 'lethalThreshold', 'puritySeals'].map(ruleTileSize)).toEqual(['small', 'small', 'small', 'small', 'large', 'small']);
    expect(['fightFirst', 'parryFirst'].map(ruleTileSize)).toEqual(['medium', 'medium']);
    expect(ruleTileSize('ignoreFirstNormalDamage')).toBe('medium');
    expect(ruleTileSize('unknown')).toBe('large');
    expect(CALCULATOR_RULE_OPTIONS.every(rule => ['small', 'medium', 'large'].includes(ruleTileSize(rule.id)))).toBe(true);
  });

  it('packs mixed tile sizes densely without changing semantic order', () => {
    const input = ['ignoreFirstNormalDamage', 'fightFirst', 'shock', 'brutal', 'rending', 'severe', 'parryFirst', 'saveParry', 'punishing'].map(id => ({ id }));
    const rows = packRuleRows(input);
    expect(rows.map(row => row.map(rule => rule.id))).toEqual([
      ['ignoreFirstNormalDamage', 'fightFirst'], ['shock', 'brutal', 'rending'],
      ['severe', 'parryFirst'], ['saveParry', 'punishing'],
    ]);
    expect(rows.flat().map(rule => rule.id)).toEqual(input.map(rule => rule.id));
    expect(packRuleRows([{ id: 'brutal' }, { id: 'fightFirst' }])).toEqual([[{ id: 'brutal' }, { id: 'fightFirst' }]]);
  });

  it('never loses or duplicates rules when the filtered subset changes', () => {
    const ids = [...new Set(CALCULATOR_RULE_OPTIONS.map(rule => rule.id))];
    for (let mask = 0; mask < 256; mask++) {
      const input = ids.filter((_, i) => (mask & (1 << (i % 8))) !== 0).map(id => ({ id }));
      const rows = packRuleRows(input);
      expect(rows.flat().map(rule => rule.id)).toEqual(input.map(rule => rule.id));
      const widths = rows.map(row => row.reduce((sum, rule) => sum + (ruleTileSize(rule.id) === 'small' ? 1 / 3 : ruleTileSize(rule.id) === 'medium' ? 1 / 2 : 1), 0));
      expect(widths.every(width => width <= 1 + Number.EPSILON)).toBe(true);
    }
  });

  it('moves to the nearest center in adjacent mixed-width rows and clamps at boundaries', () => {
    const rows = [['shock', 'brutal', 'rending'], ['fightFirst', 'parryFirst'], ['ignoreFirstNormalDamage']].map(row => row.map(id => ({ id })));
    const centers: Record<string, number> = { shock: 50, brutal: 150, rending: 250, fightFirst: 75, parryFirst: 225, ignoreFirstNormalDamage: 150 };
    const center = (id: string) => centers[id]!;
    expect(nextRuleInRow(rows, 'rending', 1, center)).toBe('parryFirst');
    expect(nextRuleInRow(rows, 'brutal', 1, center)).toBe('fightFirst');
    expect(nextRuleInRow(rows, 'parryFirst', -1, center)).toBe('rending');
    expect(nextRuleInRow(rows, 'shock', -1, center)).toBe('shock');
    expect(nextRuleInRow(rows, 'ignoreFirstNormalDamage', 1, center)).toBe('ignoreFirstNormalDamage');
  });
});
