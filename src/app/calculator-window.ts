import { isTauri } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { getCurrentWindow, availableMonitors, primaryMonitor, PhysicalPosition, PhysicalSize } from '@tauri-apps/api/window';
import { CALCULATOR_WINDOW_HEIGHT, CALCULATOR_WINDOW_MAX_HEIGHT, CALCULATOR_WINDOW_MAX_WIDTH, CALCULATOR_WINDOW_MIN_HEIGHT, CALCULATOR_WINDOW_MIN_WIDTH, CALCULATOR_WINDOW_WIDTH } from '../domain/calculator/defaults';
import type { CalculatorWindowState } from '../domain/calculator/types';
import { calculatorUrl } from './app-route';
import { performanceMark } from '../infrastructure/performance';

export const CALCULATOR_WINDOW_LABEL = 'calculator';
export const CALCULATOR_READY_EVENT = 'calculator://ready';
export const CALCULATOR_PREWARM_QUERY_PARAMETER = 'prewarm';
export const CALCULATOR_STANDALONE_QUERY_PARAMETER = 'standalone';
export const CALCULATOR_GEOMETRY_KEY = 'kill-team-calculator-geometry-v1';
const DASHBOARD_SHUTDOWN_REQUEST = 'dashboard://shutdown-request';
const DASHBOARD_SHUTDOWN_RESULT = 'dashboard://shutdown-result';
export const CALCULATOR_WINDOW_OPTIONS = {
  title: 'Kill Team Calculator',
  width: CALCULATOR_WINDOW_WIDTH,
  height: CALCULATOR_WINDOW_HEIGHT,
  minWidth: CALCULATOR_WINDOW_MIN_WIDTH,
  minHeight: CALCULATOR_WINDOW_MIN_HEIGHT,
  resizable: true,
  maximizable: true,
  minimizable: true,
  focus: true,
  visible: false,
  preventOverflow: true,
} as const;

type CalculatorLifecycle = 'not-started' | 'creating' | 'ready' | 'failed';
let lifecycle: CalculatorLifecycle = 'not-started';
let opening: Promise<WebviewWindow> | undefined;
let readyPromise: Promise<void> | undefined;
let readyResolve: (() => void) | undefined;
let readyReject: ((error: unknown) => void) | undefined;
let prewarmCancelled = false;
let hasShown = false;
let forceColdOpen = false;
let destroying: Promise<void> | undefined;
let calculatorToggleQueue: Promise<void> = Promise.resolve();

function browserCalculatorTab(): void {
  window.open(calculatorUrl(window.location.href, true), '_blank', 'noopener,noreferrer');
}

function readCachedGeometry(): CalculatorWindowState | undefined {
  try {
    const raw = window.localStorage.getItem(CALCULATOR_GEOMETRY_KEY);
    if (!raw) return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return undefined;
    const value = parsed as Partial<CalculatorWindowState>;
    const finite = (candidate: unknown): candidate is number => typeof candidate === 'number' && Number.isFinite(candidate);
    const hasPosition = finite(value.x) && finite(value.y);
    const hasSize = finite(value.width) && finite(value.height);
    if (!hasPosition && !hasSize) return undefined;
    const width = Math.round(Math.min(CALCULATOR_WINDOW_MAX_WIDTH, Math.max(CALCULATOR_WINDOW_MIN_WIDTH, hasSize ? value.width! : CALCULATOR_WINDOW_WIDTH)));
    const height = Math.round(Math.min(CALCULATOR_WINDOW_MAX_HEIGHT, Math.max(CALCULATOR_WINDOW_MIN_HEIGHT, hasSize ? value.height! : CALCULATOR_WINDOW_HEIGHT)));
    return { ...(hasPosition ? { x: value.x!, y: value.y! } : {}), width, height };
  } catch {
    return undefined;
  }
}

function saveCachedGeometry(geometry: CalculatorWindowState): void {
  try { window.localStorage.setItem(CALCULATOR_GEOMETRY_KEY, JSON.stringify({ x: geometry.x, y: geometry.y, width: geometry.width, height: geometry.height })); } catch { /* optional presentation cache */ }
}

function intersectsMonitor(geometry: CalculatorWindowState, monitor: Awaited<ReturnType<typeof availableMonitors>>[number]): boolean {
  if (geometry.x === undefined || geometry.y === undefined) return false;
  const scale = Number.isFinite(monitor.scaleFactor) && monitor.scaleFactor > 0 ? monitor.scaleFactor : 1;
  const visibleWidth = Math.min(geometry.x + geometry.width * scale, monitor.position.x + monitor.size.width) - Math.max(geometry.x, monitor.position.x);
  const visibleHeight = Math.min(geometry.y + geometry.height * scale, monitor.position.y + monitor.size.height) - Math.max(geometry.y, monitor.position.y);
  return visibleWidth >= 120 && visibleHeight >= 80;
}

