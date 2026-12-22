// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import type { MatchRecord } from '../src/repositories/match-repository';
import type { MatchInput } from '../src/domain/match';
import type { LookupValue } from '../src/domain/lookups';

afterEach(cleanup);
const lookups: LookupValue[] = [
  { id: 'team-a', kind: 'team', name: 'Sanctifiers', active: true, isOfficial: true }, { id: 'team-b', kind: 'team', name: 'Pathfinders', active: true, isOfficial: true },
  { id: 'map-a', kind: 'map', name: 'Volkus', active: true, isOfficial: true }, { id: 'crit-a', kind: 'critOp', name: 'Loot', active: true, isOfficial: true }, { id: 'tac-a', kind: 'tacOp', name: 'Retrieval', active: true, isOfficial: true },
];
const record = (input: MatchInput): MatchRecord => ({ ...input, id: 'created', createdAt: '2026-09-11T00:00:00.000Z', updatedAt: '2026-09-11T00:00:00.000Z', calculated: { yourScore: 16, primaryScore: 3, margin: 1, result: 'WIN' } });

describe('match workflow acceptance', () => {
  it('submits the keyboard-friendly form and keeps Enter on Notes from inserting a newline', async () => {
    const created: MatchRecord[] = []; const create = vi.fn(async (input: MatchInput) => { const saved = record(input); created.push(saved); return saved; });
    const repository = { list: vi.fn(async () => created), get: vi.fn(), create, update: vi.fn(), delete: vi.fn(), getSource: vi.fn() };
    const lookupRepository = { list: vi.fn(async (kind: LookupValue['kind']) => lookups.filter((value) => value.kind === kind)), get: vi.fn(), resolve: vi.fn() };
    render(<App startupRepository={{ connect: async () => ({ initializedAt: '', sqliteVersion: '' }) }} matchRepository={repository} lookupRepository={lookupRepository} />);
    await screen.findByText('Local storage ready');
    expect(screen.getByRole('button', { name: /Add match/ })).not.toHaveAttribute('data-tooltip');
    expect(screen.getByRole('button', { name: 'Calculator' })).not.toHaveAttribute('data-tooltip');
    fireEvent.click(screen.getByRole('button', { name: /Add match/ }));
    // The lazy form module is transformed on demand in jsdom. This checks the
    // completed keyboard workflow, not development-module loading latency.
    await screen.findByRole('dialog', { name: 'Add match' }, { timeout: 10_000 });
    await screen.findByRole('button', { name: 'Confirm' }, { timeout: 10_000 });
    fireEvent.change(document.getElementById('match-yourTeamId')!, { target: { value: 'team-a' } }); fireEvent.change(document.getElementById('match-opponentTeamId')!, { target: { value: 'team-b' } }); fireEvent.change(document.getElementById('match-mapId')!, { target: { value: 'map-a' } }); fireEvent.change(document.getElementById('match-critOpId')!, { target: { value: 'crit-a' } }); fireEvent.change(document.getElementById('match-tacOpId')!, { target: { value: 'tac-a' } }); fireEvent.change(document.getElementById('match-opponentScore')!, { target: { value: '15' } }); fireEvent.change(document.getElementById('match-critOpScore')!, { target: { value: '2' } }); fireEvent.change(document.getElementById('match-tacOpScore')!, { target: { value: '6' } }); fireEvent.change(document.getElementById('match-killOpScore')!, { target: { value: '5' } });
    const notes = document.getElementById('match-notes')!;
    expect(notes.closest('label')).toHaveClass('form-field--wide');
    notes.focus(); fireEvent.keyDown(notes, { key: 'Enter' }); expect(document.activeElement).toBe(document.getElementById('match-confirm'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' })); await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ opponentScore: 15, critOpScore: 2, tacOpScore: 6, killOpScore: 5, primaryCategory: 'tacOp' }))); expect(screen.getAllByText('Sanctifiers').length).toBeGreaterThan(0);
    expect(document.querySelector('.match-list')?.querySelectorAll('[data-tooltip], [title]')).toHaveLength(0);
  }, 20_000);
});
