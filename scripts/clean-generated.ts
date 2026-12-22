import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Deliberately NOT target/, dist/, deployment snapshots, WebView profiles or QA
// evidence. Those may contain deliverables, databases or unique acceptance data.
export const GENERATED_CACHE_PATHS = [
  'node_modules/.vite',
  'node_modules/.vite-temp',
  '.test-temp/node-compile-cache',
] as const;

type FileRecord = { path: string; bytes: number; modifiedMs: number; sha256: string };
export type CleanupPlan = {
  version: 1;
  root: string;
  createdAt: string;
  files: FileRecord[];
  directories: string[];
  bytes: number;
};

function inspect(root: string, path: string) {
  const rel = relative(root, path);
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || resolve(root, rel) !== path) {
    throw new Error(`Unsafe cache path: ${path}`);
  }
  let current = root;
  for (const segment of rel.split(sep)) {
    current = join(current, segment);
    const stat = lstatSync(current);
    if (stat.isSymbolicLink()) throw new Error(`Refusing symbolic link or junction: ${current}`);
  }
  return lstatSync(path);
}

export function planGeneratedCleanup(projectRoot: string): CleanupPlan {
  const root = resolve(projectRoot);
  if (lstatSync(root).isSymbolicLink()) throw new Error('Project root must not be a symbolic link.');
  const plan: CleanupPlan = { version: 1, root, createdAt: new Date().toISOString(), files: [], directories: [], bytes: 0 };
  const visit = (path: string) => {
    const stat = inspect(root, path);
    const rel = relative(root, path).split(sep).join('/');
    if (stat.isDirectory()) {
      if (readdirSync(path).includes('.git')) throw new Error(`Refusing repository inside cache: ${path}`);
      for (const name of readdirSync(path).sort()) visit(join(path, name));
      plan.directories.push(rel); // Children before parents; remove only empty directories.
    } else if (stat.isFile()) {
      if (/(?:\.(?:db|sqlite|sqlite3)(?:-(?:wal|shm))?$|(?:^|\/)\.env(?:\.|$))/i.test(rel)) {
        throw new Error(`Unexpected protected data inside cache: ${path}`);
      }
      plan.files.push({ path: rel, bytes: stat.size, modifiedMs: stat.mtimeMs, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') });
      plan.bytes += stat.size;
    } else throw new Error(`Unexpected filesystem entry: ${path}`);
  };
  for (const rel of GENERATED_CACHE_PATHS) {
    try { inspect(root, join(root, rel)); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    visit(join(root, rel));
  }
  return plan;
}

export function applyGeneratedCleanup(plan: CleanupPlan, manifestPath: string): void {
  // Never trust a supplied/edited manifest as a deletion allowlist. Recreate the
  // fixed-allowlist plan and refuse a changed cache before deleting anything.
  const fresh = planGeneratedCleanup(plan.root);
  if (JSON.stringify(fresh.files) !== JSON.stringify(plan.files) || JSON.stringify(fresh.directories) !== JSON.stringify(plan.directories)) {
    throw new Error('Cache changed after planning; rerun the dry run. Nothing was deleted.');
  }
  writeFileSync(manifestPath, JSON.stringify({ ...plan, state: 'started', deletedFiles: 0 }, null, 2), { flag: 'wx' });
  let deletedFiles = 0;
  try {
    for (const file of plan.files) {
      const path = join(plan.root, file.path);
      const stat = inspect(plan.root, path);
      if (stat.size !== file.bytes || stat.mtimeMs !== file.modifiedMs || createHash('sha256').update(readFileSync(path)).digest('hex') !== file.sha256) {
        throw new Error(`Cache changed during cleanup: ${path}`);
      }
      unlinkSync(path);
      deletedFiles++;
    }
    for (const rel of plan.directories) {
      const path = join(plan.root, rel);
      inspect(plan.root, path);
      rmdirSync(path); // Never recursively remove unplanned/new files.
    }
    writeFileSync(manifestPath, JSON.stringify({ ...plan, state: 'complete', deletedFiles, completedAt: new Date().toISOString() }, null, 2));
  } catch (error) {
    writeFileSync(manifestPath, JSON.stringify({ ...plan, state: 'incomplete', deletedFiles, error: String(error) }, null, 2));
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && !['--dry-run', '--apply'].includes(args[0]!))) {
    throw new Error('Usage: node scripts/clean-generated.ts [--dry-run | --apply]');
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const plan = planGeneratedCleanup(root);
  console.log(JSON.stringify({ mode: args.includes('--apply') ? 'apply' : 'dry-run', allowlist: GENERATED_CACHE_PATHS, files: plan.files.length, logicalBytes: plan.bytes }, null, 2));
  if (args.includes('--apply')) {
    // The caller creates the evidence directory; cleanup never follows a link to it.
    const manifestDirectory = join(root, 'docs', 'maintenance');
    inspect(root, manifestDirectory);
    const manifest = join(manifestDirectory, `generated-cleanup-${Date.now()}.json`);
    applyGeneratedCleanup(plan, manifest);
    console.log(`Manifest: ${pathToFileURL(manifest).href}`);
  }
}
