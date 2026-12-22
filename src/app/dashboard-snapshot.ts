import { z } from 'zod';
import { calculateMatchScore, compareMatchHistory, storedMatchSchema } from '../domain/match';
import type { MatchRecord } from '../repositories/match-repository';
import { performanceMark, performanceMeasure } from '../infrastructure/performance';

export const DASHBOARD_SNAPSHOT_KEY = 'kill-team-dashboard-snapshot-v2';
export const DASHBOARD_SNAPSHOT_VERSION = 2 as const;
export const DASHBOARD_SNAPSHOT_MAX_BYTES = 512 * 1024;

export type DashboardSnapshotV2 = {
  version: typeof DASHBOARD_SNAPSHOT_VERSION;
  generatedAt: string;
  matchesRevision: string;
  matches: MatchRecord[];
  totalMatches: number;
  names: Array<[string, string]>;
  availableTeams: Array<{ id: string; name: string }>;
  analyticsMinimumSampleSize: number;
  truncated?: boolean;
};

type SnapshotStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const matchSnapshotSchema = storedMatchSchema.extend({
  calculated: z.object({
    yourScore: z.number().int().min(0).max(24),
    primaryScore: z.number().int().min(0).max(3),
    margin: z.number().int().min(-21).max(24),
    result: z.enum(['WIN', 'LOSS', 'DRAW']),
  }),
}).superRefine((match, context) => {
  const expected = calculateMatchScore(match);
  for (const key of ['yourScore', 'primaryScore', 'margin', 'result'] as const) {
    if (match.calculated[key] !== expected[key]) context.addIssue({ code: 'custom', path: ['calculated', key], message: 'Stored score does not match validated inputs.' });
  }
});

const snapshotSchema = z.object({
  version: z.literal(DASHBOARD_SNAPSHOT_VERSION),
  generatedAt: z.iso.datetime({ offset: true }),
  matchesRevision: z.union([z.literal(''), z.iso.datetime({ offset: true })]),
  matches: z.array(matchSnapshotSchema),
  totalMatches: z.number().int().nonnegative(),
  names: z.array(z.tuple([z.string().min(1), z.string().min(1)])),
  availableTeams: z.array(z.object({ id: z.string().min(1), name: z.string().min(1) })),
  analyticsMinimumSampleSize: z.number().int().positive(),
  truncated: z.boolean().optional(),
}).superRefine((snapshot, context) => {
  if (snapshot.totalMatches < snapshot.matches.length || (snapshot.truncated === true) !== (snapshot.totalMatches > snapshot.matches.length)) {
    context.addIssue({ code: 'custom', path: ['totalMatches'], message: 'Truncated history metadata is inconsistent.' });
  }
  const nameIds = new Set<string>();
  for (const [index, [id]] of snapshot.names.entries()) {
    if (nameIds.has(id)) context.addIssue({ code: 'custom', path: ['names', index, 0], message: 'Duplicate lookup ID.' });
    nameIds.add(id);
  }
  const teamIds = new Set<string>();
  for (const [index, team] of snapshot.availableTeams.entries()) {
    if (teamIds.has(team.id)) context.addIssue({ code: 'custom', path: ['availableTeams', index, 'id'], message: 'Duplicate team ID.' });
    if (nameIds.has(team.id) && snapshot.names.find(([id]) => id === team.id)?.[1] !== team.name) context.addIssue({ code: 'custom', path: ['availableTeams', index, 'name'], message: 'Team name disagrees with lookup names.' });
    teamIds.add(team.id);
  }
  const matchIds = new Set<string>();
  for (const [index, match] of snapshot.matches.entries()) {
    if (matchIds.has(match.id)) context.addIssue({ code: 'custom', path: ['matches', index, 'id'], message: 'Duplicate match ID.' });
    matchIds.add(match.id);
    for (const id of [match.yourTeamId, match.opponentTeamId, match.mapId, match.critOpId, match.tacOpId]) {
      if (!nameIds.has(id)) context.addIssue({ code: 'custom', path: ['matches', index], message: `Missing lookup name for ${id}.` });
    }
    if (!teamIds.has(match.yourTeamId)) context.addIssue({ code: 'custom', path: ['matches', index, 'yourTeamId'], message: 'Match team is absent from team choices.' });
  }
});

function storageOrNull(storage?: SnapshotStorage): SnapshotStorage | null {
  if (storage) return storage;
  if (typeof window === 'undefined') return null;
  try { return window.localStorage; } catch { return null; }
}

