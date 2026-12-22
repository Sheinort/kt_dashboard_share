import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => {
  const handlers = new Map<string, (event?: { payload?: unknown }) => void>();
  const state: { created: number; options: Array<Record<string, unknown>>; existing: any; failNext: boolean; holdReady: boolean } = { created: 0, options: [], existing: undefined, failNext: false, holdReady: false };
  class MockWebviewWindow {
    label: string;
    constructor(label: string, options: Record<string, unknown>) {
      this.label = label;
      state.created += 1;
      state.options.push(options);
      state.existing = this;
      setTimeout(() => {
        if (state.failNext) {
          state.failNext = false;
          state.existing = undefined;
          handlers.get('tauri://error')?.({ payload: 'native refused' });
          return;
        }
        handlers.get('tauri://created')?.();
        if (!state.holdReady) handlers.get('calculator://ready')?.();
      }, 0);
    }
    static async getByLabel() {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return state.existing;
    }
    async once(event: string, handler: (event?: { payload?: unknown }) => void) {
      handlers.set(event, handler);
      return () => handlers.delete(event);
    }
    visible = false;
    minimized = false;
    close = vi.fn(async () => { this.visible = false; });
    async isVisible() { return this.visible; }
    async isMinimized() { return this.minimized; }
    show = vi.fn(async () => { this.visible = true; });
    unminimize = vi.fn(async () => { this.minimized = false; });
    setFocus = vi.fn(async () => undefined);
    async destroy() { if (state.existing === this) state.existing = undefined; }
  }
  return { handlers, state, MockWebviewWindow };
});

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }));
vi.mock('@tauri-apps/api/webviewWindow', () => ({ WebviewWindow: native.MockWebviewWindow }));
vi.mock('@tauri-apps/api/window', () => ({
  availableMonitors: async () => [{
    position: { x: 1500, y: 0 },
    size: { width: 2560, height: 1600 },
    workArea: { position: { x: 1500, y: 0 }, size: { width: 2560, height: 1500 } },
    scaleFactor: 1.5,
  }],
  primaryMonitor: async () => ({
    position: { x: 1500, y: 0 },
    size: { width: 2560, height: 1600 },
    workArea: { position: { x: 1500, y: 0 }, size: { width: 2560, height: 1500 } },
    scaleFactor: 1.5,
  }),
}));

function installExistingWindow(options: { visible?: boolean; minimized?: boolean; failCloseOnce?: boolean } = {}) {
  let visible = options.visible ?? false;
  let minimized = options.minimized ?? false;
  let failCloseOnce = options.failCloseOnce ?? false;
  const existing = {
    isVisible: vi.fn(async () => visible),
    isMinimized: vi.fn(async () => minimized),
    close: vi.fn(async () => {
      if (failCloseOnce) {
        failCloseOnce = false;
        throw new Error('close refused');
      }
      visible = false;
    }),
    show: vi.fn(async () => { visible = true; }),
    unminimize: vi.fn(async () => { minimized = false; }),
    setFocus: vi.fn(async () => undefined),
    hide: vi.fn(async () => { visible = false; }),
    destroy: vi.fn(async () => undefined),
  };
  native.state.existing = existing;
  return existing;
}

