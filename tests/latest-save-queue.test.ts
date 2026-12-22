import { describe, expect, it, vi } from 'vitest';
import { createLatestSaveQueue } from '../src/app/latest-save-queue';

describe('latest workspace save queue', () => {
  it('retains the newest queued revision when an older in-flight save fails', async () => {
    let reject!: (error: Error) => void;
    const failed = new Promise<void>((_resolve, no) => { reject = no; });
    const save = vi.fn(async (_value: string): Promise<void> => undefined).mockImplementationOnce(() => failed);
    const queue = createLatestSaveQueue(save, () => undefined);
    const first = queue.flush('old');
    const rejection = expect(first).rejects.toThrow('Unavailable');
    queue.schedule('new');
    reject(new Error('Unavailable'));
    await rejection;
    await queue.flush();
    expect(save.mock.calls).toEqual([['old'], ['new']]);
    queue.dispose();
  });
  it('reports a failed flush and retains the failed value for explicit retry', async () => {
    const save = vi.fn(async (_value: string) => undefined).mockRejectedValueOnce(new Error('Disk full'));
    const onError = vi.fn();
    const queue = createLatestSaveQueue(save, onError, 0);
    await expect(queue.flush('unsaved')).rejects.toThrow('Disk full');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(save).toHaveBeenCalledTimes(1);
    await queue.flush();
    expect(save.mock.calls).toEqual([['unsaved'], ['unsaved']]);
    expect(onError).toHaveBeenCalledTimes(1);
    queue.dispose();
    queue.dispose();
  });

  it('cancels queued writes on disposal while allowing an already started write to settle', async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const save = vi.fn(async (_value: string) => pending);
    const queue = createLatestSaveQueue(save, () => undefined, 0);
    const flush = queue.flush('started');
    queue.schedule('obsolete');
    queue.dispose();
    release();
    await flush;
    expect(save.mock.calls).toEqual([['started']]);
    await expect(queue.flush('after disposal')).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('waits for an older write and then persists the newest snapshot', async () => {
    const writes: string[] = [];
    let release!: () => void;
    const firstWrite = new Promise<void>((resolve) => { release = resolve; });
    const queue = createLatestSaveQueue(async (value: string) => {
      writes.push(value);
      if (value === 'old') await firstWrite;
    }, () => undefined, 0);

    queue.schedule('old');
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    queue.schedule('new');
    const flushed = queue.flush();
    release();
    await flushed;
    expect(writes).toEqual(['old', 'new']);
    queue.dispose();
  });
});
