import { getPerformanceEvents } from './performance';
import { invoke, isTauri } from '@tauri-apps/api/core';

export async function collectPerformanceTrace(surface: 'dashboard' | 'calculator'): Promise<string> {
  let nativeStartupTiming: unknown;
  if (typeof window !== 'undefined' && isTauri()) {
    try { nativeStartupTiming = await invoke('read_startup_timing'); } catch { /* native timing is optional */ }
  }
  return JSON.stringify({
    version: 2,
    surface,
    frontendClock: { unit: 'unix-epoch-milliseconds', timeOrigin: typeof performance === 'undefined' ? undefined : performance.timeOrigin },
    nativeStartupTiming,
    events: getPerformanceEvents(),
  }, null, 2);
}



export async function downloadPerformanceTrace(surface: 'dashboard' | 'calculator'): Promise<void> {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  try {
    const trace = await collectPerformanceTrace(surface);
    const url = URL.createObjectURL(new Blob([trace], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `kill-team-${surface}-performance-${new Date().toISOString().replaceAll(':', '-')}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch { /* diagnostic export is optional and must not affect app behavior */ }
}
