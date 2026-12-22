#!/usr/bin/env node
// Build into a new directory: never erase an existing site or unrelated data.
import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const output = resolve(process.argv[2] ?? 'github-pages-site');
if (existsSync(output)) throw new Error(`Output already exists; choose a new directory: ${output}`);
function run(args) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Build command failed with status ${result.status}: ${args.join(' ')}`);
}
run(['scripts/build-calculator-engine.mjs']);
run(['node_modules/typescript/bin/tsc', '--noEmit']);
run(['node_modules/vite/bin/vite.js', 'build', '--base=./', '--outDir', output]);
const reportFile = resolve(output, 'bundle-report.json');
const report = JSON.parse(readFileSync(reportFile, 'utf8'));
for (const chunk of report.chunks) {
  if (chunk.facadeModuleId) {
    const path = relative(process.cwd(), chunk.facadeModuleId).replaceAll(String.fromCharCode(92), '/');
    // Do not publish host-local absolute paths, including outside the project.
    chunk.facadeModuleId = path.startsWith('../') || path.includes(':') ? null : path;
  }
}
writeFileSync(reportFile, JSON.stringify(report, null, 2));
writeFileSync(resolve(output, '.nojekyll'), '');
copyFileSync('docs/github-pages-deployment.md', resolve(output, 'README.md'));
console.log(`GitHub Pages output: ${output}`);
