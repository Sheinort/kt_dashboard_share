import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const directories: string[] = [];
afterEach(() => { for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const script = fileURLToPath(new URL('../scripts/verify-native.mjs', import.meta.url));
function run(args: string[]) {
  const cwd = mkdtempSync(join(tmpdir(), 'native-verification-cli-'));
  directories.push(cwd);
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', windowsHide: true, env: { ...process.env, APPDATA: join(cwd, 'never-created') } });
  expect(readdirSync(cwd)).toEqual([]);
  return result;
}

describe('native project CLI non-UI guards', () => {
  it('describes the native plan without touching profiles, even from another cwd', () => {
    const result = run(['--dry-run']);
    expect(result.status).toBe(0);
    const plan = JSON.parse(result.stdout);
    expect(plan.visibleWindows).toBe(true);
    expect(plan.nativeSmoke).toBe('not-run');
    expect(plan.changesProductionData).toBe(false);
    expect(plan.mutatesFilesInDryRun).toBe(false);
    expect(plan.variants).toEqual(['dashboard', 'standalone']);
  });
  it('prints help without launching or changing data', () => {
    const result = run(['--help']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('computer_use');
    expect(result.stdout).toContain('No build is performed');
  });
  it('refuses an implicit visible launch', () => {
    const result = run([]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('--headed through computer_use');
  });
  it('refuses unsupported options before doing any profile work', () => {
    const result = run(['--force']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Usage:');
  });
});
