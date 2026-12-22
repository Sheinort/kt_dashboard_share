// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import { DASHBOARD_SNAPSHOT_KEY, makeDashboardSnapshot, writeDashboardSnapshot } from '../src/app/dashboard-snapshot';
import type { MatchInput } from '../src/domain/match';
import type { LookupValue } from '../src/domain/lookups';
import type { MatchRecord, MatchRepository } from '../src/repositories/match-repository';
import type { LookupRepository } from '../src/repositories/lookup-repository';

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });

const lookups: LookupValue[] = [
  { id: 'team-a', kind: 'team', name: 'Current Team', active: true, isOfficial: true },
  { id: 'team-b', kind: 'team', name: 'Opponent Team', active: true, isOfficial: true },
  { id: 'map-a', kind: 'map', name: 'Current Map', active: true, isOfficial: true },
  { id: 'crit-a', kind: 'critOp', name: 'Current Crit Op', active: true, isOfficial: true },
  { id: 'tac-a', kind: 'tacOp', name: 'Current Tac Op', active: true, isOfficial: true },
];
const input: MatchInput = { matchDate: '2026-10-01', yourTeamId: 'team-a', opponentTeamId: 'team-b', opponentName: 'Opponent', mapId: 'map-a', opponentScore: 10, critOpId: 'crit-a', critOpScore: 2, tacOpId: 'tac-a', tacOpScore: 4, killOpScore: 3, primaryCategory: 'tacOp', notes: 'old notes' };
function record(id = 'match-1', value = input): MatchRecord {
  const yourScore = value.critOpScore + value.tacOpScore + value.killOpScore + Math.ceil(value[value.primaryCategory === 'critOp' ? 'critOpScore' : value.primaryCategory === 'tacOp' ? 'tacOpScore' : 'killOpScore'] / 2);
  const margin = yourScore - value.opponentScore;
  return { ...value, id, createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-02T00:00:00.000Z', calculated: { yourScore, primaryScore: Math.ceil(value[value.primaryCategory === 'critOp' ? 'critOpScore' : value.primaryCategory === 'tacOp' ? 'tacOpScore' : 'killOpScore'] / 2), margin, result: margin > 0 ? 'WIN' : margin < 0 ? 'LOSS' : 'DRAW' } };
}
const displayNames = new Map(lookups.map(({ id, name }) => [id, name]));
function matchRepo(list = vi.fn(async () => [record()])): MatchRepository {
  return { list, get: vi.fn(), create: vi.fn(async (value: MatchInput) => record('created', value)), update: vi.fn(async (_id: string, value: MatchInput) => record('updated', value)), delete: vi.fn(async () => true), getSource: vi.fn() };
}
function lookupRepo(list: LookupRepository['list'] = async (kind) => lookups.filter((value) => value.kind === kind)): LookupRepository {
  return { list, get: vi.fn(), resolve: vi.fn() };
}
function cachedSnapshot(matches: MatchRecord[], teams = [{ id: 'team-a', name: 'Current Team' }]) {
  return makeDashboardSnapshot(matches, displayNames, teams, 2, '2026-10-06T00:00:00.000Z');
}
const readyStartup = { connect: async () => ({ initializedAt: '', sqliteVersion: '' }) };

describe('dashboard progressive startup recovery', () => {
  it('discards an invalid cache and still renders authoritative matches', async () => {
    localStorage.setItem(DASHBOARD_SNAPSHOT_KEY, JSON.stringify({ version: 2, matches: [], names: [], availableTeams: [], analyticsMinimumSampleSize: 0 }));
    render(<App startupRepository={readyStartup} matchRepository={matchRepo()} lookupRepository={lookupRepo()} />);
    expect(await screen.findByRole('button', { name: /Expand match details for Current Team/ })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(JSON.parse(localStorage.getItem(DASHBOARD_SNAPSHOT_KEY) ?? 'null')).toMatchObject({ version: 2, matches: [{ id: 'match-1' }], totalMatches: 1 }));
  });

  it('labels cached rows stale after read failure and an authoritative empty retry clears old teams', async () => {
    const cached = cachedSnapshot([record()]);
    writeDashboardSnapshot(cached);
    const list = vi.fn().mockRejectedValueOnce(new Error('SQLite busy')).mockResolvedValueOnce([]);
    render(<App startupRepository={readyStartup} matchRepository={matchRepo(list)} lookupRepository={lookupRepo()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('they may be stale');
    expect(screen.getByText('1 recorded games')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry match history' }));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Expand match details/ })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'All teams' })).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(1);
  });

  it('retries one failed lookup only and preserves active choices as the form options', async () => {
    const calls = vi.fn(async (kind: LookupValue['kind']) => {
      if (kind === 'map' && calls.mock.calls.filter(([called]) => called === 'map').length === 1) throw new Error('Map catalog unavailable');
      return lookups.filter((value) => value.kind === kind);
    });
    render(<App startupRepository={readyStartup} matchRepository={matchRepo()} lookupRepository={lookupRepo(calls)} />);
    expect(await screen.findByRole('button', { name: 'Retry map lookup' })).toBeInTheDocument();
    expect(calls.mock.calls.filter(([kind]) => kind === 'team')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Retry map lookup' }));
    await waitFor(() => expect(calls.mock.calls.filter(([kind]) => kind === 'map')).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Add match' }));
    await screen.findByRole('button', { name: 'Confirm' });
    expect(screen.getByRole('combobox', { name: 'Map' })).toBeInTheDocument();
  });

  it('shows a retired reference name in an edit while offering active replacements only', async () => {
    const historicalRecord = record('old-match', { ...input, yourTeamId: 'retired-team', mapId: 'retired-map', notes: 'keep these notes' });
    const allLookups: LookupValue[] = [...lookups, { id: 'retired-team', kind: 'team', name: 'Retired Team', active: false, isOfficial: false }, { id: 'retired-map', kind: 'map', name: 'Retired Map', active: false, isOfficial: false }];
    const getLookups = vi.fn(async (kind: LookupValue['kind'], includeInactive?: boolean) => allLookups.filter((value) => value.kind === kind && (includeInactive || value.active)));
    const repository = matchRepo(vi.fn(async () => [historicalRecord]));
    const view = render(<App startupRepository={readyStartup} matchRepository={repository} lookupRepository={lookupRepo(getLookups)} />);
    expect(await screen.findByRole('button', { name: /Edit match/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit match' }));
    await screen.findByRole('button', { name: 'Confirm' });
    const retiredTeam = await screen.findByRole('combobox', { name: 'Your team' });
    expect(retiredTeam).toHaveValue('Retired Team');
    expect(retiredTeam).toHaveAttribute('data-tooltip', expect.stringContaining('inactive historical value'));
    fireEvent.focus(retiredTeam);
    expect(within(document.getElementById('match-yourTeamId-options')!).queryByRole('option', { name: 'Retired Team' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Notes' }), { target: { value: 'edited notes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(repository.update).toHaveBeenCalledWith('old-match', expect.objectContaining({ yourTeamId: 'retired-team', mapId: 'retired-map', notes: 'edited notes' })));
    view.unmount();
  });

  it('accepts only one match update while persistence is pending', async () => {
    let finishUpdate!: (saved: MatchRecord) => void;
    const repository = matchRepo();
    repository.update = vi.fn(() => new Promise<MatchRecord>((resolve) => { finishUpdate = resolve; }));
    render(<App startupRepository={readyStartup} matchRepository={repository} lookupRepository={lookupRepo()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit match' }));
    const confirm = await screen.findByRole('button', { name: 'Confirm' });

    fireEvent.click(confirm);
    fireEvent.click(confirm);

    expect(repository.update).toHaveBeenCalledOnce();
    expect(confirm).toBeDisabled();
    finishUpdate(record('updated'));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Edit match' })).not.toBeInTheDocument());
  });
});