describe('calculator window creation', () => {
  beforeEach(() => {
    vi.resetModules();
    native.handlers.clear();
    native.state.created = 0;
    native.state.options.length = 0;
    native.state.existing = undefined;
    native.state.failNext = false;
    native.state.holdReady = false;
    vi.stubGlobal('window', { location: { href: 'tauri://localhost/index.html' }, localStorage: { getItem: () => null, setItem: () => undefined }, open: vi.fn() });
  });

  it('coalesces overlapping open requests and translates physical display geometry to logical options', async () => {
    const { openCalculatorWindow } = await import('../src/app/calculator-window');

    await Promise.all([openCalculatorWindow(), openCalculatorWindow()]);

    expect(native.state.created).toBe(1);
    const options = native.state.options[0]!;
    expect(options.width).toBeCloseTo(1280);
    expect(options.height).toBeCloseTo(900);
    expect(options.x).toBeCloseTo(1524 / 1.5);
    expect(options.y).toBeCloseTo(24 / 1.5);
    expect(options.resizable).toBe(true);
    expect(options.maximizable).toBe(true);
    expect(options.minWidth).toBe(480);
    expect(options.minHeight).toBe(360);
    expect(options.maxWidth).toBeUndefined();
    expect(options.maxHeight).toBeUndefined();
  });

  it('reports a native create failure and allows a clean retry', async () => {
    const { openCalculatorWindow } = await import('../src/app/calculator-window');
    native.state.failNext = true;

    await expect(openCalculatorWindow()).rejects.toThrow('native refused');
    await expect(openCalculatorWindow()).resolves.toBeUndefined();

    expect(native.state.created).toBe(2);
  });

  it('requests close for a visible existing window without hiding or destroying it directly', async () => {
    const { toggleCalculatorWindow } = await import('../src/app/calculator-window');
    const existing = installExistingWindow({ visible: true });

    await toggleCalculatorWindow();

    expect(existing.close).toHaveBeenCalledOnce();
    expect(existing.hide).not.toHaveBeenCalled();
    expect(existing.destroy).not.toHaveBeenCalled();
    expect(existing.show).not.toHaveBeenCalled();
  });

  it('shows and focuses a hidden existing window', async () => {
    const { toggleCalculatorWindow } = await import('../src/app/calculator-window');
    const existing = installExistingWindow();

    await toggleCalculatorWindow();

    expect(existing.close).not.toHaveBeenCalled();
    expect(existing.show).toHaveBeenCalledOnce();
    expect(existing.unminimize).toHaveBeenCalledOnce();
    expect(existing.setFocus).toHaveBeenCalledOnce();
    expect(native.state.created).toBe(0);
  });

  it('restores and focuses a visible minimized window instead of closing it', async () => {
    const { toggleCalculatorWindow } = await import('../src/app/calculator-window');
    const existing = installExistingWindow({ visible: true, minimized: true });

    await toggleCalculatorWindow();

    expect(existing.close).not.toHaveBeenCalled();
    expect(existing.show).toHaveBeenCalledOnce();
    expect(existing.unminimize).toHaveBeenCalledOnce();
    expect(existing.setFocus).toHaveBeenCalledOnce();
  });

  it('opens a window when none exists', async () => {
    const { toggleCalculatorWindow } = await import('../src/app/calculator-window');

    await toggleCalculatorWindow();

    expect(native.state.created).toBe(1);
    expect(native.state.existing.show).toHaveBeenCalledOnce();
  });

  it('recovers the toggle queue after close rejects', async () => {
    const { toggleCalculatorWindow } = await import('../src/app/calculator-window');
    const existing = installExistingWindow({ visible: true, failCloseOnce: true });

    await expect(toggleCalculatorWindow()).rejects.toThrow('close refused');
    await expect(toggleCalculatorWindow()).resolves.toBeUndefined();

    expect(existing.close).toHaveBeenCalledTimes(2);
    expect(existing.hide).not.toHaveBeenCalled();
  });

  it('serializes rapid toggles against the updated visibility state', async () => {
    const { toggleCalculatorWindow } = await import('../src/app/calculator-window');
    const existing = installExistingWindow({ visible: true });

    await Promise.all([toggleCalculatorWindow(), toggleCalculatorWindow()]);

    expect(existing.close).toHaveBeenCalledOnce();
    expect(existing.show).toHaveBeenCalledOnce();
    expect(existing.setFocus).toHaveBeenCalledOnce();
    expect(native.state.created).toBe(0);
  });

  it('joins an in-progress prewarm rather than creating a duplicate window', async () => {
    const { prewarmCalculatorWindow, toggleCalculatorWindow } = await import('../src/app/calculator-window');
    native.state.holdReady = true;
    const prewarming = prewarmCalculatorWindow();
    const toggling = toggleCalculatorWindow();

    await vi.waitFor(() => expect(native.state.created).toBe(1));
    expect(native.state.existing.show).not.toHaveBeenCalled();
    native.handlers.get('calculator://ready')?.();
    await Promise.all([prewarming, toggling]);

    expect(native.state.created).toBe(1);
    expect(native.state.existing.show).toHaveBeenCalledOnce();
  });
});
