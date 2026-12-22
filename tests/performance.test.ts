import { describe, expect, it, vi } from 'vitest';

describe('opt-in performance diagnostics', () => {
  it('does no User Timing work when tracing was not enabled at startup', async () => {
    vi.resetModules();
    vi.stubGlobal('window', { location: { search: '' }, localStorage: { getItem: () => null } });
    const diagnostics = await import('../src/infrastructure/performance');

    expect(diagnostics.isPerformanceTracingEnabled()).toBe(false);
    diagnostics.performanceMark('not-recorded');
    expect(diagnostics.getPerformanceEvents()).toEqual([]);
    expect(performance.getEntriesByName('not-recorded', 'mark')).toHaveLength(0);
    vi.unstubAllGlobals();
  });

  it('records span duration while keeping both exported and User Timing buffers bounded', async () => {
    vi.resetModules();
    vi.stubGlobal('window', { location: { search: '?perf=1' }, localStorage: { getItem: () => null } });
    const diagnostics = await import('../src/infrastructure/performance');
    diagnostics.clearPerformanceEvents();
    diagnostics.performanceMark('span-start');
    diagnostics.performanceMark('span-end');
    diagnostics.performanceMeasure('sample-span', 'span-start', 'span-end');
    expect(diagnostics.getPerformanceEvents().find((event) => event.name === 'measure:sample-span')?.detail?.durationMs).toEqual(expect.any(Number));

    for (let index = 0; index < 1200; index += 1) diagnostics.performanceMark(`bounded-${index}`);
    expect(diagnostics.getPerformanceEvents()).toHaveLength(512);
    expect(performance.getEntriesByType('mark').length).toBeLessThanOrEqual(512);
    vi.unstubAllGlobals();
  });
});
