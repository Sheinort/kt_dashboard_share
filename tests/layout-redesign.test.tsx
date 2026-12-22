// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import type { MatchInput } from '../src/domain/match';
import type { LookupValue } from '../src/domain/lookups';
import type { MatchRecord, MatchRepository } from '../src/repositories/match-repository';

afterEach(cleanup);

const lookups: LookupValue[] = [
  { id: 'team-a', kind: 'team', name: 'Sanctifiers', active: true, isOfficial: true },
  { id: 'team-b', kind: 'team', name: 'Pathfinders', active: true, isOfficial: true },
  { id: 'map-a', kind: 'map', name: 'Volkus', active: true, isOfficial: true },
  { id: 'crit-a', kind: 'critOp', name: 'Loot', active: true, isOfficial: true },
  { id: 'tac-a', kind: 'tacOp', name: 'Retrieval', active: true, isOfficial: true },
];

const makeMatch = (id: string, yourTeamId: string, opponentTeamId: string, result: 'WIN' | 'LOSS' | 'DRAW', createdAt: string): MatchRecord => ({
  id,
  matchDate: null,
  yourTeamId,
  opponentTeamId,
  opponentName: `Opponent ${id}`,
  mapId: 'map-a',
  opponentScore: 12,
  critOpId: 'crit-a',
  critOpScore: 4,
  tacOpId: 'tac-a',
  tacOpScore: 5,
  killOpScore: 3,
  primaryCategory: 'tacOp',
  notes: `Notes ${id}`,
  createdAt,
  updatedAt: createdAt,
  calculated: { yourScore: 15, primaryScore: 3, margin: result === 'WIN' ? 3 : result === 'LOSS' ? -3 : 0, result },
});

function renderApp() {
  const records = [
    makeMatch('a-1', 'team-a', 'team-b', 'WIN', '2026-09-11T00:00:00.000Z'),
    makeMatch('a-2', 'team-a', 'team-b', 'LOSS', '2026-09-10T00:00:00.000Z'),
    makeMatch('b-1', 'team-b', 'team-a', 'DRAW', '2026-09-09T00:00:00.000Z'),
  ];
  const repository: MatchRepository = {
    list: vi.fn(async () => records),
    get: vi.fn(),
    create: vi.fn(async (_input: MatchInput) => records[0]!),
    update: vi.fn(async (id: string, _input: MatchInput) => records.find((record) => record.id === id)!),
    delete: vi.fn(async () => true),
    getSource: vi.fn(),
  };
  const lookupRepository = {
    list: vi.fn(async (kind: LookupValue['kind']) => lookups.filter((value) => value.kind === kind)),
    get: vi.fn(),
    resolve: vi.fn(),
  };
  render(<App startupRepository={{ connect: async () => ({ initializedAt: '', sqliteVersion: '' }) }} matchRepository={repository} lookupRepository={lookupRepository} />);
  return { records };
}

async function waitForLoaded() {
  await screen.findByText('Local storage ready');
  await waitFor(() => expect(screen.getAllByRole('button', { name: /Expand match details/ })).toHaveLength(3));
  await screen.findByRole('button', { name: /Expand matchups for Sanctifiers/ });
}

describe('layout redesign structure and behavior', () => {
  it('keeps game activity and renders the four named analytics sections', async () => {
    renderApp();
    await waitForLoaded();

    expect(screen.getByRole('heading', { name: 'Game activity' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Match results' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Category leaders' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Team performance' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Team summary' })).toBeInTheDocument();
    expect(screen.getByText('ALL TEAMS · 3 GAMES')).toBeInTheDocument();
  });

  it('keeps search and team filtering synchronized with the displayed data', async () => {
    renderApp();
    await waitForLoaded();

    fireEvent.change(screen.getByRole('textbox', { name: 'Search match history' }), { target: { value: 'a-1' } });
    expect(screen.getAllByRole('button', { name: /Expand match details/ })).toHaveLength(1);

    fireEvent.change(screen.getByRole('textbox', { name: 'Search match history' }), { target: { value: '' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter analytics and match history by team' }), { target: { value: 'team-b' } });
    await waitFor(() => expect(screen.getByText('PATHFINDERS · 1 GAME')).toBeInTheDocument());
    expect(screen.getAllByRole('button', { name: /Expand match details/ })).toHaveLength(1);
    expect(screen.getAllByText('Pathfinders').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Expand matchups for Sanctifiers/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Team performance' })).not.toBeInTheDocument();
  });

  it('searches matches by Tac Op and Crit Op names', async () => {
    renderApp();
    await waitForLoaded();
    const search = screen.getByRole('textbox', { name: 'Search match history' });

    fireEvent.change(search, { target: { value: 'retrieval' } });
    expect(screen.getAllByRole('button', { name: /Expand match details/ })).toHaveLength(3);

    fireEvent.change(search, { target: { value: 'loot' } });
    expect(screen.getAllByRole('button', { name: /Expand match details/ })).toHaveLength(3);
  });

  it('preserves match expansion and edit-button event separation', async () => {
    renderApp();
    await waitForLoaded();

    const firstRow = screen.getAllByRole('button', { name: /Expand match details for Sanctifiers/ })[0]!;
    fireEvent.click(firstRow);
    expect(screen.getByText('Notes a-1')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit match' })[0]!);
    expect(await screen.findByRole('heading', { name: 'Edit match' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close form' }));
    expect(screen.getByRole('button', { name: /Collapse match details for Sanctifiers/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps click and keyboard activation for team summary matchups', async () => {
    renderApp();
    await waitForLoaded();

    fireEvent.click(screen.getByRole('button', { name: /Expand matchups for Sanctifiers/ }));
    expect(screen.getByText('MATCHUPS')).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('button', { name: /Expand matchups for Pathfinders/ }), { key: 'Enter' });
    expect(screen.getAllByText('MATCHUPS')).toHaveLength(2);
  });
});
