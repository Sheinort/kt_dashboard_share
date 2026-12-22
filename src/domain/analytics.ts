import type { MatchRecord } from '../repositories/match-repository';

export interface AnalyticsBest { name: string; average: number; weightedScore: number; baseline: number; priorGames: number; games: number; }
export interface AnalyticsRecord { wins: number; draws: number; losses: number; games: number; winRate: number | null; }
export interface TeamAnalytics extends AnalyticsRecord { teamId: string; bestCritOp: AnalyticsBest[]; bestTacOp: AnalyticsBest[]; bestPrimary: AnalyticsBest[]; matchups: MatchupAnalytics[]; }
export interface MatchupAnalytics extends AnalyticsRecord { opponentId: string; bestTacOp: AnalyticsBest[]; bestPrimary: AnalyticsBest[]; }
export interface AnalyticsSummary { teams: TeamAnalytics[]; gamesByTeam: { teamId: string; games: number }[]; }
export type OperationCategory = 'tacOp' | 'critOp' | 'primary';
export interface OperationPerformance { id: string; name: string; average: number; games: number; }
export interface OperationCatalog { tacOp: readonly { id: string; name: string }[]; critOp: readonly { id: string; name: string }[]; primary: readonly { id: string; name: string }[]; }
export type ScoreCategory = 'critOp' | 'tacOp' | 'killOp';

export function buildGameTicks(maxGames: number, maxTickCount = 6): number[] {
  if (!Number.isFinite(maxGames) || maxGames <= 0) return [0];
  const targetCount = Math.max(2, Math.floor(maxTickCount));
  const roughStep = maxGames / (targetCount - 1);
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const normalized = roughStep / magnitude;
  const niceStep = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  const step = Math.max(1, niceStep * magnitude);
  const ticks: number[] = [];
  for (let value = 0; value <= maxGames; value += step) ticks.push(Math.round(value));
  if (ticks[ticks.length - 1] !== maxGames && ticks.length < targetCount) ticks.push(maxGames);
  return ticks;
}

export function decidedWinRate(wins: number, losses: number): number | null {
  return wins + losses ? wins / (wins + losses) : null;
}
export function formatWinRate(value: number | null): string { return value === null ? '—' : `${(value * 100).toFixed(2)}%`; }

export function rankOperations(data: readonly OperationPerformance[], minimumSampleSize: number, priorGames = 5): AnalyticsBest[] {
  const samples = data.reduce((sum, item) => sum + item.games, 0);
  if (!samples) return [];
  const baseline = data.reduce((sum, item) => sum + item.average * item.games, 0) / samples;
  return data.filter(item => item.games >= minimumSampleSize).map(item => ({ name: item.name, average: item.average, games: item.games, baseline, priorGames, weightedScore: (item.games * item.average + priorGames * baseline) / (item.games + priorGames) })).sort((a, b) => b.weightedScore - a.weightedScore || b.games - a.games || a.name.localeCompare(b.name));
}
export function leaderDescription(item: AnalyticsBest, rate = false): string {
  const format = (value: number) => rate ? formatWinRate(value) : value.toFixed(3);
  return `Weighted ${rate ? 'win rate' : 'score'}: ${format(item.weightedScore)}; straight ${rate ? 'win rate' : 'average'}: ${format(item.average)}; ${item.games} ${rate ? 'decided ' : ''}games; baseline: ${format(item.baseline)}; prior weight: ${item.priorGames} games.`;
}

function record(matches: MatchRecord[]): AnalyticsRecord {
  const wins = matches.filter(({ calculated }) => calculated.result === 'WIN').length;
  const draws = matches.filter(({ calculated }) => calculated.result === 'DRAW').length;
  const losses = matches.length - wins - draws;
  return { wins, draws, losses, games: matches.length, winRate: decidedWinRate(wins, losses) };
}
function best(entries: { name: string; score: number }[], minimumSampleSize: number, priorGames: number): AnalyticsBest[] {
  const groups = new Map<string, { total: number; games: number }>();
  for (const entry of entries) { const current = groups.get(entry.name) ?? { total: 0, games: 0 }; current.total += entry.score; current.games += 1; groups.set(entry.name, current); }
  const ranked = rankOperations([...groups].map(([name, value]) => ({ id: name, name, average: value.total / value.games, games: value.games })), minimumSampleSize, priorGames);
  return ranked.filter(item => item.weightedScore === ranked[0]?.weightedScore);
}
function sortTeams(teams: TeamAnalytics[]) { return teams.sort((a, b) => b.games - a.games || a.teamId.localeCompare(b.teamId)); }

