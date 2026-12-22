import { describe, expect, it } from 'vitest';
import type { MatchRecord } from '../src/repositories/match-repository';
import { DASHBOARD_SNAPSHOT_KEY, DASHBOARD_SNAPSHOT_MAX_BYTES, makeDashboardSnapshot, readDashboardSnapshot, writeDashboardSnapshot } from '../src/app/dashboard-snapshot';

class MemoryStorage {
  private readonly values = new Map<string, string>();
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void { this.values.set(key, value); }
  removeItem(key: string): void { this.values.delete(key); }
}

const match = (id: string, createdAt: string, notes = ''): MatchRecord => ({
  id,
  matchDate: null,
  yourTeamId: 'team-a',
  opponentTeamId: 'team-b',
  opponentName: 'Opponent',
  mapId: 'map-a',
  opponentScore: 10,
  critOpId: 'crit-a',
  critOpScore: 2,
  tacOpId: 'tac-a',
  tacOpScore: 4,
  killOpScore: 3,
  primaryCategory: 'tacOp',
  notes,
  createdAt,
  updatedAt: createdAt,
  calculated: { yourScore: 11, primaryScore: 2, margin: 1, result: 'WIN' },
});

const validNames = new Map([
  ['team-a', 'Team A'], ['team-b', 'Team B'], ['map-a', 'Map A'], ['crit-a', 'Crit A'], ['tac-a', 'Tac A'],
]);
const validTeams = [{ id: 'team-a', name: 'Team A' }];
const validSnapshot = () => makeDashboardSnapshot([match('valid', '2026-03-01T00:00:00.000Z')], validNames, validTeams, 2);

describe('dashboard presentation snapshot', () => {
  it('keeps newest rows first while excluding large notes from the presentation cache', () => {
    const storage = new MemoryStorage();
    const snapshot = makeDashboardSnapshot([
      match('older', '2026-01-01T00:00:00.000Z'),
      match('newer', '2026-02-01T00:00:00.000Z', 'a long note that belongs to SQLite'),
    ], validNames, validTeams, 2);

    writeDashboardSnapshot(snapshot, storage);

    expect(readDashboardSnapshot(storage)?.matches.map(({ id }) => id)).toEqual(['newer', 'older']);
    expect(readDashboardSnapshot(storage)?.matches[0]?.notes).toBe('');
  });

  it('removes corrupt, obsolete, and oversized cache entries', () => {
    const storage = new MemoryStorage();
    storage.setItem(DASHBOARD_SNAPSHOT_KEY, '{not-json');
    expect(readDashboardSnapshot(storage)).toBeNull();
    expect(storage.getItem(DASHBOARD_SNAPSHOT_KEY)).toBeNull();

    storage.setItem(DASHBOARD_SNAPSHOT_KEY, JSON.stringify({ version: 99 }));
    expect(readDashboardSnapshot(storage)).toBeNull();
    expect(storage.getItem(DASHBOARD_SNAPSHOT_KEY)).toBeNull();

    storage.setItem(DASHBOARD_SNAPSHOT_KEY, 'x'.repeat(DASHBOARD_SNAPSHOT_MAX_BYTES + 1));
    expect(readDashboardSnapshot(storage)).toBeNull();
    expect(storage.getItem(DASHBOARD_SNAPSHOT_KEY)).toBeNull();
  });

  it.each([
    ['zero analytics threshold', (value: Record<string, unknown>) => { value.analyticsMinimumSampleSize = 0; }],
    ['invalid match date', (value: Record<string, unknown>) => { (value.matches as Array<Record<string, unknown>>)[0]!.matchDate = '2026-02-31'; }],
    ['missing match input', (value: Record<string, unknown>) => { delete (value.matches as Array<Record<string, unknown>>)[0]!.yourTeamId; }],
    ['inconsistent calculated score', (value: Record<string, unknown>) => { ((value.matches as Array<Record<string, unknown>>)[0]!.calculated as Record<string, unknown>).yourScore = 900; }],
    ['duplicate match ID', (value: Record<string, unknown>) => { value.matches = [...value.matches as unknown[], structuredClone((value.matches as unknown[])[0])]; value.totalMatches = 2; }],
    ['duplicate lookup ID', (value: Record<string, unknown>) => { value.names = [...value.names as unknown[], ['team-a', 'Other team']]; }],
    ['unknown match lookup reference', (value: Record<string, unknown>) => { (value.matches as Array<Record<string, unknown>>)[0]!.mapId = 'unknown'; }],
    ['invalid generated timestamp', (value: Record<string, unknown>) => { value.generatedAt = 'tomorrow'; }],
    ['inconsistent truncated metadata', (value: Record<string, unknown>) => { value.totalMatches = 4; }],
  ])('rejects %s without affecting authoritative startup', (_case, corrupt) => {
    const storage = new MemoryStorage();
    const snapshot = validSnapshot() as unknown as Record<string, unknown>;
    const altered = structuredClone(snapshot);
    corrupt(altered);
    storage.setItem(DASHBOARD_SNAPSHOT_KEY, JSON.stringify(altered));
    expect(readDashboardSnapshot(storage)).toBeNull();
    expect(storage.getItem(DASHBOARD_SNAPSHOT_KEY)).toBeNull();
  });

  it('preserves rows while omitting arbitrarily large notes from the snapshot', () => {
    const storage = new MemoryStorage();
    const large = { ...match('large', '2026-03-01T00:00:00.000Z'), notes: 'x'.repeat(DASHBOARD_SNAPSHOT_MAX_BYTES) };
    const snapshot = makeDashboardSnapshot([large], validNames, validTeams, 2);
    const written = writeDashboardSnapshot(snapshot, storage);
    expect(written?.matches).toHaveLength(1);
    expect(written?.matches[0]?.notes).toBe('');
    expect(written?.totalMatches).toBe(1);
    expect(written?.truncated).toBeUndefined();
    expect(readDashboardSnapshot(storage)).toMatchObject({ matches: [{ id: 'large', notes: '' }], totalMatches: 1 });
  });

  it('omits huge note fields instead of dropping the corresponding match', () => {
    const storage = new MemoryStorage();
    const large = { ...match('large', '2026-03-01T00:00:00.000Z', 'x'.repeat(DASHBOARD_SNAPSHOT_MAX_BYTES)), notes: 'x'.repeat(DASHBOARD_SNAPSHOT_MAX_BYTES) };
    const snapshot = makeDashboardSnapshot([large], validNames, validTeams, 2);

    const written = writeDashboardSnapshot(snapshot, storage);

    expect(written?.truncated).toBeUndefined();
    expect(written?.matches).toHaveLength(1);
    expect(storage.getItem(DASHBOARD_SNAPSHOT_KEY)?.length).toBeLessThanOrEqual(DASHBOARD_SNAPSHOT_MAX_BYTES);
  });
});
