// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { CALCULATOR_ENGINE_CACHE_VERSION } from '../src/domain/calculator/cache';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CalculatorWorkspace } from '../src/app/CalculatorWorkspace';
import { createDefaultWorkspace } from '../src/domain/calculator/defaults';
import { rememberTabChance } from '../src/domain/calculator/tab-title-chance';
import { calculatorInputKey } from '../src/domain/calculator/input-key';
import { calculatorWorkspaceSchema } from '../src/domain/calculator/validation';
import type { CalculatorRepository } from '../src/repositories/calculator-repository';
import type { CalculatorWorkspace as Workspace } from '../src/domain/calculator/types';
import type { calculateCalculatorRequest } from '../src/workers/calculator.worker';
import { SqliteCalculatorWorkspaceRepository } from '../src/infrastructure/tauri/sqlite-calculator-repository';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function repository() {
  return {
    workspace: { loadWorkspace: vi.fn(async (): Promise<Workspace | null> => null), saveWorkspace: vi.fn(async (_workspace: Workspace): Promise<void> => undefined), archiveAndResetWorkspace: vi.fn(async (): Promise<void> => undefined) },
    recent: { list: vi.fn(async () => []), append: vi.fn(), trim: vi.fn() },
    pins: { list: vi.fn(async () => []), create: vi.fn(), update: vi.fn(), delete: vi.fn(), reorder: vi.fn() },
    weapons: { list: vi.fn(async () => []), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    targets: { list: vi.fn(async () => []), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
  } satisfies CalculatorRepository;
}

async function advance(ms = 300) {
  await act(async () => { await Promise.resolve(); });
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('workspace hydration and persistence lifecycle', () => {
  it('restores percentages for inactive and manual tabs before any worker calculation', async () => {
    const stored = createDefaultWorkspace();
    stored.tabs[0]!.name = 'My weapon'; stored.tabs[0]!.nameSource = 'manual';
    stored.tabs[0]!.shoot.attacks[0]!.target.rules = [{ id: 'reduceDamage', parameters: { roll: 4, threshold: 3 }, mode: 'all' }];
    stored.tabs[0] = rememberTabChance(stored.tabs[0]!, 'shoot', calculatorInputKey(stored.tabs[0]!), 0.42);
    const second = structuredClone(stored.tabs[0]!); second.id = 'inactive'; second.mode = 'fight'; second.name = 'Fight title';
    stored.tabs.push(rememberTabChance(second, 'fight', calculatorInputKey(second), 0));
    const repo = repository(); repo.workspace.loadWorkspace.mockResolvedValue(calculatorWorkspaceSchema.parse(JSON.parse(JSON.stringify(stored))));
    vi.stubGlobal('Worker', undefined);
    render(<CalculatorWorkspace repository={repo} />);
    await advance();
    expect(screen.getByRole('tab', { name: /^My weapon - 42%/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Fight title - 0%/ })).toBeInTheDocument();
    expect(repo.workspace.saveWorkspace).not.toHaveBeenCalled();
  });
  it.each([' {broken JSON\n', JSON.stringify({ ...createDefaultWorkspace(), schemaVersion: 99 })])('preserves rejected raw storage byte for byte: %s', async (raw) => {
    const rows = [{ schema_version: 99, workspace_json: raw, pinned_panel_open: 1, pinned_panel_width: 248, window_json: '{}' }];
    const execute = vi.fn(async () => ({ rowsAffected: 1 }));
    const repo: CalculatorRepository = { ...repository(), workspace: new SqliteCalculatorWorkspaceRepository(async () => ({ select: async <T,>() => rows as T, execute })) };
    render(<CalculatorWorkspace repository={repo} />);
    await advance(1000);
    expect(screen.getByRole('alert')).toHaveTextContent('It has not been changed');
    expect(execute).not.toHaveBeenCalled();
    expect(rows[0]!.workspace_json).toBe(raw);
  });

  it('never saves after a failed load and permits a corrected row to be retried', async () => {
    const repo = repository();
    repo.workspace.loadWorkspace.mockRejectedValueOnce(new Error('Corrupt workspace JSON'));
    render(<CalculatorWorkspace repository={repo} />);
    await advance();
    expect(repo.workspace.saveWorkspace).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Corrupt workspace JSON');
    const restored = createDefaultWorkspace();
    restored.tabs[0]!.name = 'Recovered tab';
    restored.tabs[0]!.nameSource = 'manual';
    repo.workspace.loadWorkspace.mockResolvedValue(restored);
    fireEvent.click(screen.getByRole('button', { name: 'Retry workspace load' }));
    await advance();
    expect(screen.getByRole('tab', { name: /Recovered tab/ })).toBeInTheDocument();
    expect(repo.workspace.saveWorkspace).not.toHaveBeenCalled();
  });

  it('refreshes saved automatic names to the three-line format when hydrating', async () => {
    const repo = repository();
    const stored = createDefaultWorkspace();
    stored.tabs[0]!.name = 'Shoot\n4 4+ 3/4 - 8w 4+';
    repo.workspace.loadWorkspace.mockResolvedValue(stored);
    render(<CalculatorWorkspace repository={repo} />);
    await advance(1000);
    expect(screen.getByRole('tab')).toHaveAccessibleName('Shoot 4 4+ 3/4 - 8w 4+ Unnamed - Unnamed');
    expect(repo.workspace.saveWorkspace).toHaveBeenCalledTimes(1);
    expect(repo.workspace.saveWorkspace.mock.calls[0]![0].tabs[0]!.name).toBe('Shoot\n4 4+ 3/4 - 8w 4+\nUnnamed - Unnamed');
  });

  it('withholds editable controls until a delayed load finishes and avoids an unchanged rewrite', async () => {
    const repo = repository();
    const pending = deferred<Workspace | null>();
    repo.workspace.loadWorkspace.mockReturnValue(pending.promise);
    render(<CalculatorWorkspace repository={repo} />);
    expect(screen.queryByRole('button', { name: 'Add calculator tab' })).not.toBeInTheDocument();
    const stored = createDefaultWorkspace();
    stored.tabs[0]!.name = 'Saved tab';
    stored.tabs[0]!.nameSource = 'manual';
    await act(async () => pending.resolve(stored));
    await advance();
    expect(screen.getByRole('tab', { name: /Saved tab/ })).toBeInTheDocument();
    expect(repo.workspace.saveWorkspace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Add calculator tab' }));
    await advance();
    expect(repo.workspace.saveWorkspace).toHaveBeenCalledTimes(1);
    expect(repo.workspace.saveWorkspace.mock.calls[0]![0].tabs).toHaveLength(2);
  });

  it('ignores obsolete repository loads and keeps the new repository gated', async () => {
    const oldRepo = repository();
    const oldLoad = deferred<Workspace | null>();
    oldRepo.workspace.loadWorkspace.mockReturnValue(oldLoad.promise);
    const nextRepo = repository();
    const nextLoad = deferred<Workspace | null>();
    nextRepo.workspace.loadWorkspace.mockReturnValue(nextLoad.promise);
    const view = render(<CalculatorWorkspace repository={oldRepo} />);
    view.rerender(<CalculatorWorkspace repository={nextRepo} />);
    await act(async () => oldLoad.resolve(createDefaultWorkspace()));
    await advance();
    expect(screen.queryByRole('button', { name: 'Add calculator tab' })).not.toBeInTheDocument();
    expect(nextRepo.workspace.saveWorkspace).not.toHaveBeenCalled();
    await act(async () => nextLoad.resolve(null));
    await advance();
    expect(nextRepo.workspace.saveWorkspace).toHaveBeenCalledTimes(1);
    expect(oldRepo.workspace.saveWorkspace).not.toHaveBeenCalled();
  });

  it('keeps failed saves dirty and retries unchanged content without an automatic loop', async () => {
    const repo = repository();
    repo.workspace.saveWorkspace.mockRejectedValueOnce(new Error('Disk full'));
    render(<CalculatorWorkspace repository={repo} />);
    await advance(1000);
    expect(repo.workspace.saveWorkspace).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toHaveTextContent('Disk full');
    fireEvent.click(screen.getByRole('button', { name: 'Retry workspace save' }));
    await advance();
    expect(repo.workspace.saveWorkspace).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Retry workspace save' })).not.toBeInTheDocument();
  });

  it('only resets after deliberate confirmation and a successful archive, then rehydrates', async () => {
    const repo = repository();
    repo.workspace.loadWorkspace.mockRejectedValue(new Error('Unsupported schema'));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<CalculatorWorkspace repository={repo} />);
    await advance();
    fireEvent.click(screen.getByRole('button', { name: 'Archive and reset workspace' }));
    expect(repo.workspace.archiveAndResetWorkspace).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    repo.workspace.archiveAndResetWorkspace.mockRejectedValueOnce(new Error('Archive unavailable'));
    fireEvent.click(screen.getByRole('button', { name: 'Archive and reset workspace' }));
    await advance();
    expect(screen.getByRole('alert')).toHaveTextContent('Archive unavailable');
    expect(repo.workspace.saveWorkspace).not.toHaveBeenCalled();
    const archive = deferred<void>();
    repo.workspace.archiveAndResetWorkspace.mockReturnValueOnce(archive.promise);
    fireEvent.click(screen.getByRole('button', { name: 'Archive and reset workspace' }));
    await advance();
    expect(screen.getByRole('button', { name: 'Retry workspace load' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Archive and reset workspace' })).toBeDisabled();
    repo.workspace.loadWorkspace.mockResolvedValue(null);
    await act(async () => archive.resolve());
    await advance();
    expect(screen.getByRole('button', { name: 'Add calculator tab' })).toBeInTheDocument();
    expect(repo.workspace.saveWorkspace).toHaveBeenCalledTimes(1);
  });

  it('cancels a pending autosave when a ready repository is replaced', async () => {
    const oldRepo = repository();
    oldRepo.workspace.loadWorkspace.mockResolvedValue(createDefaultWorkspace());
    const view = render(<CalculatorWorkspace repository={oldRepo} />);
    await advance();
    fireEvent.click(screen.getByRole('button', { name: 'Add calculator tab' }));
    const nextRepo = repository();
    const pending = deferred<Workspace | null>();
    nextRepo.workspace.loadWorkspace.mockReturnValue(pending.promise);
    view.rerender(<CalculatorWorkspace repository={nextRepo} />);
    await advance();
    expect(screen.queryByRole('button', { name: 'Add calculator tab' })).not.toBeInTheDocument();
    expect(oldRepo.workspace.saveWorkspace).not.toHaveBeenCalled();
    expect(nextRepo.workspace.saveWorkspace).not.toHaveBeenCalled();
    await act(async () => pending.resolve(null));
    await advance();
    expect(nextRepo.workspace.saveWorkspace.mock.lastCall![0].tabs).toHaveLength(1);
  });

  it('persists a reversion that supersedes an in-flight edit', async () => {
    const repo = repository();
    repo.workspace.loadWorkspace.mockResolvedValue(createDefaultWorkspace());
    const pending = deferred<void>();
    repo.workspace.saveWorkspace.mockImplementationOnce(() => pending.promise);
    render(<CalculatorWorkspace repository={repo} />);
    await advance();
    fireEvent.click(screen.getByRole('button', { name: 'Obscured' }));
    await advance();
    expect(repo.workspace.saveWorkspace).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Obscured' }));
    await act(async () => pending.resolve());
    await advance();
    expect(repo.workspace.saveWorkspace).toHaveBeenCalledTimes(2);
    expect(repo.workspace.saveWorkspace.mock.lastCall![0]).toEqual(createDefaultWorkspace());
  });

  it('waits for an already-started bridge save before replacement hydration', async () => {
    const repo = repository();
    let stored = createDefaultWorkspace();
    repo.workspace.loadWorkspace.mockImplementation(async () => stored);
    const write = deferred<void>();
    repo.workspace.saveWorkspace.mockImplementation(async (snapshot) => { await write.promise; stored = snapshot; });
    const view = render(<CalculatorWorkspace repository={repo} />);
    await advance();
    fireEvent.click(screen.getByRole('button', { name: 'Add calculator tab' }));
    await advance();
    const replacement = repository();
    replacement.workspace.loadWorkspace.mockImplementation(async () => stored);
    view.rerender(<CalculatorWorkspace repository={replacement} />);
    await advance();
    expect(replacement.workspace.loadWorkspace).not.toHaveBeenCalled();
    await act(async () => write.resolve());
    await advance();
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(replacement.workspace.saveWorkspace).not.toHaveBeenCalled();
  });

  it('offers worker startup recovery without crashing render or losing inputs', async () => {
    let attempts = 0;
    class StartWorker {
      constructor() { attempts += 1; throw new Error('Worker unavailable'); }
    }
    vi.stubGlobal('Worker', StartWorker);
    render(<CalculatorWorkspace />);
    expect(screen.getByRole('alert')).toHaveTextContent('Worker unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Add calculator tab' }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry calculation worker' }));
    expect(attempts).toBe(2);
    expect(screen.getAllByRole('tab')).toHaveLength(2);
  });

  it('allocates resources in Strict Mode effect setup, calculates, saves, and terminates every worker', async () => {
    const instances: FakeWorker[] = [];
    class FakeWorker {
      terminated = false;
      posts = 0;
      listeners = new Map<string, (event: MessageEvent) => void>();
      constructor() { instances.push(this); }
      addEventListener(type: string, listener: (event: MessageEvent) => void) { this.listeners.set(type, listener); }
      removeEventListener(type: string) { this.listeners.delete(type); }
      postMessage(request: Parameters<typeof calculateCalculatorRequest>[0]) {
        expect(this.terminated).toBe(false);
        this.posts += 1;
        setTimeout(() => this.listeners.get('message')?.({ data: { ok: true, requestId: (request as { requestId: string }).requestId, engine: 'rust', cacheVersion: CALCULATOR_ENGINE_CACHE_VERSION, mode: 'shoot', display: { mode: 'shoot', killProbability: 0, expectedDamage: 0, health: [[8, 1]], sections: [] }, referenceResult: { attacks: [], combined: {} } } } as MessageEvent), 0);
      }
      terminate() { this.terminated = true; }
    }
    vi.stubGlobal('Worker', FakeWorker);
    const repo = repository();
    const view = render(<StrictMode><CalculatorWorkspace repository={repo} /></StrictMode>);
    await advance();
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(instances.some((worker) => worker.posts > 0 && !worker.terminated)).toBe(true);
    expect(screen.getByLabelText(/Kill probability:/)).toBeInTheDocument();
    expect(repo.workspace.saveWorkspace).toHaveBeenCalledTimes(1);
    await advance();
    expect(repo.workspace.saveWorkspace.mock.lastCall![0].tabs[0]!.titleChances?.shoot?.probability).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Add calculator tab' }));
    await advance();
    expect(repo.workspace.saveWorkspace.mock.lastCall![0].tabs).toHaveLength(2);
    view.unmount();
    expect(instances.every((worker) => worker.terminated)).toBe(true);
  });
});

// Preserve preset fixtures while the browser QA exercises the real styled dialogs.
vi.mock('../src/app/CalculatorDialog', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/app/CalculatorDialog')>();
  return { ...actual, requestCalculatorDialog: (title: string, value?: string) => Promise.resolve(value === undefined ? (window.confirm(title) ? 'confirmed' : null) : window.prompt(title, value)) };
});

