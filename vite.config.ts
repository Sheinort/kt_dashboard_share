import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { defineConfig } from 'vite';
import type { Plugin, Rollup } from 'vite';
import react from '@vitejs/plugin-react';

type BuildChunk = Rollup.OutputChunk;
// Numeric size caps were removed at the user's request. Keep architectural
// boundaries enforced and report all sizes so regressions can still be reviewed.
export function findStartupGraphViolations(dashboardModules: string[], calculatorModules: string[]): string[] {
  const violations: string[] = [];
  if (dashboardModules.some((id) => id.includes('/node_modules/recharts/'))) violations.push('Recharts entered the dashboard critical graph.');
  if (dashboardModules.some((id) => id.includes('calculator.worker.ts'))) violations.push('The calculator worker entered the dashboard critical graph.');
  if (dashboardModules.some((id) => id.includes('/app/CalculatorForms') || id.includes('/app/CalculatorWorkspace'))) violations.push('Calculator workspace/forms entered the dashboard critical graph.');
  if (calculatorModules.some((id) => id.includes('/node_modules/recharts/'))) violations.push('Recharts entered the calculator critical graph.');
  if (calculatorModules.some((id) => id.includes('/app/App') || id.includes('/app/AnalyticsPanel'))) violations.push('Dashboard analytics entered the calculator critical graph.');
  return violations;
}

function sourceMatches(chunk: BuildChunk, fragment: string): boolean {
  return chunk.moduleIds.some((moduleId) => moduleId.replaceAll('\\', '/').includes(fragment));
}

