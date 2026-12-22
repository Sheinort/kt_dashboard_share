import type { MatchRecord } from '../repositories/match-repository';
import { compareMatchHistory } from './match';

export type HistoryColumn = 'result' | 'score' | 'team' | 'opponent' | 'map' | 'primary' | 'tac' | 'crit' | 'kill' | 'date';
export type HistorySort = { column: HistoryColumn; direction: 'asc' | 'desc' };

export function filterMatches(matches: MatchRecord[], names: ReadonlyMap<string, string>, team: string, search: string) {
  const query = search.trim().toLocaleLowerCase();
  return matches.filter(match => (!team || match.yourTeamId === team) && (!query || [match.yourTeamId, match.opponentTeamId, match.mapId, match.tacOpId, match.critOpId, match.opponentName, names.get(match.yourTeamId), names.get(match.opponentTeamId), names.get(match.mapId), names.get(match.tacOpId), names.get(match.critOpId)].some(value => value?.toLocaleLowerCase().includes(query))));
}

export function sortMatches(matches: readonly MatchRecord[], sort: HistorySort | null, names: ReadonlyMap<string, string>): MatchRecord[] {
  const name = (id: string) => names.get(id) ?? id;
  const value = (match: MatchRecord): string | number => {
    switch (sort?.column) {
      case 'result': return { WIN: 2, DRAW: 1, LOSS: 0 }[match.calculated.result];
      case 'score': return match.calculated.yourScore;
      case 'team': return name(match.yourTeamId);
      case 'opponent': return name(match.opponentTeamId);
      case 'map': return name(match.mapId);
      case 'primary': return match.calculated.primaryScore;
      case 'tac': return match.tacOpScore;
      case 'crit': return match.critOpScore;
      case 'kill': return match.killOpScore;
      case 'date': return match.matchDate ?? '';
      default: return '';
    }
  };
  return [...matches].sort((a, b) => {
    if (!sort) return compareMatchHistory(a, b);
    if (sort.column === 'date' && (!a.matchDate || !b.matchDate)) return Number(!a.matchDate) - Number(!b.matchDate) || compareMatchHistory(a,b);
    const x = value(a), y = value(b);
    const difference = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
    return (sort.direction === 'asc' ? difference : -difference) || compareMatchHistory(a, b);
  });
}
