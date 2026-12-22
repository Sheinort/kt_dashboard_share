import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import viteConfig, { findStartupGraphViolations, startupBundleAudit } from '../vite.config';

const directories: string[] = [];
afterEach(() => { for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true }); });

describe('bundle reporting without numeric size caps', () => {
  it('keeps generated project evidence outside the development watcher', () => {
    expect(viteConfig.server?.watch?.ignored).toEqual(expect.arrayContaining([
      '**/.project-verification/**', '**/docs/verification/**', '**/.test-temp/**',
    ]));
  });

  it('retains the dashboard/calculator architectural boundaries', () => {
    expect(findStartupGraphViolations(['/src/app/App.tsx'], ['/src/app/CalculatorWorkspace.tsx'])).toEqual([]);
    expect(findStartupGraphViolations([
      '/node_modules/recharts/chart.js', '/src/workers/calculator.worker.ts', '/src/app/CalculatorForms.tsx',
    ], ['/node_modules/recharts/chart.js', '/src/app/AnalyticsPanel.tsx'])).toEqual([
      'Recharts entered the dashboard critical graph.',
      'The calculator worker entered the dashboard critical graph.',
      'Calculator workspace/forms entered the dashboard critical graph.',
      'Recharts entered the calculator critical graph.',
      'Dashboard analytics entered the calculator critical graph.',
    ]);
  });

  it('reports sizes beyond every former cap without failing the build', () => {
    const output = mkdtempSync(join(tmpdir(), 'kill-team-bundle-report-'));
    directories.push(output);
    mkdirSync(join(output, 'assets'));
    const files = {
      'assets/dashboard.js': randomBytes(200_000),
      'assets/calculator.js': randomBytes(200_000),
      'assets/calculator.worker.js': randomBytes(160_000),
      'assets/calculator.css': Buffer.alloc(80_000, 'x'),
      'assets/engine.wasm': Buffer.alloc(1_600_000),
    };
    for (const [file, contents] of Object.entries(files)) writeFileSync(join(output, file), contents);
    const chunk = (fileName: string) => ({ fileName, isEntry: true, facadeModuleId: null, bytes: 0, gzipBytes: 0, imports: [], dynamicImports: [] });
    writeFileSync(join(output, 'bundle-report.json'), JSON.stringify({
      version: 1,
      entries: {
        dashboard: { fileName: 'assets/dashboard.js', staticGraph: ['assets/dashboard.js'] },
        calculator: { fileName: 'assets/calculator.js', staticGraph: ['assets/calculator.js'] },
      },
      chunks: [chunk('assets/dashboard.js'), chunk('assets/calculator.js')],
    }));
    const hook = startupBundleAudit().writeBundle;
    if (typeof hook !== 'function') throw new Error('Expected the report write hook.');
    expect(() => Reflect.apply(hook, {}, [{ dir: output }, { 'bundle-report.json': {} }])).not.toThrow();
    const report = JSON.parse(readFileSync(join(output, 'bundle-report.json'), 'utf8'));
    expect(report.version).toBe(3);
    expect(report.sizeLimitsEnforced).toBe(false);
    expect(report).not.toHaveProperty('budgets');
    expect(report).not.toHaveProperty('wasmBudgetBytes');
    expect(report.criticalGraphs.dashboard.gzipBytes).toBe(gzipSync(files['assets/dashboard.js']).byteLength);
    expect(report.criticalGraphs.calculator.gzipBytes).toBeGreaterThan(137_500);
    expect(report.workers[0].bytes).toBe(160_000);
    expect(report.stylesheets[0].bytes).toBe(80_000);
    expect(report.wasm[0].bytes).toBe(1_600_000);
    // Asset integrity remains enforced even though sizes are unrestricted.
    rmSync(join(output, 'assets/engine.wasm'));
    expect(() => Reflect.apply(hook, {}, [{ dir: output }, { 'bundle-report.json': {} }])).toThrow('Expected exactly one calculator WASM asset.');
  });
});
