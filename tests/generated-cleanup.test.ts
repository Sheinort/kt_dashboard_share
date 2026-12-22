import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyGeneratedCleanup, planGeneratedCleanup } from '../scripts/clean-generated.ts';

const roots: string[] = [];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'kill-team-cleanup-'));
  roots.push(root);
  const write = (path: string, value = 'cache') => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), value);
  };
  write('node_modules/.vite/deps/generated.js');
  write('.test-temp/node-compile-cache/compiled');
  write('src/app/keep.ts', 'source');
  write('src-tauri/target/release/kill-team-match-history.exe', 'release');
  write('calculator-target/release/kill-team-calculator.exe', 'release');
  write('artifacts/app-showcase-seven/keep.png', 'screenshot');
  write('github-pages-site/.git/config', 'repository');
  write('user.db', 'database');
  return { root, write, manifest: join(root, 'cleanup.json') };
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe('explicit generated cache cleanup', () => {
  it('is non-destructive when planning and only proposes fixed cache paths', () => {
    const { root } = fixture();
    const plan = planGeneratedCleanup(root);
    expect(plan.files.map(file => file.path)).toEqual(['node_modules/.vite/deps/generated.js', '.test-temp/node-compile-cache/compiled']);
    expect(plan.bytes).toBe(10);
    expect(existsSync(join(root, plan.files[0]!.path))).toBe(true);
  });

  it('removes only planned caches and records the completed deletion manifest', () => {
    const { root, manifest } = fixture();
    applyGeneratedCleanup(planGeneratedCleanup(root), manifest);
    expect(existsSync(join(root, 'node_modules/.vite'))).toBe(false);
    expect(existsSync(join(root, '.test-temp/node-compile-cache'))).toBe(false);
    for (const path of ['src/app/keep.ts', 'src-tauri/target/release/kill-team-match-history.exe', 'calculator-target/release/kill-team-calculator.exe', 'artifacts/app-showcase-seven/keep.png', 'github-pages-site/.git/config', 'user.db']) {
      expect(existsSync(join(root, path))).toBe(true);
    }
    const report = JSON.parse(readFileSync(manifest, 'utf8'));
    expect(report.state).toBe('complete');
    expect(report.deletedFiles).toBe(2);
    expect(report.files[0].sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(planGeneratedCleanup(root).files).toEqual([]);
  });

  it('refuses changed caches before deleting any file', () => {
    const { root, manifest, write } = fixture();
    const plan = planGeneratedCleanup(root);
    write('node_modules/.vite/deps/new.js', 'new cache');
    expect(() => applyGeneratedCleanup(plan, manifest)).toThrow('Cache changed after planning');
    expect(existsSync(join(root, '.test-temp/node-compile-cache/compiled'))).toBe(true);
    expect(existsSync(manifest)).toBe(false);
  });

  it('refuses forged plans and will not overwrite existing manifests', () => {
    const { root, manifest } = fixture();
    const plan = planGeneratedCleanup(root);
    const first = plan.files[0]!;
    expect(() => applyGeneratedCleanup({ ...plan, files: [{ ...first, path: 'src/app/keep.ts' }] }, manifest)).toThrow('Cache changed after planning');
    writeFileSync(manifest, 'existing evidence');
    expect(() => applyGeneratedCleanup(plan, manifest)).toThrow();
    expect(readFileSync(manifest, 'utf8')).toBe('existing evidence');
    expect(existsSync(join(root, first.path))).toBe(true);
  });

  it('refuses unexpected databases and nested repositories inside caches', () => {
    const { root, write } = fixture();
    write('node_modules/.vite/personal.db');
    expect(() => planGeneratedCleanup(root)).toThrow('Unexpected protected data');
    rmSync(join(root, 'node_modules/.vite/personal.db'));
    write('node_modules/.vite/.git/config');
    expect(() => planGeneratedCleanup(root)).toThrow('Refusing repository');
  });

  it('refuses junction traversal, including intermediate cache parents', () => {
    const { root } = fixture();
    const outside = mkdtempSync(join(tmpdir(), 'kill-team-cleanup-outside-'));
    roots.push(outside);
    writeFileSync(join(outside, 'keep.txt'), 'must survive');
    rmSync(join(root, 'node_modules/.vite'), { recursive: true });
    symlinkSync(outside, join(root, 'node_modules/.vite'), process.platform === 'win32' ? 'junction' : 'dir');
    expect(() => planGeneratedCleanup(root)).toThrow('Refusing symbolic link or junction');
    expect(readFileSync(join(outside, 'keep.txt'), 'utf8')).toBe('must survive');
    rmSync(join(root, 'node_modules/.vite'));
    rmSync(join(root, '.test-temp'), { recursive: true });
    symlinkSync(outside, join(root, '.test-temp'), process.platform === 'win32' ? 'junction' : 'dir');
    expect(() => planGeneratedCleanup(root)).toThrow('Refusing symbolic link or junction');
  });
});
