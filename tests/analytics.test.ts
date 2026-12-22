import { describe, expect, it } from 'vitest';
import { aggregateAnalytics, aggregateCategoryPerformance, aggregateOperationPerformance, buildGameTicks } from '../src/domain/analytics';
import type { MatchRecord } from '../src/repositories/match-repository';
const match = (id: string, yourTeamId: string, opponentTeamId: string, result: 'WIN' | 'LOSS' | 'DRAW', tacOpScore = 4, primaryScore = 2): MatchRecord => ({ id, matchDate: null, yourTeamId, opponentTeamId, opponentName: null, mapId: 'map', opponentScore: 10, critOpId: 'crit', critOpScore: 3, tacOpId: 'tac', tacOpScore, killOpScore: 2, primaryCategory: 'tacOp', notes: '', createdAt: `2026-09-1${id}T00:00:00.000Z`, updatedAt: `2026-09-1${id}T00:00:00.000Z`, calculated: { yourScore: 10, primaryScore, margin: result === 'WIN' ? 1 : result === 'LOSS' ? -1 : 0, result } });
describe('analytics aggregation', () => {
  it('counts only your-team appearances and calculates decided-game win rate', () => { const result = aggregateAnalytics([match('1', 'a', 'b', 'WIN'), match('2', 'a', 'b', 'DRAW'), match('3', 'b', 'a', 'WIN')], new Map([['tac', 'Retrieval'], ['crit', 'Loot']]), 2); expect(result.teams.map(({ teamId }) => teamId)).toEqual(['a', 'b']); expect(result.teams[0]).toMatchObject({ games: 2, wins: 1, draws: 1, losses: 0, winRate: 1 }); expect(result.gamesByTeam).toEqual([{ teamId: 'a', games: 2 }, { teamId: 'b', games: 1 }]); });
  it('requires the configured sample size for best results', () => { const result = aggregateAnalytics([match('1', 'a', 'b', 'WIN', 4, 2), match('2', 'a', 'b', 'LOSS', 4, 2), match('3', 'c', 'a', 'WIN', 2, 1)], new Map([['tac', 'Retrieval'], ['crit', 'Loot']]), 2); expect(result.teams[0]?.bestTacOp).toEqual([{ name: 'Retrieval', average: 4, games: 2, weightedScore: 4, baseline: 4, priorGames: 5 }]); expect(result.teams[0]?.bestPrimary).toEqual([{ name: 'Tac Op', average: 2, games: 2, weightedScore: 2, baseline: 2, priorGames: 5 }]); });
  it('calculates operation averages from operation scores and preserves global zero-use choices', () => { const result = aggregateOperationPerformance([match('1', 'a', 'b', 'WIN'), match('2', 'a', 'b', 'LOSS', 2)], new Map([['tac', 'Retrieval'], ['crit', 'Loot']]), { tacOp: [{ id: 'tac', name: 'Retrieval' }, { id: 'unused-tac', name: 'Secure' }], critOp: [{ id: 'crit', name: 'Loot' }], primary: [{ id: 'tacOp', name: 'Tac Op' }, { id: 'killOp', name: 'Kill Op' }] }, true); expect(result.tacOp).toEqual([{ id: 'tac', name: 'Retrieval', average: 3, games: 2 }, { id: 'unused-tac', name: 'Secure', average: 0, games: 0 }]); expect(result.primary.find((item) => item.id === 'tacOp')).toMatchObject({ average: 2, games: 2 }); expect(result.primary.find((item) => item.id === 'killOp')).toMatchObject({ average: 0, games: 0 }); });
  it('calculates category averages across every selected match', () => { const result = aggregateCategoryPerformance([match('1', 'a', 'b', 'WIN'), match('2', 'a', 'b', 'LOSS', 2)]); expect(result).toEqual([{ id: 'critOp', name: 'Crit Op', average: 3, games: 2 }, { id: 'tacOp', name: 'Tac Op', average: 3, games: 2 }, { id: 'killOp', name: 'Kill Op', average: 2, games: 2 }]); });
  it('aggregates a large shared group without mutating the caller history', () => {
    const source = match('1', 'a', 'b', 'WIN');
    const rows = Object.freeze(Array.from({ length: 25000 }, () => source)) as readonly MatchRecord[];
    const result = aggregateAnalytics(rows, new Map(), 2);
    expect(result.teams[0]).toMatchObject({ teamId: 'a', games: 25000, wins: 25000 });
    expect(result.teams[0]?.matchups[0]).toMatchObject({ opponentId: 'b', games: 25000 });
    expect(rows).toHaveLength(25000);
  });
  it('keeps game chart ticks bounded and readable for large histories', () => {
    expect(buildGameTicks(5)).toEqual([0, 1, 2, 3, 4, 5]);
    const ticks = buildGameTicks(25000);
    expect(ticks).toEqual([0, 5000, 10000, 15000, 20000, 25000]);
    expect(ticks.length).toBeLessThanOrEqual(6);
  });
});

