import { describe, expect, it } from 'vitest';
import {
  calculateMatchScore, displayMatchDate, matchInputSchema, primaryCategories,
  scoringInputSchema, sortMatchHistory,
} from '../src/domain/match';
import type { MatchInput, StoredMatch } from '../src/domain/match';
import { validateMatchForm } from '../src/domain/match-form';

const match: MatchInput = {
  matchDate: null, yourTeamId: 'sanctifiers', opponentTeamId: 'pathfinders',
  opponentName: null, mapId: 'volkus', critOpId: 'loot', tacOpId: 'retrieval',
  critOpScore: 2, tacOpScore: 6, killOpScore: 5, opponentScore: 15,
  primaryCategory: 'tacOp', notes: '',
};
const form = { ...match, matchDate: '', opponentName: '', critOpScore: '2', tacOpScore: '6', killOpScore: '5', opponentScore: '15' };

describe('Match scoring', () => {
  it('calculates the confirmed 16–15 example', () => {
    expect(calculateMatchScore(match)).toEqual({ primaryScore: 3, yourScore: 16, margin: 1, result: 'WIN' });
  });
  it.each([
    ['critOp', 1, 11], ['tacOp', 3, 13], ['killOp', 2, 12],
  ] as const)('selects %s for the primary bonus', (primaryCategory, primaryScore, yourScore) => {
    expect(calculateMatchScore({ ...match, critOpScore: 2, tacOpScore: 5, killOpScore: 3, primaryCategory }))
      .toMatchObject({ primaryScore, yourScore });
  });
  it.each([0, 1, 2, 3, 4, 5, 6])('rounds primary score %i upward correctly', (score) => {
    const expected = [0, 1, 1, 2, 2, 3, 3];
    for (const primaryCategory of primaryCategories) {
      expect(calculateMatchScore({ ...match, critOpScore: score, tacOpScore: score, killOpScore: score, primaryCategory }).primaryScore)
        .toBe(expected[score]);
    }
  });
  it.each([[15, 'WIN', 1], [16, 'DRAW', 0], [21, 'LOSS', -5]] as const)('derives result against %i', (opponentScore, result, margin) => {
    expect(calculateMatchScore({ ...match, opponentScore })).toMatchObject({ result, margin });
  });
  it('accepts the complete minimum and maximum scores', () => {
    expect(calculateMatchScore({ ...match, critOpScore: 0, tacOpScore: 0, killOpScore: 0, opponentScore: 0 }))
      .toEqual({ primaryScore: 0, yourScore: 0, margin: 0, result: 'DRAW' });
    expect(calculateMatchScore({ ...match, critOpScore: 6, tacOpScore: 6, killOpScore: 6, opponentScore: 0 }))
      .toEqual({ primaryScore: 3, yourScore: 21, margin: 21, result: 'WIN' });
  });
  it.each([-1, 7, 1.5, NaN, Infinity, '2', '', null, undefined])('rejects invalid objective input %s', (invalid) => {
    for (const field of ['critOpScore', 'tacOpScore', 'killOpScore']) {
      expect(scoringInputSchema.safeParse({ ...match, [field]: invalid }).success).toBe(false);
    }
  });
  it.each([-1, 22, 1.5, NaN, Infinity, '15', '', null])('rejects invalid opponent input %s', (opponentScore) => {
    expect(scoringInputSchema.safeParse({ ...match, opponentScore }).success).toBe(false);
  });
  it('rejects unknown primary categories and refuses to calculate invalid inputs', () => {
    expect(scoringInputSchema.safeParse({ ...match, primaryCategory: 'unknown' }).success).toBe(false);
    expect(() => calculateMatchScore({ ...match, tacOpScore: -1 })).toThrow();
  });
});

