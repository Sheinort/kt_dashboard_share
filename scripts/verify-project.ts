import {appendFileSync, existsSync, lstatSync, mkdirSync, renameSync, writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {spawn as nodeSpawn, type ChildProcessWithoutNullStreams, type SpawnOptions} from 'node:child_process';
import {delimiter, dirname, isAbsolute, join, parse, relative, resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import type {Readable} from 'node:stream';

const SCRIPT_DIRECTORY = dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = resolve(SCRIPT_DIRECTORY, '..');

export type VerificationMode = 'default' | 'releases';
export type CheckStatus = 'pending' | 'running' | 'passed' | 'failed' | 'skipped';

export interface NpmLauncher {
  executable: string;
  prefixArgs: string[];
}

export interface PlannedCheck {
  id: string;
  label: string;
  executable: string;
  args: string[];
  cwd: string;
}

export interface CheckRecord extends PlannedCheck {
  status: CheckStatus;
  logFile: string;
  startedAt?: string;
  finishedAt?: string;
  exitCode?: number | null;
  signal?: NodeJS.Signals | null;
  error?: string;
  reason?: string;
}

export interface VerificationReport {
  schemaVersion: 1;
  kind: 'project-verification';
  mode: VerificationMode;
  startedAt: string;
  finishedAt?: string;
  projectRoot: string;
  outputDirectory: string;
  status: 'running' | 'passed' | 'failed';
  failedCheck?: string;
  checks: CheckRecord[];
  acceptance: {
    allAcceptanceClaimed: false;
    nativeRuntimeSmoke: {
      status: 'not-run';
      reason: string;
    };
    manualDesktopChecks: {
      status: 'not-run';
      reason: string;
    };
  };
}

export interface SpawnedProcess {
  stdout: Readable;
  stderr: Readable;
  once(event: 'error', listener: (error: Error) => void): this;
  once(event: 'close', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
}

export type SpawnProcess = (
  executable: string,
  args: string[],
  options: SpawnOptions,
) => SpawnedProcess;

export interface ParseVerificationArgs {
  mode: VerificationMode;
  dryRun: boolean;
  help: boolean;
  outputDirectory?: string;
}

export function parseVerificationArgs(args: readonly string[]): ParseVerificationArgs {
  let mode: VerificationMode = 'default';
  let dryRun = false;
  let outputDirectory: string | undefined;
  let sawMode = false;
  let sawDryRun = false;
  let sawOutput = false;
  let help = false;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) throw new Error('Unexpected missing command-line argument.');
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--releases') {
      if (sawMode) throw new Error('Choose only one verification mode.');
      mode = 'releases';
      sawMode = true;
    } else if (arg === '--dry-run') {
      if (sawDryRun) throw new Error('--dry-run was supplied more than once.');
      dryRun = true;
      sawDryRun = true;
    } else if (arg === '--output-dir') {
      if (sawOutput) throw new Error('--output-dir was supplied more than once.');
      const next = args[index + 1];
      if (!next || next.startsWith('--')) throw new Error('--output-dir requires a directory path.');
      outputDirectory = next;
      sawOutput = true;
      index += 1;
    } else if (arg.startsWith('--output-dir=')) {
      if (sawOutput) throw new Error('--output-dir was supplied more than once.');
      const value = arg.slice('--output-dir='.length);
      if (!value) throw new Error('--output-dir requires a directory path.');
      outputDirectory = value;
      sawOutput = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return outputDirectory === undefined
    ? {mode, dryRun, help}
    : {mode, dryRun, help, outputDirectory};
}

export function resolveNpmLauncher(options: {
  projectRoot?: string;
  env?: NodeJS.ProcessEnv;
  nodeExecutable?: string;
  platform?: NodeJS.Platform | string;
} = {}): NpmLauncher | null {
  const projectRoot = options.projectRoot ?? PROJECT_ROOT;
  const env = options.env ?? process.env;
  const nodeExecutable = options.nodeExecutable ?? process.execPath;
  const platform = options.platform ?? process.platform;
  const pathCandidates = (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean).flatMap((directory) => [
    join(directory, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(directory, 'npm', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ]);
  const candidates = [
    env.npm_execpath,
    env.NPM_CLI_JS,
    join(dirname(nodeExecutable), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(dirname(nodeExecutable), '..', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    env.npm_config_prefix ? join(env.npm_config_prefix, 'node_modules', 'npm', 'bin', 'npm-cli.js') : undefined,
    ...pathCandidates,
    join(projectRoot, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    const absoluteCandidate = resolve(projectRoot, candidate);
    if (existsSync(absoluteCandidate)) return {executable: nodeExecutable, prefixArgs: [absoluteCandidate]};
  }

  if (platform !== 'win32') return {executable: 'npm', prefixArgs: []};
  return null;
}

export function verificationEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = {...source};
  // Keep the dashboard/native build on src-tauri/target. The calculator build
  // script intentionally assigns its own isolated calculator-target directory.
  for (const key of Object.keys(env)) {
    if (key.toUpperCase() === 'CARGO_TARGET_DIR') delete env[key];
  }
  return env;
}

export function createVerificationPlan(
  mode: VerificationMode,
  projectRoot = PROJECT_ROOT,
  npmLauncher = resolveNpmLauncher({projectRoot}),
): PlannedCheck[] {
  if (!npmLauncher) {
    throw new Error('Cannot locate npm-cli.js without using a shell. Run this launcher from a Node/npm installation that exposes npm_execpath or npm-cli.js.');
  }

  const root = resolve(projectRoot);
  const cargo = (id: string, label: string, args: string[]): PlannedCheck => ({
    id,
    label,
    executable: 'cargo',
    args,
    cwd: root,
  });
  const npm = (id: string, label: string, args: string[]): PlannedCheck => ({
    id,
    label,
    executable: npmLauncher.executable,
    args: [...npmLauncher.prefixArgs, ...args],
    cwd: root,
  });

  const checks: PlannedCheck[] = [
    npm('npm-test', 'Full npm test preparation and Vitest suite', ['test']),
    cargo('fmt-tauri', 'Rust formatting check', ['fmt', '--manifest-path', 'src-tauri/Cargo.toml', '--check']),
    cargo('native-release-tests', 'Native release library tests', ['test', '--manifest-path', 'src-tauri/Cargo.toml', '--release', '--lib']),
    cargo('engine-release-tests', 'Calculator engine release tests', ['test', '--manifest-path', 'crates/calculator-engine/Cargo.toml', '--release', '--locked']),
  ];

  if (mode === 'default') {
    checks.push(npm('frontend-build', 'WASM, typecheck, and frontend production build', ['run', 'build']));
  } else {
    checks.push(
      npm('dashboard-release-build', 'Dashboard + calculator desktop release build', ['run', 'desktop:build']),
      npm('standalone-calculator-release-build', 'Standalone calculator desktop release build', ['run', 'desktop:build:calculator']),
    );
  }

  return checks;
}

function isWithin(parent: string, candidate: string): boolean {
  const rel = relative(parent, candidate);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

const SOURCE_DIRECTORIES = [
  'src', 'scripts', 'tests', 'docs', 'crates', 'src-tauri', 'seed',
  'public', 'team-pdfs', 'team-rules',
] as const;

export function validateNewOutputDirectory(candidate: string, projectRoot = PROJECT_ROOT): string {
  if (!candidate || candidate.includes('\0')) throw new Error('The report output path must be a non-empty valid path.');
  const root = resolve(projectRoot);
  const output = resolve(root, candidate);

  if (output === root || isWithin(output, root)) {
    throw new Error('The report output directory cannot be the project directory or one of its ancestors.');
  }
  for (const sourceDirectory of SOURCE_DIRECTORIES) {
    const protectedPath = resolve(root, sourceDirectory);
    if (isWithin(protectedPath, output)) {
      throw new Error(`The report output directory cannot be inside the source directory ${sourceDirectory}.`);
    }
  }

  const parsed = parse(output);
  let cursor = parsed.root;
  const segments = output.slice(parsed.root.length).split(/[\\/]+/).filter(Boolean);
  for (let index = 0; index < segments.length; index += 1) {
    cursor = join(cursor, segments[index]!);
    try {
      const info = lstatSync(cursor);
      if (info.isSymbolicLink()) throw new Error(`Refusing a symlink/reparse-point output path component: ${cursor}`);
      if (index === segments.length - 1) throw new Error(`Report output directory already exists; refusing to overwrite: ${cursor}`);
      if (!info.isDirectory()) throw new Error(`Output path parent is not a directory: ${cursor}`);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Refusing a symlink')) throw error;
      if (error instanceof Error && error.message.startsWith('Report output directory already exists')) throw error;
      if (error instanceof Error && error.message.startsWith('Output path parent is not a directory')) throw error;
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') throw error;
      // Once a component is absent, all descendants are absent unless a race
      // occurs. Creation rechecks each parent and the final exclusive mkdir.
      break;
    }
  }
  return output;
}

function createOutputDirectory(output: string): void {
  const parsed = parse(output);
  let cursor = parsed.root;
  const segments = output.slice(parsed.root.length).split(/[\\/]+/).filter(Boolean);
  for (let index = 0; index < segments.length; index += 1) {
    cursor = join(cursor, segments[index]!);
    const isLeaf = index === segments.length - 1;
    try {
      const info = lstatSync(cursor);
      if (info.isSymbolicLink()) throw new Error(`Refusing a symlink/reparse-point output path component: ${cursor}`);
      if (isLeaf) throw new Error(`Report output directory appeared before creation; refusing to overwrite: ${cursor}`);
      if (!info.isDirectory()) throw new Error(`Output path parent is not a directory: ${cursor}`);
    } catch (error) {
      if (error instanceof Error && (error.message.startsWith('Refusing a symlink') || error.message.startsWith('Report output directory appeared') || error.message.startsWith('Output path parent'))) throw error;
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      mkdirSync(cursor);
    }
  }
}

export function makeUniqueOutputDirectory(projectRoot = PROJECT_ROOT): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return resolve(projectRoot, '.project-verification', `${stamp}-${process.pid}-${randomUUID()}`);
}

function writeReport(outputDirectory: string, report: VerificationReport): void {
  const target = join(outputDirectory, 'report.json');
  const temporary = join(outputDirectory, `.report-${randomUUID()}.tmp`);
  writeFileSync(temporary, `${JSON.stringify(report, null, 2)}\n`, {encoding: 'utf8', flag: 'wx'});
  renameSync(temporary, target);
}

function spawnCommand(
  spawnImpl: SpawnProcess,
  check: PlannedCheck,
  env: NodeJS.ProcessEnv,
): SpawnedProcess {
  const child = spawnImpl(check.executable, check.args, {
    cwd: check.cwd,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return child;
}

function runCheck(
  check: PlannedCheck,
  outputDirectory: string,
  env: NodeJS.ProcessEnv,
  spawnImpl: SpawnProcess,
  writeOutput: (chunk: string) => void,
): Promise<{exitCode: number | null; signal: NodeJS.Signals | null; error?: string}> {
  return new Promise((resolvePromise) => {
    let child: SpawnedProcess;
    try {
      child = spawnCommand(spawnImpl, check, env);
    } catch (error) {
      resolvePromise({exitCode: null, signal: null, error: error instanceof Error ? error.message : String(error)});
      return;
    }

    let settled = false;
    const settle = (result: {exitCode: number | null; signal: NodeJS.Signals | null; error?: string}) => {
      if (settled) return;
      settled = true;
      resolvePromise(result);
    };
    child.stdout.on('data', (chunk: Buffer | string) => writeOutput(chunk.toString()));
    child.stderr.on('data', (chunk: Buffer | string) => writeOutput(chunk.toString()));
    child.once('error', (error) => settle({exitCode: null, signal: null, error: error.message}));
    child.once('close', (exitCode, signal) => settle({exitCode, signal}));
    // Keep the current check's log in the output directory even on spawn error.
    void outputDirectory;
  });
}

export async function executeVerificationPlan(
  options: {
    checks: readonly PlannedCheck[];
    outputDirectory: string;
    mode: VerificationMode;
    projectRoot?: string;
    env?: NodeJS.ProcessEnv;
    spawn?: SpawnProcess;
    now?: () => Date;
    writeOutput?: (text: string) => void;
  },
): Promise<{exitCode: number; report: VerificationReport}> {
  const outputDirectory = validateNewOutputDirectory(options.outputDirectory, options.projectRoot ?? PROJECT_ROOT);
  createOutputDirectory(outputDirectory);
  const now = options.now ?? (() => new Date());
  const spawnImpl = options.spawn ?? ((executable, args, spawnOptions) => nodeSpawn(executable, args, spawnOptions) as ChildProcessWithoutNullStreams);
  const env = verificationEnvironment(options.env ?? process.env);
  const writeOutput = options.writeOutput ?? ((text) => process.stdout.write(text));
  const report: VerificationReport = {
    schemaVersion: 1,
    kind: 'project-verification',
    mode: options.mode,
    startedAt: now().toISOString(),
    projectRoot: resolve(options.projectRoot ?? PROJECT_ROOT),
    outputDirectory,
    status: 'running',
    checks: options.checks.map((check, index) => ({
      ...check,
      status: 'pending',
      logFile: join(outputDirectory, `${String(index + 1).padStart(2, '0')}-${check.id}.log`),
    })),
    acceptance: {
      allAcceptanceClaimed: false,
      nativeRuntimeSmoke: {
        status: 'not-run',
        reason: 'This launcher never starts or controls a desktop UI. Runtime smoke checks must be performed separately.',
      },
      manualDesktopChecks: {
        status: 'not-run',
        reason: 'Release builds do not cover close/save recovery, monitor/DPI, or native UI acceptance checks.',
      },
    },
  };
  writeReport(outputDirectory, report);

  for (let index = 0; index < report.checks.length; index += 1) {
    const record = report.checks[index]!;
    record.status = 'running';
    record.startedAt = now().toISOString();
    writeReport(outputDirectory, report);
    const logPath = join(outputDirectory, `${String(index + 1).padStart(2, '0')}-${record.id}.log`);
    writeFileSync(logPath, '', {encoding: 'utf8', flag: 'wx'});
    const result = await runCheck(record, outputDirectory, env, spawnImpl, (chunk) => {
      appendFileSync(logPath, chunk, 'utf8');
      writeOutput(chunk);
    });
    record.finishedAt = now().toISOString();
    record.exitCode = result.exitCode;
    record.signal = result.signal;
    if (result.error) record.error = result.error;
    record.status = result.error || result.exitCode !== 0 ? 'failed' : 'passed';
    writeReport(outputDirectory, report);

    if (record.status === 'failed') {
      report.failedCheck = record.id;
      report.status = 'failed';
      for (const remaining of report.checks.slice(index + 1)) {
        remaining.status = 'skipped';
        remaining.reason = `Stopped after ${record.id} failed; this check was not run.`;
      }
      report.finishedAt = now().toISOString();
      writeReport(outputDirectory, report);
      return {exitCode: result.exitCode && result.exitCode > 0 ? result.exitCode : 1, report};
    }
  }

  report.status = 'passed';
  report.finishedAt = now().toISOString();
  writeReport(outputDirectory, report);
  return {exitCode: 0, report};
}

function printDryRun(
  mode: VerificationMode,
  checks: readonly PlannedCheck[],
  outputDirectory: string,
): void {
  process.stdout.write(`${JSON.stringify({
    kind: 'project-verification-dry-run',
    mode,
    outputDirectory,
    executed: false,
    shell: false,
    environment: {CARGO_TARGET_DIR: 'unset for all checks; desktop:build:calculator sets calculator-target itself'},
    checks: checks.map(({id, label, executable, args, cwd}) => ({id, label, executable, args, cwd})),
    nativeRuntimeSmoke: 'not-run; the verification launcher never launches a UI',
  }, null, 2)}\n`);
}

export async function main(args = process.argv.slice(2)): Promise<number> {
  try {
    const parsed = parseVerificationArgs(args);
    if (parsed.help) {
      process.stdout.write('Usage: npm run verify:project -- [--help] [--dry-run] [--releases] [--output-dir NEW-DIRECTORY]\n\nDefault runs npm test, Rust formatting/tests, then npm run build. --releases replaces the frontend build with the dashboard and standalone desktop release builds in sequence.\n--dry-run prints the plan without running commands or creating output. --output-dir must not exist and cannot be a project ancestor/source path.\n');
      return 0;
    }
    const outputDirectory = validateNewOutputDirectory(
      parsed.outputDirectory ?? makeUniqueOutputDirectory(PROJECT_ROOT),
      PROJECT_ROOT,
    );
    const launcher = resolveNpmLauncher({projectRoot: PROJECT_ROOT}) ?? {
      // No .cmd/.bat is ever sent through a shell. If npm-cli.js cannot be
      // located, record the direct spawn failure as the first failed check.
      executable: process.platform === 'win32' ? 'npm.cmd' : 'npm',
      prefixArgs: [],
    };
    const checks = createVerificationPlan(parsed.mode, PROJECT_ROOT, launcher);
    if (parsed.dryRun) {
      printDryRun(parsed.mode, checks, outputDirectory);
      return 0;
    }
    const result = await executeVerificationPlan({checks, outputDirectory, mode: parsed.mode, projectRoot: PROJECT_ROOT});
    process.stdout.write(`\nVerification status: ${result.report.status}. Report: ${join(result.report.outputDirectory, 'report.json')}\n`);
    process.stdout.write('Native runtime smoke: not-run. This report is not full desktop acceptance.\n');
    return result.exitCode;
  } catch (error) {
    process.stderr.write(`Project verification could not start: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main();
}