export function aggregateAnalytics(matches: readonly MatchRecord[], names: ReadonlyMap<string, string>, minimumSampleSize: number, priorGames = 5): AnalyticsSummary {
  if (!Number.isInteger(minimumSampleSize) || minimumSampleSize < 1) throw new Error('minimumSampleSize must be a positive integer.');
  if (!Number.isFinite(priorGames) || priorGames <= 0) throw new Error('rankingPriorGames must be finite and positive.');
  const byTeam = new Map<string, MatchRecord[]>();
  for (const match of matches) {
    let games = byTeam.get(match.yourTeamId);
    if (!games) { games = []; byTeam.set(match.yourTeamId, games); }
    games.push(match);
  }
  const teams = sortTeams([...byTeam].map(([teamId, games]) => {
    const matchups = new Map<string, MatchRecord[]>();
    for (const game of games) {
      let matchup = matchups.get(game.opponentTeamId);
      if (!matchup) { matchup = []; matchups.set(game.opponentTeamId, matchup); }
      matchup.push(game);
    }
    return { teamId, ...record(games), bestCritOp: best(games.map((game) => ({ name: names.get(game.critOpId) ?? game.critOpId, score: game.critOpScore })), minimumSampleSize, priorGames), bestTacOp: best(games.map((game) => ({ name: names.get(game.tacOpId) ?? game.tacOpId, score: game.tacOpScore })), minimumSampleSize, priorGames), bestPrimary: best(games.map((game) => ({ name: game.primaryCategory === 'critOp' ? 'Crit Op' : game.primaryCategory === 'tacOp' ? 'Tac Op' : 'Kill Op', score: game.calculated.primaryScore })), minimumSampleSize, priorGames), matchups: [...matchups].map(([opponentId, matchupGames]) => ({ opponentId, ...record(matchupGames), bestTacOp: best(matchupGames.map((game) => ({ name: names.get(game.tacOpId) ?? game.tacOpId, score: game.tacOpScore })), minimumSampleSize, priorGames), bestPrimary: best(matchupGames.map((game) => ({ name: game.primaryCategory === 'critOp' ? 'Crit Op' : game.primaryCategory === 'tacOp' ? 'Tac Op' : 'Kill Op', score: game.calculated.primaryScore })), minimumSampleSize, priorGames) })).sort((a, b) => b.games - a.games || a.opponentId.localeCompare(b.opponentId)) };
  }));
  return { teams, gamesByTeam: teams.map(({ teamId, games }) => ({ teamId, games })) };
}

function operationId(match: MatchRecord, category: OperationCategory): string {
  return category === 'tacOp' ? match.tacOpId : category === 'critOp' ? match.critOpId : match.primaryCategory;
}

function operationScore(match: MatchRecord, category: OperationCategory): number {
  if (category === 'tacOp') return match.tacOpScore;
  if (category === 'critOp') return match.critOpScore;
  return match.calculated.primaryScore;
}

export function aggregateOperationPerformance(matches: readonly MatchRecord[], names: ReadonlyMap<string, string>, catalog: OperationCatalog, includeZero = false): Record<OperationCategory, OperationPerformance[]> {
  const categories: OperationCategory[] = ['tacOp', 'critOp', 'primary'];
  return Object.fromEntries(categories.map((category) => {
    const groups = new Map<string, { name: string; total: number; games: number }>();
    for (const option of catalog[category]) groups.set(option.id, { name: option.name, total: 0, games: 0 });
    for (const match of matches) {
      const id = operationId(match, category);
      const score = operationScore(match, category);
      if (!id || !Number.isFinite(score)) continue;
      const current = groups.get(id) ?? { name: names.get(id) ?? id, total: 0, games: 0 };
      current.total += score;
      current.games += 1;
      groups.set(id, current);
    }
    const values = [...groups].filter(([, value]) => includeZero || value.games > 0).map(([id, value]) => ({ id, name: value.name, average: value.games ? value.total / value.games : 0, games: value.games }));
    return [category, values.sort((a, b) => b.average - a.average || a.name.localeCompare(b.name))];
  })) as Record<OperationCategory, OperationPerformance[]>;
}

export function aggregateCategoryPerformance(matches: readonly MatchRecord[], includeZero = false): OperationPerformance[] {
  const categories: { id: ScoreCategory; name: string; score: (match: MatchRecord) => number }[] = [
    { id: 'critOp', name: 'Crit Op', score: (match) => match.critOpScore },
    { id: 'tacOp', name: 'Tac Op', score: (match) => match.tacOpScore },
    { id: 'killOp', name: 'Kill Op', score: (match) => match.killOpScore },
  ];
  return categories.map(({ id, name, score }) => {
    const values = matches.map(score).filter((value) => Number.isFinite(value));
    return { id, name, average: values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0, games: values.length };
  }).filter((item) => includeZero || item.games > 0).sort((a, b) => b.average - a.average || a.name.localeCompare(b.name));
}

