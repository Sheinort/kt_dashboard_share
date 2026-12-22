import type { MatchRecord } from '../repositories/match-repository';

export function buildActivityYears(matches: readonly MatchRecord[]) {
  const groups = new Map<number, Map<string, number>>();
  for (const match of matches) {
    const created = new Date(match.createdAt);
    const day = match.matchDate ?? (Number.isNaN(created.getTime()) ? '' : `${created.getFullYear().toString().padStart(4, '0')}-${(created.getMonth() + 1).toString().padStart(2, '0')}-${created.getDate().toString().padStart(2, '0')}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const year = Number(day.slice(0, 4));
    const counts = groups.get(year) ?? new Map<string, number>();
    counts.set(day, (counts.get(day) ?? 0) + 1);
    groups.set(year, counts);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([year, counts]) => {
    const first = new Date(`${year.toString().padStart(4, '0')}-01-01T00:00:00Z`);
    first.setUTCDate(first.getUTCDate() - first.getUTCDay());
    const last = new Date(`${year.toString().padStart(4, '0')}-12-31T00:00:00Z`);
    const weeks: { day: string; count: number }[] = [];
    for (const date = new Date(first); date <= last; date.setUTCDate(date.getUTCDate() + 7)) weeks.push({ day: date.toISOString().slice(0, 10), count: 0 });
    for (const [day, count] of counts) {
      const index = Math.floor((new Date(`${day}T00:00:00Z`).getTime() - first.getTime()) / 604800000);
      if (weeks[index]) weeks[index].count += count;
    }
    return { year, weeks, total: [...counts.values()].reduce((a, b) => a + b, 0) };
  });
}
