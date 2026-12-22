import { describe, expect, it, vi } from 'vitest';

const tauriMocks = vi.hoisted(() => ({
  closeHandler: undefined as ((event: { preventDefault: () => void }) => void | Promise<void>) | undefined,
  resizeHandler: undefined as ((event: { payload: { width: number; height: number } }) => void | Promise<void>) | undefined,
  position: { x: 42, y: 67 },
  monitors: [] as Array<{ position: { x: number; y: number }; size: { width: number; height: number }; workArea: { position: { x: number; y: number }; size: { width: number; height: number } }; scaleFactor: number }>,
  hide: vi.fn(async () => undefined),
  destroy: vi.fn(async () => undefined),
  show: vi.fn(async () => undefined),
  setSize: vi.fn(async (_size: { width: number; height: number }) => undefined),
  setPosition: vi.fn(async (_position: { x: number; y: number }) => undefined),
}));

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }));
vi.mock('@tauri-apps/api/webviewWindow', () => ({ WebviewWindow: class WebviewWindow {} }));
vi.mock('@tauri-apps/api/window', () => ({
  availableMonitors: vi.fn(async () => tauriMocks.monitors),
  primaryMonitor: vi.fn(async () => tauriMocks.monitors[0]),
  PhysicalPosition: class PhysicalPosition { constructor(public x: number, public y: number) {} },
  PhysicalSize: class PhysicalSize { constructor(public width: number, public height: number) {} },
  getCurrentWindow: () => ({
    onMoved: vi.fn(async () => () => undefined),
    onResized: vi.fn(async (handler: (event: { payload: { width: number; height: number } }) => void | Promise<void>) => { tauriMocks.resizeHandler = handler; return () => undefined; }),
    scaleFactor: vi.fn(async () => 1.5),
    listen: vi.fn(async () => () => undefined),
    onCloseRequested: vi.fn(async (handler: (event: { preventDefault: () => void }) => void | Promise<void>) => { tauriMocks.closeHandler = handler; return () => undefined; }),
    hide: tauriMocks.hide,
    destroy: tauriMocks.destroy,
    show: tauriMocks.show,
    setFocus: vi.fn(async () => undefined),
    setSize: tauriMocks.setSize,
    setPosition: tauriMocks.setPosition,
    outerPosition: vi.fn(async () => tauriMocks.position),
    emit: vi.fn(async () => undefined),
  }),
}));