export function readDashboardSnapshot(storage?: SnapshotStorage): DashboardSnapshotV2 | null {
  performanceMark('dashboard-snapshot-read-start');
  const source = storageOrNull(storage);
  if (!source) return null;
  try {
    const raw = source.getItem(DASHBOARD_SNAPSHOT_KEY);
    if (!raw || snapshotPayloadBytes(raw) > DASHBOARD_SNAPSHOT_MAX_BYTES) {
      if (raw) source.removeItem(DASHBOARD_SNAPSHOT_KEY);
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    const snapshot = snapshotSchema.safeParse(parsed);
    if (!snapshot.success) {
      source.removeItem(DASHBOARD_SNAPSHOT_KEY);
      return null;
    }
    performanceMark('dashboard-snapshot-read-end', { bytes: snapshotPayloadBytes(raw), matches: snapshot.data.matches.length });
    performanceMeasure('dashboard-snapshot-read', 'dashboard-snapshot-read-start', 'dashboard-snapshot-read-end');
    return snapshot.data;
  } catch {
    try { source.removeItem(DASHBOARD_SNAPSHOT_KEY); } catch { /* cache failure must not affect startup */ }
    return null;
  }
}

function snapshotPayload(snapshot: DashboardSnapshotV2): string {
  return JSON.stringify(snapshot);
}

function snapshotPayloadBytes(payload: string): number {
  return new TextEncoder().encode(payload).byteLength;
}

function revisionOf(matches: MatchRecord[]): string {
  return matches.reduce((revision, match) => revision > match.updatedAt ? revision : match.updatedAt, '');
}

export function makeDashboardSnapshot(matches: MatchRecord[], names: ReadonlyMap<string, string>, availableTeams: Array<{ id: string; name: string }>, analyticsMinimumSampleSize: number, generatedAt = new Date().toISOString(), alreadyOrdered = false): DashboardSnapshotV2 {
  return {
    version: DASHBOARD_SNAPSHOT_VERSION,
    generatedAt,
    matchesRevision: revisionOf(matches),
    // Notes are intentionally left to the authoritative query; they can be
    // arbitrarily large and are not needed to render the history list.
    matches: (alreadyOrdered ? [...matches] : [...matches].sort(compareMatchHistory)).map((match) => ({ ...match, notes: '' })),
    totalMatches: matches.length,
    names: [...names.entries()],
    availableTeams: [...availableTeams],
    analyticsMinimumSampleSize,
  };
}

/** Persist after an authoritative read or a successful mutation reconciliation. */
export function writeDashboardSnapshot(snapshot: DashboardSnapshotV2, storage?: SnapshotStorage): DashboardSnapshotV2 | null {
  const source = storageOrNull(storage);
  if (!source) return null;
  const cacheMatches = snapshot.matches.map((match) => ({ ...match, notes: '' }));
  let candidate: DashboardSnapshotV2 = { ...snapshot, matches: cacheMatches, truncated: snapshot.totalMatches > cacheMatches.length || undefined };
  let payload = snapshotPayload(candidate);
  if (snapshotPayloadBytes(payload) > DASHBOARD_SNAPSHOT_MAX_BYTES) {
    let low = 0;
    let high = candidate.matches.length - 1;
    let accepted: { candidate: DashboardSnapshotV2; payload: string } | undefined;
    while (low <= high) {
      const count = Math.floor((low + high) / 2);
      const next: DashboardSnapshotV2 = { ...snapshot, matches: cacheMatches.slice(0, count), truncated: snapshot.totalMatches > count || undefined };
      const nextPayload = snapshotPayload(next);
      if (snapshotPayloadBytes(nextPayload) <= DASHBOARD_SNAPSHOT_MAX_BYTES) {
        accepted = { candidate: next, payload: nextPayload };
        low = count + 1;
      } else high = count - 1;
    }
    if (!accepted) {
      candidate = { ...snapshot, matches: [], truncated: snapshot.totalMatches > 0 || undefined };
      payload = snapshotPayload(candidate);
      if (snapshotPayloadBytes(payload) > DASHBOARD_SNAPSHOT_MAX_BYTES) return null;
    } else {
      candidate = accepted.candidate;
      payload = accepted.payload;
    }
  }
  const validated = snapshotSchema.safeParse(candidate);
  if (!validated.success) return null;
  try {
    source.setItem(DASHBOARD_SNAPSHOT_KEY, payload);
    performanceMark('dashboard-snapshot-written', { bytes: snapshotPayloadBytes(payload), matches: validated.data.matches.length, truncated: validated.data.truncated === true });
    return validated.data;
  } catch {
    return null;
  }
}

export function clearDashboardSnapshot(storage?: SnapshotStorage): void {
  const source = storageOrNull(storage);
  try { source?.removeItem(DASHBOARD_SNAPSHOT_KEY); } catch { /* cache failure must not affect startup */ }
}
