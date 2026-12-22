import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

await import('./sync-ui-colors.mjs');
const projectRoot = process.cwd();
const configPath = join(projectRoot, 'src-tauri', 'tauri.calculator.conf.json');
const targetDir = join(projectRoot, 'calculator-target');
const tauriCommand = process.execPath;
const tauriCliPath = join(projectRoot, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { cwd: projectRoot, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(tauriCommand, [
  tauriCliPath,
  'build',
  '--config', configPath,
  '--no-bundle',
  '--',
  '--bin', 'kill-team-calculator',
], {
  ...process.env,
  CARGO_TARGET_DIR: targetDir,
});

console.log(`Calculator executable: ${join(targetDir, 'release', 'kill-team-calculator.exe')}`);