type LogicalWindowGeometry = CalculatorWindowState;

function physicalWindowSize(monitor: Awaited<ReturnType<typeof availableMonitors>>[number] | undefined, requested: Pick<CalculatorWindowState, 'width' | 'height'>): { width: number; height: number } {
  const scaleFactor = monitor && Number.isFinite(monitor.scaleFactor) && monitor.scaleFactor > 0 ? monitor.scaleFactor : 1;
  const requestedWidth = requested.width * scaleFactor;
  const requestedHeight = requested.height * scaleFactor;
  const availableWidth = monitor ? Math.max(1, monitor.workArea.size.width - 48) : requestedWidth;
  const availableHeight = monitor ? Math.max(1, monitor.workArea.size.height - 48) : requestedHeight;
  const scale = Math.min(1, availableWidth / requestedWidth, availableHeight / requestedHeight);
  return { width: Math.round(requestedWidth * scale), height: Math.round(requestedHeight * scale) };
}

function clampedPhysicalPosition(x: number, y: number, width: number, monitor: Awaited<ReturnType<typeof availableMonitors>>[number]) {
  const area = monitor.workArea;
  return {
    x: Math.min(Math.max(x, area.position.x - width + 120), area.position.x + area.size.width - 120),
    y: Math.min(Math.max(y, area.position.y), area.position.y + area.size.height - 80),
  };
}

async function finalGeometry(): Promise<LogicalWindowGeometry> {
  const cached = readCachedGeometry();
  const monitors = await availableMonitors();
  const cachedMonitor = cached && monitors.find((monitor) => intersectsMonitor(cached, monitor));
  const monitor = cachedMonitor ?? await primaryMonitor() ?? monitors[0];
  const scaleFactor = monitor && Number.isFinite(monitor.scaleFactor) && monitor.scaleFactor > 0 ? monitor.scaleFactor : 1;
  const requestedSize = { width: cached?.width ?? CALCULATOR_WINDOW_WIDTH, height: cached?.height ?? CALCULATOR_WINDOW_HEIGHT };
  const size = physicalWindowSize(monitor, requestedSize);
  const width = size.width / scaleFactor;
  const height = size.height / scaleFactor;
  const startX = cachedMonitor && cached ? cached.x! : monitor ? monitor.workArea.position.x + 24 : undefined;
  const startY = cachedMonitor && cached ? cached.y! : monitor ? monitor.workArea.position.y + 24 : undefined;
  const position = monitor && startX !== undefined && startY !== undefined
    ? clampedPhysicalPosition(startX, startY, size.width, monitor)
    : undefined;
  return {
    width,
    height,
    ...(position ? { x: position.x / scaleFactor, y: position.y / scaleFactor } : {}),
  };
}

function calculatorEntryUrl(prewarm: boolean): string {
  const url = calculatorUrl(window.location.href, true);
  const parsed = new URL(url);
  if (prewarm) parsed.searchParams.set(CALCULATOR_PREWARM_QUERY_PARAMETER, '1');
  return parsed.toString();
}

function createReadySignal(): Promise<void> {
  readyPromise = new Promise<void>((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  void readyPromise.catch(() => undefined);
  return readyPromise;
}

function withDeadline<T>(promise: Promise<T>, message: string, milliseconds = 15000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), milliseconds);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, (error: unknown) => { clearTimeout(timer); reject(error); });
  });
}

