import { useEffect, useRef, useState } from 'react';
import { createDefaultWorkspace } from '../domain/calculator/defaults';
import { distinctTabNames } from '../domain/calculator/profile-identity';
import type { CalculatorWorkspace } from '../domain/calculator/types';
import type { CalculatorRepository } from '../repositories/calculator-repository';
import { performanceMark } from '../infrastructure/performance';
import { createLatestSaveQueue, type LatestSaveQueue } from './latest-save-queue';

export type WorkspaceHydration = 'loading' | 'ready-existing' | 'ready-empty' | 'recoverable-error';
type Session = {
  repository: CalculatorRepository | null;
  generation: number;
  lifetime: { active: boolean };
  hydration: WorkspaceHydration;
  loadError: string;
  queue: LatestSaveQueue<CalculatorWorkspace> | null;
};
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
const contentKey = (workspace: CalculatorWorkspace) => JSON.stringify({ ...workspace, window: undefined });

/** The hydration session owns its queue. Failed reads never grant write access. */
export function useWorkspacePersistence(repository: CalculatorRepository | null) {
  const [workspace, setWorkspace] = useState(createDefaultWorkspace);
  const latestWorkspace = useRef(workspace);
  latestWorkspace.current = workspace;
  const [generation, setGeneration] = useState(0);
  const [session, setSession] = useState<Session | null>(null);
  const [saveError, setSaveError] = useState('');
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const lastScheduledContent = useRef<string | null>(null);
  const inFlightWrite = useRef<Promise<void> | null>(null);
  const resetPending = useRef(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    const owner: Session = { repository, generation, lifetime: { active: true }, hydration: repository ? 'loading' : 'ready-empty', loadError: '', queue: null };
    lastScheduledContent.current = null;
    setSavedKey(null);
    setSaveError('');
    resetPending.current = false;
    setResetting(false);
    const initial = createDefaultWorkspace();
    latestWorkspace.current = initial;
    setWorkspace(initial);
    if (repository) {
      owner.queue = createLatestSaveQueue(async (snapshot) => {
        const write = repository.workspace.saveWorkspace(snapshot);
        inFlightWrite.current = write;
        try {
          await write;
        } finally {
          if (inFlightWrite.current === write) inFlightWrite.current = null;
        }
        if (owner.lifetime.active) {
          setSavedKey(JSON.stringify(snapshot));
          setSaveError('');
        }
      }, (error) => { if (owner.lifetime.active) setSaveError(errorMessage(error)); });
      performanceMark('calculator-workspace-read-start');
      const precedingWrite = inFlightWrite.current;
      const load = async () => {
        // A bridge write already sent cannot be cancelled. Let it settle before
        // a replacement repository (possibly over the same database) hydrates.
        if (precedingWrite) await precedingWrite.catch(() => undefined);
        if (!owner.lifetime.active) return null;
        return repository.workspace.loadWorkspace();
      };
      void load().then((stored) => {
        if (!owner.lifetime.active) return;
        const loaded = stored ?? initial;
        const hydrated = { ...loaded, tabs: distinctTabNames(loaded.tabs) };
        latestWorkspace.current = hydrated;
        setWorkspace(hydrated);
        lastScheduledContent.current = stored ? contentKey(stored) : null;
        setSavedKey(stored ? JSON.stringify(stored) : null);
        owner.hydration = stored ? 'ready-existing' : 'ready-empty';
        performanceMark('calculator-workspace-read');
        performanceMark('calculator-workspace-read-end');
        setSession({ ...owner });
      }, (error: unknown) => {
        if (!owner.lifetime.active) return;
        performanceMark('calculator-workspace-read-error');
        owner.hydration = 'recoverable-error';
        owner.loadError = errorMessage(error);
        setSession({ ...owner });
      });
    }
    setSession(owner);
    return () => {
      owner.lifetime.active = false;
      owner.queue?.dispose();
    };
  }, [repository, generation]);

  const current = session?.repository === repository && session.generation === generation ? session : null;
  const hydration: WorkspaceHydration = current?.hydration ?? (repository ? 'loading' : 'ready-empty');
  const ready = hydration === 'ready-existing' || hydration === 'ready-empty';
  const saveQueue = ready ? current?.queue ?? null : null;
  const key = contentKey(workspace);

  useEffect(() => {
    if (!saveQueue || lastScheduledContent.current === key) return;
    // Track scheduling separately from success, including reversions while a
    // previous revision is queued/in flight. Failed revisions remain retryable.
    lastScheduledContent.current = key;
    saveQueue.schedule(latestWorkspace.current);
  }, [key, saveQueue]);

  const retryLoad = () => { if (!resetPending.current) setGeneration((value) => value + 1); };
  const resetWorkspace = async () => {
    if (!current || !repository || !repository.workspace.archiveAndResetWorkspace || hydration !== 'recoverable-error' || resetPending.current) return;
    resetPending.current = true;
    setResetting(true);
    try {
      await repository.workspace.archiveAndResetWorkspace();
      if (current.lifetime.active) setGeneration((value) => value + 1);
    } catch (error) {
      if (current.lifetime.active) setSession({ ...current, loadError: `Reset failed; stored workspace retained: ${errorMessage(error)}` });
    } finally {
      if (current.lifetime.active) { resetPending.current = false; setResetting(false); }
    }
  };

  return {
    workspace, setWorkspace, latestWorkspace, hydration, ready, saveQueue,
    loadError: current?.loadError ?? '', saveError,
    dirty: Boolean(repository && ready && savedKey !== JSON.stringify(workspace)),
    retryLoad, resetting, resetWorkspace,
    retrySave: () => { void saveQueue?.flush(latestWorkspace.current).catch(() => undefined); },
  };
}
