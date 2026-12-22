export type LatestSaveQueue<T> = {
  schedule(value: T): void;
  flush(value?: T): Promise<void>;
  dispose(): void;
};

/** Serializes saves and always writes the newest snapshot after an older
 * write completes. This prevents out-of-order bridge calls from regressing
 * workspace state. */
export function createLatestSaveQueue<T>(save: (value: T) => Promise<void>, onError: (error: unknown) => void, delay = 250): LatestSaveQueue<T> {
  let latest: T | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writePromise: Promise<void> | undefined;
  let disposed = false;

  const drain = async (immediate = false): Promise<void> => {
    if (disposed) return;
    if (immediate && timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (writePromise) {
      await writePromise;
      if (immediate && latest !== undefined) await drain(true);
      return;
    }
    if (latest === undefined) return;
    const snapshot = latest;
    latest = undefined;
    writePromise = (async () => {
      try {
        await save(snapshot);
      } catch (error) {
        // Keep the latest revision dirty, but do not spin on a failed write.
        // A subsequent edit or explicit flush is the next retry opportunity.
        if (!disposed) {
          if (latest === undefined) latest = snapshot;
          onError(error);
        }
        throw error;
      }
    })();
    try {
      await writePromise;
    } finally {
      writePromise = undefined;
    }
    if (latest !== undefined && !disposed) {
      if (immediate) await drain(true);
      else timer = setTimeout(() => { timer = undefined; void drain().catch(() => undefined); }, delay);
    }
  };

  return {
    schedule(value) {
      if (disposed) return;
      latest = value;
      if (!writePromise && timer === undefined) {
        timer = setTimeout(() => { timer = undefined; void drain().catch(() => undefined); }, delay);
      }
    },
    flush(value) {
      if (disposed) return Promise.reject(new DOMException('Workspace save queue was disposed.', 'AbortError'));
      if (value !== undefined) latest = value;
      return drain(true);
    },
    dispose() {
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      latest = undefined;
    },
  };
}
