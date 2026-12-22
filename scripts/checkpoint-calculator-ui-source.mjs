#!/usr/bin/env node
/**
 * Allowlisted source-only checkpoints for the calculator UI refactor.
 *
 * Creation copies text/source/configuration files to an immutable, new directory
 * outside the active source tree and records SHA-256 hashes. Restore is always
 * explicit and limited to --paths; there is deliberately no restore-all mode.
 * Generated/build trees (artifacts, dist, node_modules, Rust targets, WASM,
 * databases, screenshots and binaries) are never checkpointed or restored.
 *
 * Examples:
 *   node scripts/checkpoint-calculator-ui-source.mjs --create --phase step-0 --output-dir artifacts/calculator-ui-checkpoints/step-0
 *   node scripts/checkpoint-calculator-ui-source.mjs --restore --checkpoint artifacts/calculator-ui-checkpoints/step-0 --paths src/app/calculator.css,src/app/CalculatorWorkspace.tsx --confirm-restore
 *   node scripts/checkpoint-calculator-ui-source.mjs --restore --checkpoint artifacts/calculator-ui-checkpoints/step-0 --paths src/app/new-calculator-panel.css --delete-new --confirm-restore
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync,
  rmSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGINAL_AUDIT = resolve(PROJECT_ROOT, 'artifacts/calculator-ui-audit-2026-10-23');
const CHECKPOINT_VERSION = 1;
const MAX_FILES = 20_000;
const MAX_TOTAL_BYTES = 300 * 1024 * 1024;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const SOURCE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css', '.html', '.json', '.rs', '.sql',
  '.toml', '.lock', '.md', '.svg', '.py', '.cs', '.csproj', '.xml', '.yaml', '.yml', '.sh', '.ps1',
]);
const SOURCE_DIRECTORIES = [
  'src', 'tests', 'crates/calculator-engine', 'crates/calculator-wasm',
  'src-tauri/src', 'src-tauri/migrations', 'src-tauri/capabilities', 'scripts', 'docs',
];
const SOURCE_FILES = [
  'index.html', 'calculator.html', 'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts', 'vitest.config.ts',
  'Cargo.toml', 'Cargo.lock', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock', 'src-tauri/build.rs',
  'src-tauri/tauri.conf.json', 'src-tauri/tauri.calculator.conf.json',
];
const EXCLUDED_DIRECTORY_NAMES = new Set([
  'node_modules', 'target', 'dist', 'artifacts', 'coverage', 'gen', 'bin', 'obj', '.git', '.tmp', '.test-temp',
]);
const EXCLUDED_PATH_PARTS = [
  'src/generated/calculator-engine.wasm',
  'src-tauri/gen',
];

function parseArgs(argv) {
  const result = { action: null, phase: null, outputDir: null, checkpoint: null, paths: [], deleteNew: false, confirmRestore: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--create') { if (result.action) throw new Error('Choose only one of --create or --restore.'); result.action = 'create'; continue; }
    if (arg === '--restore') { if (result.action) throw new Error('Choose only one of --create or --restore.'); result.action = 'restore'; continue; }
    if (arg === '--delete-new') { result.deleteNew = true; continue; }
    if (arg === '--confirm-restore') { result.confirmRestore = true; continue; }
    if (arg === '--help' || arg === '-h') { result.help = true; continue; }
    const [name, inline] = arg.split('=', 2);
    const keys = { '--phase': 'phase', '--output-dir': 'outputDir', '--checkpoint': 'checkpoint', '--paths': 'paths' };
    const key = keys[name];
    if (!key) throw new Error(`Unknown option: ${arg}`);
    const value = inline ?? argv[++i];
    if (!value || value.startsWith('--')) throw new Error(`Expected a value after ${name}.`);
    if (key === 'paths') result.paths = value.split(',').map(path => path.trim()).filter(Boolean);
    else result[key] = value;
  }
  if (!result.help && !result.action) throw new Error('Choose --create or --restore.');
  if (!result.help && result.action === 'create' && (!result.phase?.trim() || !result.outputDir?.trim())) throw new Error('Checkpoint creation requires --phase and --output-dir.');
  if (!result.help && result.action === 'restore' && (!result.checkpoint?.trim() || result.paths.length === 0 || !result.confirmRestore)) throw new Error('Restore requires --checkpoint, explicit --paths, and --confirm-restore.');
  return result;
}

function help() {
  console.log(`Allowlisted calculator UI source checkpoint

Create a fresh checkpoint:
  node scripts/checkpoint-calculator-ui-source.mjs --create --phase NAME --output-dir artifacts/calculator-ui-checkpoints/NAME

Restore only explicitly listed source files:
  node scripts/checkpoint-calculator-ui-source.mjs --restore --checkpoint DIR --paths path/to/file.ts,path/to/file.css --confirm-restore

For files created after a checkpoint, add --delete-new to remove only the explicitly
listed paths that were absent from that checkpoint. There is no restore-all option.
The checkpoint manifest validates every copied file before any restore is applied.
Build/generated trees, binaries, databases and screenshots are not included.`);
}

const toPortable = path => path.replaceAll('\\', '/');
function isWithin(parent, child) {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !rel.startsWith('/'));
}
function hashFile(path) { return createHash('sha256').update(readFileSync(path)).digest('hex'); }
function normalizedRelative(input) {
  const portable = toPortable(input);
  if (!portable || portable.startsWith('/') || /^[A-Za-z]:/.test(portable)) throw new Error(`Path must be project-relative: ${input}`);
  const pieces = portable.split('/');
  if (pieces.some(piece => !piece || piece === '.' || piece === '..')) throw new Error(`Unsafe checkpoint path: ${input}`);
  const normalized = pieces.join('/');
  if (!isAllowlisted(normalized)) throw new Error(`Path is outside the source checkpoint allowlist: ${normalized}`);
  return normalized;
}
function isAllowlisted(path) {
  const normalized = toPortable(path);
  return SOURCE_FILES.includes(normalized)
    || SOURCE_DIRECTORIES.some(directory => normalized === directory || normalized.startsWith(`${directory}/`));
}
function excluded(path) {
  const normalized = toPortable(path);
  if (EXCLUDED_PATH_PARTS.some(part => normalized === part || normalized.startsWith(`${part}/`))) return true;
  const parts = normalized.split('/');
  return parts.some(part => EXCLUDED_DIRECTORY_NAMES.has(part) || part.startsWith('baseline-source-')) || normalized.endsWith('/calculator-engine.wasm');
}

function listSourceFiles() {
  const files = new Set(SOURCE_FILES.filter(path => existsSync(join(PROJECT_ROOT, path))));
  const walk = (relativeDirectory) => {
    const absoluteDirectory = join(PROJECT_ROOT, relativeDirectory);
    for (const entry of readdirSync(absoluteDirectory, { withFileTypes: true })) {
      const relativePath = `${relativeDirectory}/${entry.name}`;
      if (excluded(relativePath) || entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) walk(relativePath);
      else if (entry.isFile() && SOURCE_EXTENSIONS.has(extname(entry.name).toLowerCase())) files.add(toPortable(relativePath));
    }
  };
  for (const directory of SOURCE_DIRECTORIES) if (existsSync(join(PROJECT_ROOT, directory))) walk(directory);
  return [...files].sort();
}

function ensureNoSymlink(relativePath) {
  let current = PROJECT_ROOT;
  for (const component of relativePath.split('/')) {
    current = join(current, component);
    try {
      if (lstatSync(current).isSymbolicLink()) throw new Error(`Refusing to follow a symlink while restoring: ${relativePath}`);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Refusing to follow a symlink')) throw error;
      if (error?.code !== 'ENOENT') throw error;
    }
  }
}

function createCheckpoint(options) {
  const outputDir = resolve(PROJECT_ROOT, options.outputDir);
  if (existsSync(outputDir)) throw new Error(`Refusing to overwrite existing checkpoint: ${outputDir}`);
  if (isWithin(ORIGINAL_AUDIT, outputDir) || isWithin(outputDir, ORIGINAL_AUDIT)) throw new Error('The immutable original audit evidence directory is not a checkpoint target.');
  for (const directory of SOURCE_DIRECTORIES) {
    const active = join(PROJECT_ROOT, directory);
    if (isWithin(active, outputDir)) throw new Error('Checkpoint output must be outside the active source directories.');
  }
  const sourceFiles = listSourceFiles();
  if (sourceFiles.length > MAX_FILES) throw new Error(`Checkpoint exceeds the bounded file count (${sourceFiles.length} > ${MAX_FILES}).`);
  const entries = [];
  let totalBytes = 0;
  for (const path of sourceFiles) {
    const sourcePath = join(PROJECT_ROOT, path);
    const size = statSync(sourcePath).size;
    if (size > MAX_FILE_BYTES) throw new Error(`Source file exceeds the per-file checkpoint bound (${size} bytes): ${path}`);
    totalBytes += size;
    if (totalBytes > MAX_TOTAL_BYTES) throw new Error(`Checkpoint exceeds the total source-size bound (${MAX_TOTAL_BYTES} bytes).`);
    entries.push({ path, bytes: size, sha256: hashFile(sourcePath) });
  }
  mkdirSync(dirname(outputDir), { recursive: true });
  mkdirSync(outputDir, { recursive: false });
  for (const entry of entries) {
    const destination = join(outputDir, 'files', ...entry.path.split('/'));
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(PROJECT_ROOT, entry.path), destination);
  }
  const manifest = {
    version: CHECKPOINT_VERSION,
    phase: options.phase,
    createdAt: new Date().toISOString(),
    note: 'Allowlisted source/configuration checkpoint only. Generated trees and user data are excluded.',
    projectRoot: PROJECT_ROOT,
    fileCount: entries.length,
    totalBytes,
    files: entries,
  };
  writeFileSync(join(outputDir, 'manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx' });
  console.log(JSON.stringify({ action: 'created', phase: options.phase, checkpoint: outputDir, fileCount: entries.length, totalBytes, manifest: join(outputDir, 'manifest.json') }, null, 2));
}

function verifyCheckpoint(checkpointDir) {
  const manifestPath = join(checkpointDir, 'manifest.json');
  if (!existsSync(manifestPath)) throw new Error(`Checkpoint manifest is missing: ${manifestPath}`);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (manifest.version !== CHECKPOINT_VERSION || !Array.isArray(manifest.files)) throw new Error('Unsupported or malformed checkpoint manifest.');
  if (manifest.files.length > MAX_FILES || manifest.totalBytes > MAX_TOTAL_BYTES) throw new Error('Checkpoint manifest exceeds safety bounds.');
  const files = new Map();
  let observedBytes = 0;
  for (const entry of manifest.files) {
    const path = normalizedRelative(entry.path);
    if (files.has(path)) throw new Error(`Duplicate path in checkpoint manifest: ${path}`);
    const checkpointFile = join(checkpointDir, 'files', ...path.split('/'));
    if (!existsSync(checkpointFile) || lstatSync(checkpointFile).isSymbolicLink() || !statSync(checkpointFile).isFile()) throw new Error(`Checkpoint source is missing or not a regular file: ${path}`);
    const bytes = statSync(checkpointFile).size;
    if (bytes !== entry.bytes || bytes > MAX_FILE_BYTES || hashFile(checkpointFile) !== entry.sha256) throw new Error(`Checkpoint hash/size validation failed: ${path}`);
    observedBytes += bytes;
    files.set(path, { ...entry, path, checkpointFile });
  }
  if (observedBytes !== manifest.totalBytes) throw new Error('Checkpoint total byte count does not match its manifest.');
  return { manifest, files };
}

function restoreCheckpoint(options) {
  const checkpointDir = resolve(PROJECT_ROOT, options.checkpoint);
  if (!existsSync(checkpointDir) || !isWithin(PROJECT_ROOT, checkpointDir) && !isAbsolute(options.checkpoint)) throw new Error('Checkpoint path could not be resolved.');
  const { manifest, files } = verifyCheckpoint(checkpointDir);
  const paths = [...new Set(options.paths.map(normalizedRelative))];
  const plan = paths.map(path => {
    const entry = files.get(path);
    if (!entry && !options.deleteNew) throw new Error(`${path} did not exist in this checkpoint. Use --delete-new only when removal is intended.`);
    ensureNoSymlink(path);
    const destination = join(PROJECT_ROOT, ...path.split('/'));
    if (existsSync(destination) && !lstatSync(destination).isFile()) throw new Error(`Restore target is not a regular file: ${path}`);
    return { path, entry };
  });
  for (const item of plan) {
    const destination = join(PROJECT_ROOT, ...item.path.split('/'));
    if (item.entry) {
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(item.entry.checkpointFile, destination);
    } else if (existsSync(destination)) {
      if (!lstatSync(destination).isFile()) throw new Error(`Refusing to delete a non-file path: ${item.path}`);
      rmSync(destination);
    }
  }
  const restored = plan.filter(item => item.entry).map(item => ({ path: item.path, sha256: hashFile(join(PROJECT_ROOT, ...item.path.split('/'))) }));
  const removed = plan.filter(item => !item.entry).map(item => item.path);
  console.log(JSON.stringify({ action: 'restored-explicit-paths', checkpoint: checkpointDir, checkpointPhase: manifest.phase, restored, removed }, null, 2));
}

let options;
try { options = parseArgs(process.argv.slice(2)); }
catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 2; }
if (options?.help) { help(); process.exit(0); }
if (process.exitCode) process.exit(process.exitCode);
try {
  if (options.action === 'create') createCheckpoint(options);
  else restoreCheckpoint(options);
} catch (error) {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
}