describe('calculator window close lifecycle', () => {
  it('hides immediately without waiting for persistence so reopen stays warm', async () => {
    const { restoreCalculatorWindow } = await import('../src/app/calculator-window');
    const persistence = new Promise<void>(() => undefined);

    await restoreCalculatorWindow({ width: 1024, height: 768 }, () => undefined, async () => { await persistence; }, { geometryApplied: true, show: false });
    const event = { preventDefault: vi.fn() };

    await tauriMocks.closeHandler?.(event);

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(tauriMocks.hide).toHaveBeenCalledOnce();
    expect(tauriMocks.destroy).not.toHaveBeenCalled();
  });

  it('deduplicates repeated close requests while hide is in flight', async () => {
    vi.clearAllMocks();
    const { restoreCalculatorWindow } = await import('../src/app/calculator-window');
    let releaseHide!: () => void;
    tauriMocks.hide.mockImplementationOnce(() => new Promise<undefined>((resolve) => { releaseHide = () => resolve(undefined); }));
    const onClose = vi.fn(async (): Promise<void> => {});

    await restoreCalculatorWindow({ width: 1024, height: 768 }, () => undefined, onClose, { geometryApplied: true, show: false });
    const firstEvent = { preventDefault: vi.fn() };
    const secondEvent = { preventDefault: vi.fn() };

    tauriMocks.closeHandler?.(firstEvent);
    tauriMocks.closeHandler?.(secondEvent);

    expect(firstEvent.preventDefault).toHaveBeenCalledOnce();
    expect(secondEvent.preventDefault).toHaveBeenCalledOnce();
    expect(tauriMocks.hide).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();

    releaseHide();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(tauriMocks.destroy).not.toHaveBeenCalled();
  });

  it('flushes again on each close after reopening the retained window', async () => {
    vi.clearAllMocks();
    const { restoreCalculatorWindow } = await import('../src/app/calculator-window');
    const onClose = vi.fn(async (): Promise<void> => {});
    await restoreCalculatorWindow({ width: 1024, height: 768 }, () => undefined, onClose, { geometryApplied: true, show: false });

    for (let index = 0; index < 2; index += 1) {
      const event = { preventDefault: vi.fn() };
      tauriMocks.closeHandler?.(event);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(event.preventDefault).toHaveBeenCalledOnce();
    }

    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('destroys the embedded window when hide rejects so a later open can recover cold', async () => {
    vi.clearAllMocks();
    const { restoreCalculatorWindow } = await import('../src/app/calculator-window');
    tauriMocks.hide.mockRejectedValueOnce(new Error('hide failed'));
    const onClose = vi.fn(async (): Promise<void> => {});

    await restoreCalculatorWindow({ width: 1024, height: 768 }, () => undefined, onClose, { geometryApplied: true, show: false });
    const event = { preventDefault: vi.fn() };
    tauriMocks.closeHandler?.(event);

    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(tauriMocks.hide).toHaveBeenCalledOnce();
    expect(tauriMocks.destroy).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('waits for the latest save before destroying a standalone calculator', async () => {
    vi.clearAllMocks();
    const { restoreCalculatorWindow } = await import('../src/app/calculator-window');
    let releaseSave!: () => void;
    const onClose = vi.fn(() => new Promise<void>((resolve) => { releaseSave = resolve; }));

    await restoreCalculatorWindow({ width: 1024, height: 768 }, () => undefined, onClose, { geometryApplied: true, show: false, keepAlive: false });
    const event = { preventDefault: vi.fn() };

    await tauriMocks.closeHandler?.(event);

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
    expect(tauriMocks.destroy).not.toHaveBeenCalled();
    expect(tauriMocks.hide).not.toHaveBeenCalled();

    releaseSave();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(tauriMocks.destroy).toHaveBeenCalledOnce();
  });

  it('keeps the standalone calculator open and reports a failed close flush', async () => {
    vi.clearAllMocks();
    const { restoreCalculatorWindow } = await import('../src/app/calculator-window');
    const onCloseError = vi.fn();
    const onClose = vi.fn(async () => { throw new Error('disk unavailable'); });
    await restoreCalculatorWindow({ width: 1024, height: 768 }, () => undefined, onClose, { geometryApplied: true, show: false, keepAlive: false, onCloseError });
    const event = { preventDefault: vi.fn() };

    await tauriMocks.closeHandler?.(event);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(tauriMocks.destroy).not.toHaveBeenCalled();
    expect(tauriMocks.show).toHaveBeenCalledOnce();
    expect(onCloseError).toHaveBeenCalledWith(expect.objectContaining({ message: 'disk unavailable' }));
  });

  it('persists resized dimensions in logical units for later restoration', async () => {
    vi.clearAllMocks();
    const { restoreCalculatorWindow } = await import('../src/app/calculator-window');
    const onGeometry = vi.fn();
    await restoreCalculatorWindow({ width: 1280, height: 900 }, onGeometry, async () => undefined, { show: false });

    await tauriMocks.resizeHandler?.({ payload: { width: 1920, height: 1350 } });

    expect(onGeometry).toHaveBeenCalledWith(expect.objectContaining({ width: 1280, height: 900 }));
  });

  it('replaces stale restored coordinates with the native position actually applied', async () => {
    vi.clearAllMocks();
    const { CALCULATOR_GEOMETRY_KEY, restoreCalculatorWindow } = await import('../src/app/calculator-window');
    const values = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) } });
    tauriMocks.position = { x: -240, y: 91 };
    values.set(CALCULATOR_GEOMETRY_KEY, JSON.stringify({ x: 999, y: 999 }));

    await restoreCalculatorWindow({ width: 1024, height: 768, x: 999, y: 999 }, () => undefined, async () => undefined, { geometryApplied: true, show: false });

    expect(JSON.parse(values.get(CALCULATOR_GEOMETRY_KEY) ?? '{}')).toEqual({ x: -240, y: 91, width: 1024, height: 768 });
    vi.unstubAllGlobals();
  });

  it('fits the calculator to a small work area and falls back from an off-screen saved position', async () => {
    vi.clearAllMocks();
    const { restoreCalculatorWindow } = await import('../src/app/calculator-window');
    tauriMocks.monitors = [{ position: { x: 0, y: 0 }, size: { width: 1000, height: 800 }, workArea: { position: { x: 0, y: 0 }, size: { width: 1000, height: 700 } }, scaleFactor: 1.25 }];

    await restoreCalculatorWindow({ width: 1280, height: 900, x: -2000, y: -1200 }, () => undefined, async () => undefined, { geometryApplied: false, show: false });

    expect(tauriMocks.setSize).toHaveBeenCalledOnce();
    expect(tauriMocks.setSize.mock.calls[0]?.[0]).toMatchObject({ width: 927, height: 652 });
    expect(tauriMocks.setPosition).toHaveBeenCalledWith(expect.objectContaining({ x: 24, y: 24 }));
  });
});