export function startupBundleAudit(): Plugin {
  return {
    name: 'startup-bundle-audit',
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).flatMap((item) => item.type === 'chunk' ? [item] : []);
      const byFileName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
      const dashboard = chunks.find((chunk) => chunk.isEntry && sourceMatches(chunk, '/src/dashboard-main.tsx'));
      const calculator = chunks.find((chunk) => chunk.isEntry && sourceMatches(chunk, '/src/calculator-main.tsx'));
      if (!dashboard || !calculator) throw new Error('Startup bundle audit could not find both direct application entries.');

      const staticGraph = (entry: BuildChunk): BuildChunk[] => {
        const visited = new Set<string>();
        const result: BuildChunk[] = [];
        const visit = (chunk: BuildChunk) => {
          if (visited.has(chunk.fileName)) return;
          visited.add(chunk.fileName);
          result.push(chunk);
          for (const imported of chunk.imports) {
            const importedChunk = byFileName.get(imported);
            if (importedChunk) visit(importedChunk);
          }
        };
        visit(entry);
        return result;
      };

      const dashboardCritical = staticGraph(dashboard);
      const calculatorCritical = staticGraph(calculator);
      const moduleNames = (graph: BuildChunk[]) => graph.flatMap((chunk) => chunk.moduleIds);
      const dashboardModules = moduleNames(dashboardCritical).map((id) => id.replaceAll('\\', '/'));
      const calculatorModules = moduleNames(calculatorCritical).map((id) => id.replaceAll('\\', '/'));
      const violations = findStartupGraphViolations(dashboardModules, calculatorModules);
      if (violations.length) throw new Error(`Startup bundle audit failed: ${violations.join(' ')}`);

      const report = {
        version: 1,
        entries: {
          dashboard: { fileName: dashboard.fileName, staticGraph: dashboardCritical.map((chunk) => chunk.fileName) },
          calculator: { fileName: calculator.fileName, staticGraph: calculatorCritical.map((chunk) => chunk.fileName) },
        },
        chunks: chunks.map((chunk) => ({
          fileName: chunk.fileName,
          isEntry: chunk.isEntry,
          facadeModuleId: chunk.facadeModuleId,
          bytes: Buffer.byteLength(chunk.code),
          gzipBytes: gzipSync(chunk.code).byteLength,
          imports: chunk.imports,
          dynamicImports: chunk.dynamicImports,
        })),
      };
      this.emitFile({ type: 'asset', fileName: 'bundle-report.json', source: JSON.stringify(report, null, 2) });
    },
    writeBundle(outputOptions, bundle) {
      if (!bundle['bundle-report.json']) return;
      const outputDir = resolve(outputOptions.dir ?? 'dist');
      const reportPath = join(outputDir, 'bundle-report.json');
      const report = JSON.parse(readFileSync(reportPath, 'utf8')) as {
        version: number;
        entries: { dashboard: { fileName: string; staticGraph: string[] }; calculator: { fileName: string; staticGraph: string[] } };
        chunks: Array<{ fileName: string; isEntry: boolean; facadeModuleId: string | null; bytes: number; gzipBytes: number; imports: string[]; dynamicImports: string[] }>;
      };
      const byteMetrics = (fileName: string) => {
        const contents = readFileSync(join(outputDir, fileName));
        return { bytes: contents.byteLength, gzipBytes: gzipSync(contents).byteLength };
      };
      report.chunks = report.chunks.map((chunk) => ({ ...chunk, ...byteMetrics(chunk.fileName) }));
      const summarizeGraph = (fileNames: string[]) => {
        const files = [...new Set(fileNames)];
        const metrics = files.map((fileName) => ({ fileName, ...byteMetrics(fileName) }));
        return { files: metrics, rawBytes: metrics.reduce((total, file) => total + file.bytes, 0), gzipBytes: metrics.reduce((total, file) => total + file.gzipBytes, 0) };
      };
      const dashboard = summarizeGraph(report.entries.dashboard.staticGraph);
      const calculator = summarizeGraph(report.entries.calculator.staticGraph);
      const dashboardGraph = new Set(report.entries.dashboard.staticGraph);
      const calculatorGraph = new Set(report.entries.calculator.staticGraph);
      const sharedChunks = report.entries.dashboard.staticGraph.filter((fileName) => calculatorGraph.has(fileName));
      const dashboardEntry = report.chunks.find(({ fileName }) => fileName === report.entries.dashboard.fileName);
      const optionalAnalytics = summarizeGraph(dashboardEntry?.dynamicImports.filter((fileName) => !dashboardGraph.has(fileName)) ?? []);
      const emittedFiles = (directory: string): string[] => readdirSync(directory).flatMap((entry) => {
        const path = join(directory, entry);
        return statSync(path).isDirectory() ? emittedFiles(path) : [path];
      });
      const outputFiles = emittedFiles(outputDir);
      const knownChunks = new Set(report.chunks.map(({ fileName }) => fileName));
      const relativeOutputPath = (path: string) => path.slice(outputDir.length + 1).replaceAll('\\', '/');
      const workerFiles = outputFiles.filter((path) => path.endsWith('.js') && /worker/i.test(path) && !knownChunks.has(relativeOutputPath(path)));
      const workers = workerFiles.map((path) => ({ fileName: relativeOutputPath(path), ...byteMetrics(relativeOutputPath(path)) }));
      const wasm = outputFiles.filter(path => path.endsWith('.wasm')).map(path => ({ fileName: relativeOutputPath(path), ...byteMetrics(relativeOutputPath(path)) }));
      if (wasm.length !== 1) throw new Error('Expected exactly one calculator WASM asset.');
      const stylesheets = outputFiles.filter((path) => path.endsWith('.css')).map((path) => ({ fileName: relativeOutputPath(path), ...byteMetrics(relativeOutputPath(path)) }));
      report.version = 3;
      Object.assign(report, {
        criticalGraphs: { dashboard, calculator },
        sharedChunks,
        optionalAnalytics,
        stylesheets,
        workers,
        wasm,
        sizeLimitsEnforced: false,
      });
      writeFileSync(reportPath, JSON.stringify(report, null, 2));
      console.info(`Emitted graph gzip: dashboard ${dashboard.gzipBytes} B; calculator ${calculator.gzipBytes} B; worker ${workers.map(({ bytes }) => bytes).join(', ') || 'none'} B.`);
    },
  };
}

export default defineConfig({
  plugins: [react(), startupBundleAudit()],
  clearScreen: false,
  server: {
    host: '127.0.0.1',
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/.tmp/**', '**/.test-temp/**', '**/.project-verification/**', '**/docs/verification/**', '**/artifacts/**', '**/github-pages-site/**', '**/github-pages-site-*/**', '**/src-tauri/**', '**/crates/**/target/**', '**/calculator-target/**', '**/rebuild-target*/**', '**/rebuild-temp/**', '**/docs/performance/baseline-source-*/**'] },
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        dashboard: 'index.html',
        calculator: 'calculator.html',
      },
    },
  },
});