async function ensureCalculatorWindow(prewarm: boolean): Promise<WebviewWindow> {
  if (opening) return opening;
  let createdWindow: WebviewWindow | undefined;
  const creation = (async () => {
    if (destroying) await destroying;
    // Reserve `opening` before this first lookup so overlapping prewarm/open
    // requests share the same native lookup and creation operation.
    const existing = forceColdOpen ? undefined : await withDeadline(WebviewWindow.getByLabel(CALCULATOR_WINDOW_LABEL), 'Timed out while finding the calculator window.');
    if (existing) return existing;

    lifecycle = 'creating';
    if (!readyPromise) createReadySignal();
    performanceMark('calculator-prewarm-created-start', { prewarm });
    const geometry = await finalGeometry();
    const created = new WebviewWindow(CALCULATOR_WINDOW_LABEL, {
      ...CALCULATOR_WINDOW_OPTIONS,
      width: geometry.width,
      height: geometry.height,
      minWidth: Math.min(CALCULATOR_WINDOW_MIN_WIDTH, geometry.width),
      minHeight: Math.min(CALCULATOR_WINDOW_MIN_HEIGHT, geometry.height),
      url: calculatorEntryUrl(prewarm),
      ...(geometry.x !== undefined && geometry.y !== undefined ? { x: geometry.x, y: geometry.y } : {}),
    });
    createdWindow = created;
    let resolveCreation!: () => void;
    let rejectCreation!: (error: Error) => void;
    const creationEvent = new Promise<void>((resolve, reject) => { resolveCreation = resolve; rejectCreation = reject; });
    const unlistenCreated = await created.once('tauri://created', () => resolveCreation());
    const unlistenError = await created.once('tauri://error', (event) => rejectCreation(new Error(`Calculator window could not be created: ${String(event.payload)}`)));
    const unlistenReady = await created.once(CALCULATOR_READY_EVENT, () => {
      lifecycle = 'ready';
      readyResolve?.();
      performanceMark('calculator-prewarm-ready');
    });
    try {
      await withDeadline(creationEvent, 'Timed out while creating the calculator window.');
    } catch (error) {
      unlistenCreated();
      unlistenError();
      unlistenReady();
      throw error;
    }
    unlistenCreated();
    unlistenError();
    performanceMark('calculator-window-created', { prewarm });
    forceColdOpen = false;
    return created;
  })().catch(async (error: unknown) => {
    lifecycle = 'failed';
    readyReject?.(error);
    if (createdWindow) {
      try { await createdWindow.destroy(); } catch { /* the next retry will reconcile against the native label */ }
      resetCalculatorLifecycleAfterDestroy();
    }
    throw error;
  });
  opening = creation;
  try {
    return await creation;
  } finally {
    if (opening === creation) opening = undefined;
  }
}

function resetCalculatorLifecycleAfterDestroy(): void {
  lifecycle = 'not-started';
  opening = undefined;
  readyPromise = undefined;
  readyResolve = undefined;
  readyReject = undefined;
  prewarmCancelled = false;
  forceColdOpen = true;
}

async function showCalculatorWindow(existing: boolean): Promise<void> {
  const windowInstance = await ensureCalculatorWindow(false);
  if (lifecycle === 'creating' && readyPromise) {
    try {
      await withDeadline(readyPromise, 'Calculator window did not finish starting in time.');
    } catch (error) {
      forceColdOpen = true;
      try { await (await WebviewWindow.getByLabel(CALCULATOR_WINDOW_LABEL))?.destroy(); } catch { /* next open can retry if native destruction fails */ }
      resetCalculatorLifecycleAfterDestroy();
      throw error;
    }
  }
  await windowInstance.show();
  await windowInstance.unminimize();
  await windowInstance.setFocus();
  performanceMark('calculator-window-shown', { existing });
  if (!hasShown) {
    hasShown = true;
    performanceMark('calculator-first-shown');
  }
}

export function scheduleCalculatorPrewarm(): Promise<void> {
  if (!isTauri() || prewarmCancelled || lifecycle !== 'not-started') return Promise.resolve();
  return prewarmCalculatorWindow();
}

export async function prewarmCalculatorWindow(): Promise<void> {
  if (!isTauri() || prewarmCancelled || lifecycle === 'ready' || lifecycle === 'creating') return;
  performanceMark('calculator-prewarm-requested');
  createReadySignal();
  try {
    await ensureCalculatorWindow(true);
    await withDeadline(readyPromise!, 'Calculator window did not become ready in time.');
  } catch {
    // A prewarm failure is a cold-open fallback, not a dashboard failure.
    lifecycle = 'failed';
    forceColdOpen = true;
    try { await (await WebviewWindow.getByLabel(CALCULATOR_WINDOW_LABEL))?.destroy(); } catch { /* a later explicit open can retry */ }
    resetCalculatorLifecycleAfterDestroy();
  }
}

export function cancelCalculatorPrewarm(): void {
  if (lifecycle === 'not-started') prewarmCancelled = true;
}