describe('Match fields and form values', () => {
  it('normalizes optional blank fields without changing notes', () => {
    expect(matchInputSchema.parse({ ...match, matchDate: '', opponentName: ' ', notes: '  first\nsecond  ' }))
      .toMatchObject({ matchDate: null, opponentName: null, notes: '  first\nsecond  ' });
    const { matchDate: _date, opponentName: _name, notes: _notes, ...required } = match;
    expect(matchInputSchema.parse(required)).toMatchObject({ matchDate: null, opponentName: null, notes: '' });
  });
  it.each(['yourTeamId', 'opponentTeamId', 'mapId', 'critOpId', 'tacOpId'])('requires %s', (field) => {
    expect(matchInputSchema.safeParse({ ...match, [field]: ' ' }).success).toBe(false);
    expect(matchInputSchema.safeParse({ ...match, [field]: undefined }).success).toBe(false);
  });
  it('does not prohibit mirror matches', () => {
    expect(matchInputSchema.safeParse({ ...match, opponentTeamId: match.yourTeamId }).success).toBe(true);
  });
  it.each(['2024-02-29', '2026-09-11', '2000-02-29'])('accepts date-only value %s', (matchDate) => {
    expect(matchInputSchema.parse({ ...match, matchDate }).matchDate).toBe(matchDate);
  });
  it.each(['2025-02-29', '1900-02-29', '2026-04-31', '2026-13-01', '2026-9-1', '0000-01-01', '2026-09-11T12:00:00Z', 'yesterday'])('rejects invalid date %s', (matchDate) => {
    expect(matchInputSchema.safeParse({ ...match, matchDate }).success).toBe(false);
  });
  it('parses form strings into numeric scores', () => {
    expect(validateMatchForm(form)).toEqual({ success: true, data: match });
  });
  it.each(['', ' ', '1.5', '-1', '7', '1e0', 'NaN', 'Infinity'])('rejects invalid form objective %s', (tacOpScore) => {
    expect(validateMatchForm({ ...form, tacOpScore })).toMatchObject({ success: false, firstInvalidField: 'tacOpScore' });
  });
  it('keeps blank scores invalid while accepting explicit zero', () => {
    expect(validateMatchForm({ ...form, opponentScore: '' })).toMatchObject({ success: false, firstInvalidField: 'opponentScore' });
    expect(validateMatchForm({ ...form, opponentScore: '0' })).toMatchObject({ success: true, data: { opponentScore: 0 } });
    expect(validateMatchForm({ ...form, opponentScore: '22' })).toMatchObject({ success: false, firstInvalidField: 'opponentScore' });
  });
  it('returns the first invalid field in keyboard order, not schema order', () => {
    const result = validateMatchForm({ ...form, yourTeamId: '', opponentScore: '', critOpScore: '' });
    expect(result).toMatchObject({ success: false, firstInvalidField: 'yourTeamId' });
    if (!result.success) expect(Object.keys(result.errors)).toEqual(['yourTeamId', 'opponentScore', 'critOpScore']);
  });
  it('ignores supplied derived fields so imported totals cannot override calculations', () => {
    const parsed = matchInputSchema.parse({ ...match, yourScore: 99, result: 'LOSS', margin: -10 });
    expect(parsed).not.toHaveProperty('yourScore');
    expect(calculateMatchScore(parsed).yourScore).toBe(16);
  });
});

describe('History dates and sorting', () => {
  function record(id: string, matchDate: string | null, createdAt: string): StoredMatch {
    return { ...match, id, matchDate, createdAt, updatedAt: createdAt };
  }
  it('uses played day or UTC creation day, with stable creation-time and ID ties', () => {
    const records = [
      record('old', '2026-09-01', '2026-09-30T10:00:00Z'),
      record('b', null, '2026-09-10T12:00:00Z'),
      record('new', '2026-09-11', '2026-09-09T10:00:00Z'),
      record('a', null, '2026-09-10T12:00:00Z'),
      record('late', '2026-09-10', '2026-09-10T18:00:00Z'),
    ];
    expect(sortMatchHistory(records).map(({ id }) => id)).toEqual(['new', 'late', 'a', 'b', 'old']);
    expect(records.map(({ id }) => id)).toEqual(['old', 'b', 'new', 'a', 'late']);
    expect(sortMatchHistory(records).find(({ id }) => id === 'a')?.matchDate).toBeNull();
  });
  it('normalizes creation timezone offsets and never shifts a supplied date', () => {
    const records = [record('dated', '2026-09-10', '2026-09-10T10:00:00Z'), record('unknown', null, '2026-09-10T23:30:00-04:00')];
    expect(sortMatchHistory(records)[0]?.id).toBe('unknown');
    expect(displayMatchDate('2026-09-10')).toBe('2026-09-10');
    expect(displayMatchDate(null)).toBe('Unknown');
    expect(sortMatchHistory([])).toEqual([]);
  });
});
