import { invoke, isTauri } from '@tauri-apps/api/core';

type PerformanceDetail = Record<string, string | number | boolean | undefined>;
export type PerformanceEvent = {
  name: string;
  timestamp: number;
  detail?: PerformanceDetail;
};

const MAX_EVENTS = 512;
const events: PerformanceEvent[] = [];
let tracingEnabledCache: boolean | undefined;
let timelineEntriesSinceClear = 0;
const NATIVE_MILESTONES: Readonly<Record<string, string>> = {
  'calculator-prewarm-requested': 'calculator-prewarm-requested',
  'calculator-window-created': 'calculator-prewarm-created',
  'calculator-prewarm-ready': 'calculator-ready',
  'calculator-first-shown': 'calculator-first-shown',
};

export function isPerformanceTracingEnabled(): boolean {
  if (tracingEnabledCache !== undefined) return tracingEnabledCache;
  if (typeof window === 'undefined') return false;
  try {
    tracingEnabledCache = new URLSearchParams(window.location.search).get('perf') === '1'
      || window.localStorage.getItem('kill-team-performance') === '1';
  } catch {
    tracingEnabledCache = false;
  }
  return tracingEnabledCache;
}

function pruneTimelineIfNeeded(): void {
  timelineEntriesSinceClear += 1;
  if (timelineEntriesSinceClear < MAX_EVENTS) return;
  try { performance.clearMarks(); performance.clearMeasures(); } catch { /* tracing must stay non-fatal */ }
  timelineEntriesSinceClear = 0;
}

/** Opt-in marks for production desktop traces. Enable with `?perf=1`. */
export function performanceMark(name: string, detail?: PerformanceDetail): void {
  if (!isPerformanceTracingEnabled() || typeof performance === 'undefined') return;
  performance.mark(name, detail ? { detail } : undefined);
  const timestamp = performance.timeOrigin + performance.now();
  events.push({ name, timestamp, ...(detail ? { detail } : {}) });
  if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
  pruneTimelineIfNeeded();
  const nativeMilestone = NATIVE_MILESTONES[name];
  if (nativeMilestone && typeof window !== 'undefined' && isTauri()) {
    void invoke('mark_startup_timing', { milestone: nativeMilestone, frontendEpochMs: timestamp }).catch(() => undefined);
  }
}

export function performanceMeasure(name: string, startMark: string, endMark?: string): void {
  if (!isPerformanceTracingEnabled() || typeof performance === 'undefined') return;
  try {
    const measurement = performance.measure(name, startMark, endMark);
    events.push({ name: `measure:${name}`, timestamp: performance.timeOrigin + performance.now(), detail: { startMark, ...(endMark ? { endMark } : {}), durationMs: measurement.duration } });
    if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
    pruneTimelineIfNeeded();
  } catch {
    // A missing mark should never affect the application.
  }
}

/** Return a bounded copy so diagnostics cannot mutate the live collector. */
export function getPerformanceEvents(): PerformanceEvent[] {
  return events.map((event) => ({ ...event, ...(event.detail ? { detail: { ...event.detail } } : {}) }));
}

export function clearPerformanceEvents(): void {
  events.length = 0;
  timelineEntriesSinceClear = 0;
  if (typeof performance !== 'undefined') {
    try { performance.clearMarks(); performance.clearMeasures(); } catch { /* diagnostics only */ }
  }
}

/** Export the cross-WebView-friendly trace format used by release profiling. */
export function exportPerformanceTrace(): string {
  return JSON.stringify({ version: 2, frontendClock: { unit: 'unix-epoch-milliseconds', timeOrigin: typeof performance === 'undefined' ? undefined : performance.timeOrigin }, events: getPerformanceEvents() });
}

export async function collectPerformanceTrace(surface: 'dashboard' | 'calculator'): Promise<string> {
  const exporter = await import('./performance-download');
  return exporter.collectPerformanceTrace(surface);
}

export async function downloadPerformanceTrace(surface: 'dashboard' | 'calculator'): Promise<void> {
  const exporter = await import('./performance-download');
  return exporter.downloadPerformanceTrace(surface);
}