export async function installDashboardShutdownCoordinator(onError: (error: unknown) => void): Promise<() => void> {
  if (!isTauri()) return () => undefined;
  const current = getCurrentWindow();
  let closeAllowed = false;
  let closePending = false;
  const unlistenClose = await current.onCloseRequested((event) => {
    if (closeAllowed) return;
    event.preventDefault();
    if (closePending) return;
    closePending = true;
    void (async () => {
      let unlistenResult: (() => void) | undefined;
      try {
        const calculator = await WebviewWindow.getByLabel(CALCULATOR_WINDOW_LABEL);
        if (!calculator) {
          closeAllowed = true;
          await current.close();
          return;
        }
        const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        let resolveResponse!: (payload: { requestId: string; ok: boolean; error?: string }) => void;
        const response = new Promise<{ requestId: string; ok: boolean; error?: string }>((resolve) => { resolveResponse = resolve; });
        unlistenResult = await listen<{ requestId: string; ok: boolean; error?: string }>(DASHBOARD_SHUTDOWN_RESULT, ({ payload }) => {
          if (payload.requestId === requestId) resolveResponse(payload);
        });
        await emitTo(CALCULATOR_WINDOW_LABEL, DASHBOARD_SHUTDOWN_REQUEST, { requestId });
        const result = await withDeadline(response, 'The calculator did not finish saving before dashboard shutdown.');
        if (!result.ok) throw new Error(result.error || 'Calculator workspace could not be saved.');
        closeAllowed = true;
        await current.close();
      } catch (error) {
        onError(error);
      } finally {
        unlistenResult?.();
        closePending = false;
      }
    })();
  });
  return unlistenClose;
}

export async function restoreCalculatorWindow(
  geometry: CalculatorWindowState,
  onGeometry: (next: CalculatorWindowState) => void,
  onClose: (latest: CalculatorWindowState) => Promise<void>,
  options: { show?: boolean; /** @deprecated Restored workspace geometry is now applied unconditionally. */ geometryApplied?: boolean; keepAlive?: boolean; onReady?: () => void; onCloseError?: (error: unknown) => void } = {},
): Promise<() => void> {
  if (!isTauri()) return () => undefined;
  const current = getCurrentWindow();
  let latest = { ...geometry };
  const monitors = await availableMonitors();
  const savedPosition = geometry.x !== undefined && geometry.y !== undefined ? { x: geometry.x, y: geometry.y } : undefined;
  const savedMonitor = savedPosition && monitors.find((monitor) => intersectsMonitor({ ...geometry, ...savedPosition }, monitor));
  const monitor = savedMonitor ?? await primaryMonitor() ?? monitors[0];
  const scaleFactor = monitor && Number.isFinite(monitor.scaleFactor) && monitor.scaleFactor > 0 ? monitor.scaleFactor : 1;
  const size = physicalWindowSize(monitor, geometry);
  await current.setSize(new PhysicalSize(size.width, size.height));
  latest = { ...latest, width: Math.round(size.width / scaleFactor), height: Math.round(size.height / scaleFactor) };
  if (monitor) {
    const startX = savedMonitor && savedPosition ? savedPosition.x : monitor.workArea.position.x + 24;
    const startY = savedMonitor && savedPosition ? savedPosition.y : monitor.workArea.position.y + 24;
    const position = clampedPhysicalPosition(startX, startY, size.width, monitor);
    latest = { ...latest, x: position.x, y: position.y };
    await current.setPosition(new PhysicalPosition(position.x, position.y));
  }
  try {
    const actualPosition = await current.outerPosition();
    latest = { ...latest, x: actualPosition.x, y: actualPosition.y };
  } catch { /* the persisted geometry remains a fallback when native inspection is unavailable */ }
  saveCachedGeometry(latest);
  const unlistenMove = await current.onMoved(({ payload }) => { latest = { ...latest, x: payload.x, y: payload.y }; saveCachedGeometry(latest); onGeometry(latest); });
  const unlistenResize = await current.onResized(async ({ payload }) => {
    try {
      const factor = await current.scaleFactor();
      const scale = Number.isFinite(factor) && factor > 0 ? factor : 1;
      latest = { ...latest, width: Math.round(payload.width / scale), height: Math.round(payload.height / scale) };
      saveCachedGeometry(latest);
      onGeometry(latest);
    } catch { /* a resize can still be retried on the next event or close */ }
  });
  let closeInFlight = false;
  let closeFlush: Promise<void> | undefined;
  const persistLatestSnapshot = async () => {
    if (closeFlush) return closeFlush;
    saveCachedGeometry(latest);
    const currentFlush = onClose(latest);
    closeFlush = currentFlush;
    try { await currentFlush; } finally { if (closeFlush === currentFlush) closeFlush = undefined; }
  };
  const unlistenShutdown = await current.listen<{ requestId: string }>(DASHBOARD_SHUTDOWN_REQUEST, ({ payload }) => {
    void persistLatestSnapshot().then(
      () => emitTo('main', DASHBOARD_SHUTDOWN_RESULT, { requestId: payload.requestId, ok: true }),
      (error: unknown) => emitTo('main', DASHBOARD_SHUTDOWN_RESULT, { requestId: payload.requestId, ok: false, error: error instanceof Error ? error.message : String(error) }),
    );
  });
  const unlistenClose = await current.onCloseRequested((event) => {
    const keepAlive = options.keepAlive !== false;
    if (closeInFlight) {
      if (keepAlive) event.preventDefault();
      return;
    }
    closeInFlight = true;
    if (!keepAlive) {
      // Standalone close must not destroy the only recoverable copy before the
      // newest workspace revision has finished saving.
      event.preventDefault();
      void persistLatestSnapshot().then(() => current.destroy()).catch(async (error: unknown) => {
        options.onCloseError?.(error);
        try { await current.show(); await current.setFocus(); } catch { /* keep the persistence error visible when possible */ }
      }).finally(() => { closeInFlight = false; });
      return;
    }
    event.preventDefault();
    const persistence = persistLatestSnapshot().catch((error: unknown) => {
      options.onCloseError?.(error);
    });
    void current.hide().then(async () => {
      await persistence;
      closeInFlight = false;
    }, async () => {
      // If the platform cannot hide the window, destroy it and make the next
      // open ignore the stale native window and readiness state.
      forceColdOpen = true;
      await persistence;
      const destruction = Promise.resolve().then(() => current.destroy()).catch(() => undefined);
      const recovery = destruction.then(() => {
        if (destroying === recovery) destroying = undefined;
        resetCalculatorLifecycleAfterDestroy();
      });
      destroying = recovery;
      void recovery;
      closeInFlight = false;
    });
  });
  options.onReady?.();
  performanceMark('calculator-ready');
  void current.emit(CALCULATOR_READY_EVENT);
  if (options.show !== false) {
    await current.show();
    await current.setFocus();
    performanceMark('calculator-window-shown', { existing: false });
    if (!hasShown) {
      hasShown = true;
      performanceMark('calculator-first-shown');
    }
  }
  return () => { unlistenMove(); unlistenResize(); unlistenClose(); unlistenShutdown(); };
}

