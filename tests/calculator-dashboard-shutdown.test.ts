import { beforeEach, describe, expect, it, vi } from 'vitest';

const shutdown = vi.hoisted(() => {
  const listeners = new Map<string, Set<(event: { payload: any }) => void>>();
  const state: { closeHandler?: (event: { preventDefault: () => void }) => void; calculatorExists: boolean; response?: { ok: boolean; error?: string }; close: ReturnType<typeof vi.fn> } = { calculatorExists: true, close: vi.fn(async () => undefined) };
  const fire = (event: string, payload: unknown) => {
    listeners.get(event)?.forEach((handler) => handler({ payload }));
  };
  return { listeners, state, fire };
});

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (event: string, handler: (event: { payload: any }) => void) => {
    const handlers = shutdown.listeners.get(event) ?? new Set();
    handlers.add(handler);
    shutdown.listeners.set(event, handlers);
    return () => handlers.delete(handler);
  },
  emitTo: async (target: string, _event: string, payload: { requestId: string }) => {
    if (target === 'calculator') {
      queueMicrotask(() => shutdown.fire('dashboard://shutdown-result', { requestId: payload.requestId, ...shutdown.state.response }));
    }
  },
}));
vi.mock('@tauri-apps/api/webviewWindow', () => ({ WebviewWindow: { getByLabel: async () => shutdown.state.calculatorExists ? {} : undefined } }));
vi.mock('@tauri-apps/api/window', () => ({
  availableMonitors: async () => [],
  getCurrentWindow: () => ({
    onCloseRequested: async (handler: (event: { preventDefault: () => void }) => void) => { shutdown.state.closeHandler = handler; return () => undefined; },
    close: shutdown.state.close,
  }),
}));

describe('dashboard shutdown coordination', () => {
  beforeEach(() => {
    vi.resetModules();
    shutdown.listeners.clear();
    shutdown.state.calculatorExists = true;
    shutdown.state.response = { ok: true };
    shutdown.state.closeHandler = undefined;
    shutdown.state.close.mockClear();
  });

  it('waits for the calculator workspace flush before closing the dashboard', async () => {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const current = getCurrentWindow();
    const onError = vi.fn();
    const { installDashboardShutdownCoordinator } = await import('../src/app/calculator-window');
    await installDashboardShutdownCoordinator(onError);
    const event = { preventDefault: vi.fn() };

    shutdown.state.closeHandler?.(event);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(current.close).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });

  it('keeps the dashboard open when the calculator cannot flush', async () => {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const current = getCurrentWindow();
    shutdown.state.response = { ok: false, error: 'database unavailable' };
    const onError = vi.fn();
    const { installDashboardShutdownCoordinator } = await import('../src/app/calculator-window');
    await installDashboardShutdownCoordinator(onError);
    const event = { preventDefault: vi.fn() };

    shutdown.state.closeHandler?.(event);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(current.close).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'database unavailable' }));
  });
});