export function openCalculatorWindow(): Promise<void> {
  if (!isTauri()) {
    browserCalculatorTab();
    return Promise.resolve();
  }
  if (opening) return opening.then(() => showCalculatorWindow(true));
  return showCalculatorWindow(lifecycle === 'ready');
}

async function toggleNativeCalculatorWindow(): Promise<void> {
  // Join a creation/prewarm already in progress before inspecting native state.
  // In particular, a prewarmed WebView is not safe to show until it reports ready.
  if (destroying) await destroying;
  if (opening) await opening;
  if (lifecycle === 'creating' && readyPromise) {
    await withDeadline(readyPromise, 'Calculator window did not finish starting in time.');
  }
  if (destroying) await destroying;

  const existing = forceColdOpen
    ? undefined
    : await withDeadline(WebviewWindow.getByLabel(CALCULATOR_WINDOW_LABEL), 'Timed out while finding the calculator window.');
  if (!existing) {
    await openCalculatorWindow();
    return;
  }

  // A minimized window is treated as an open request, even if the platform
  // reports it as visible: restore and focus it rather than closing it.
  const minimized = await existing.isMinimized();
  const visible = await existing.isVisible();
  if (visible && !minimized) {
    // Use the native close request so restoreCalculatorWindow's existing
    // onCloseRequested handler can save the latest workspace before hiding.
    await existing.close();
    return;
  }

  await existing.show();
  await existing.unminimize();
  await existing.setFocus();
  performanceMark('calculator-window-shown', { existing: true });
}

/**
 * Toggle the native calculator through its normal close/save lifecycle.
 * Browser preview intentionally retains openCalculatorWindow's new-tab behavior:
 * its noopener/noreferrer tab has no safe cross-tab handle to inspect or toggle.
 */
export function toggleCalculatorWindow(): Promise<void> {
  if (!isTauri()) {
    browserCalculatorTab();
    return Promise.resolve();
  }

  const operation = calculatorToggleQueue.then(() => toggleNativeCalculatorWindow());
  // Keep the queue usable after a rejected close/open so the next toggle can retry.
  calculatorToggleQueue = operation.catch(() => undefined);
  return operation;
}
