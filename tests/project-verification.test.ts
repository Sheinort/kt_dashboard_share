import {EventEmitter} from 'node:events';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {PassThrough} from 'node:stream';
import {tmpdir} from 'node:os';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {
  createVerificationPlan,
  executeVerificationPlan,
  PROJECT_ROOT,
  parseVerificationArgs,
  resolveNpmLauncher,
  validateNewOutputDirectory,
  verificationEnvironment,
  type PlannedCheck,
  type SpawnProcess,
  type SpawnedProcess,
} from '../scripts/verify-project.ts';
import {collectDoctorReport, createOptionalBrowserCheck, type ProbeResult} from '../scripts/check-environment.ts';

const temporaryRoots: string[] = [];
function makeRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'project-verification-test-'));
  temporaryRoots.push(root);
  return root;
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, {recursive: true, force: true});
});

function fakeSpawn(exitCodes: number[], calls: Array<{executable: string; args: string[]; options: Parameters<SpawnProcess>[2]}>): SpawnProcess {
  let nextExit = 0;
  return (executable, args, options) => {
    calls.push({executable, args, options});
    const child = new EventEmitter();
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    Object.assign(child, {stdout, stderr});
    const exitCode = exitCodes[nextExit] ?? 0;
    nextExit += 1;
    queueMicrotask(() => {
      stdout.end(`stdout-${nextExit}\n`);
      stderr.end(`stderr-${nextExit}\n`);
      child.emit('close', exitCode, null);
    });
    return child as unknown as SpawnedProcess;
  };
}

const sampleChecks = (root: string): PlannedCheck[] => [
  {id: 'first', label: 'First injected command', executable: 'node.exe', args: ['first'], cwd: root},
  {id: 'second', label: 'Second injected command', executable: 'node.exe', args: ['second'], cwd: root},
  {id: 'third', label: 'Third injected command', executable: 'node.exe', args: ['third'], cwd: root},
];

describe('project verification command plan', () => {
  it('builds the default and release plans in sequential order with separate Rust manifests', () => {
    const root = makeRoot();
    const npm = {executable: 'C:/Node Install/node.exe', prefixArgs: ['C:/Node Install/npm-cli.js']};
    const defaultPlan = createVerificationPlan('default', root, npm);
    expect(defaultPlan.map((check) => check.id)).toEqual([
      'npm-test', 'fmt-tauri', 'native-release-tests', 'engine-release-tests', 'frontend-build',
    ]);
    expect(defaultPlan[0]).toMatchObject({executable: npm.executable, args: [npm.prefixArgs[0], 'test']});
    expect(defaultPlan.find((check) => check.id === 'frontend-build')?.args).toEqual([npm.prefixArgs[0], 'run', 'build']);
    expect(defaultPlan.find((check) => check.id === 'native-release-tests')?.args).toEqual([
      'test', '--manifest-path', 'src-tauri/Cargo.toml', '--release', '--lib',
    ]);

    const releasePlan = createVerificationPlan('releases', root, npm);
    expect(releasePlan.slice(-2).map((check) => check.id)).toEqual([
      'dashboard-release-build', 'standalone-calculator-release-build',
    ]);
    expect(releasePlan.slice(-2).map((check) => check.args.slice(1))).toEqual([
      ['run', 'desktop:build'], ['run', 'desktop:build:calculator'],
    ]);
    expect(releasePlan.some((check) => check.id === 'frontend-build')).toBe(false);
  });

  it('resolves the npm JavaScript CLI and passes arguments without a shell', () => {
    const root = makeRoot();
    const cli = join(root, 'npm-cli.js');
    writeFileSync(cli, '');
    expect(resolveNpmLauncher({
      projectRoot: root,
      env: {npm_execpath: cli},
      nodeExecutable: 'C:/Program Files/node.exe',
      platform: 'win32',
    })).toEqual({executable: 'C:/Program Files/node.exe', prefixArgs: [cli]});

    const checks = createVerificationPlan('default', root, {
      executable: 'C:/Program Files/node.exe',
      prefixArgs: ['C:/Program Files/npm-cli.js'],
    });
    expect(checks[0]?.args).toEqual(['C:/Program Files/npm-cli.js', 'test']);
    expect(checks[0]?.args).not.toContain('&&');
  });

  it('parses only supported options and refuses duplicate or incomplete options', () => {
    expect(parseVerificationArgs(['--releases', '--dry-run', '--output-dir', 'new report'])).toEqual({
      mode: 'releases', dryRun: true, help: false, outputDirectory: 'new report',
    });
    expect(parseVerificationArgs(['--help'])).toEqual({mode: 'default', dryRun: false, help: true});
    expect(() => parseVerificationArgs(['--releases', '--releases'])).toThrow(/one verification mode/);
    expect(() => parseVerificationArgs(['--output-dir'])).toThrow(/requires a directory/);
    expect(() => parseVerificationArgs(['--shell', 'danger'])).toThrow(/Unknown option/);
  });

  it('removes inherited CARGO_TARGET_DIR before verification subprocesses', () => {
    const source = {PATH: 'safe', CARGO_TARGET_DIR: 'wrong-build-tree', Cargo_Target_Dir: 'second-wrong-tree'};
    const env = verificationEnvironment(source);
    expect(env.PATH).toBe('safe');
    expect(Object.hasOwn(env, 'CARGO_TARGET_DIR')).toBe(false);
    expect(Object.hasOwn(env, 'Cargo_Target_Dir')).toBe(false);
    expect(source.CARGO_TARGET_DIR).toBe('wrong-build-tree');
  });
});

describe('project verification runner', () => {
  it('runs checks sequentially, logs output, and records a failed check plus all skipped checks', async () => {
    const root = makeRoot();
    const outputDirectory = join(root, 'reports', 'unique-run');
    const calls: Array<{executable: string; args: string[]; options: Parameters<SpawnProcess>[2]}> = [];
    const result = await executeVerificationPlan({
      checks: sampleChecks(root),
      outputDirectory,
      mode: 'default',
      projectRoot: root,
      env: {PATH: 'path', CARGO_TARGET_DIR: 'stale-target'},
      spawn: fakeSpawn([0, 17], calls),
      writeOutput: vi.fn(),
    });

    expect(result.exitCode).toBe(17);
    expect(calls.map(({args}) => args[0])).toEqual(['first', 'second']);
    expect(calls.every(({options}) => options.shell !== true)).toBe(true);
    expect(calls.every(({options}) => !Object.hasOwn(options.env ?? {}, 'CARGO_TARGET_DIR'))).toBe(true);
    expect(result.report.checks.map(({status}) => status)).toEqual(['passed', 'failed', 'skipped']);
    expect(result.report.checks[2]?.reason).toContain('was not run');
    expect(result.report.acceptance.nativeRuntimeSmoke.status).toBe('not-run');
    expect(result.report.acceptance.allAcceptanceClaimed).toBe(false);
    expect(existsSync(join(outputDirectory, '01-first.log'))).toBe(true);
    expect(readFileSync(join(outputDirectory, '01-first.log'), 'utf8')).toContain('stdout-1');
    expect(readFileSync(join(outputDirectory, '02-second.log'), 'utf8')).toContain('stderr-2');
    const saved = JSON.parse(readFileSync(join(outputDirectory, 'report.json'), 'utf8')) as typeof result.report;
    expect(saved.status).toBe('failed');
    expect(saved.failedCheck).toBe('second');
    expect(saved.checks[2]?.status).toBe('skipped');
  });

  it('returns zero only when every injected command succeeds', async () => {
    const root = makeRoot();
    const calls: Array<{executable: string; args: string[]; options: Parameters<SpawnProcess>[2]}> = [];
    const result = await executeVerificationPlan({
      checks: sampleChecks(root).slice(0, 2),
      outputDirectory: join(root, 'pass-report'),
      mode: 'releases',
      projectRoot: root,
      spawn: fakeSpawn([0, 0], calls),
      writeOutput: () => undefined,
    });
    expect(result.exitCode).toBe(0);
    expect(result.report.checks.every(({status}) => status === 'passed')).toBe(true);
    expect(result.report.status).toBe('passed');
  });
});

describe('project report path safety', () => {
  it('accepts a new report directory but refuses an existing path, source path, and project ancestor', () => {
    const root = makeRoot();
    mkdirSync(join(root, 'scripts'));
    const fresh = join(root, 'reports', 'new-run');
    expect(validateNewOutputDirectory(fresh, root)).toBe(resolve(fresh));
    expect(() => validateNewOutputDirectory(join(root, 'scripts', 'new-run'), root)).toThrow(/source directory scripts/);
    expect(() => validateNewOutputDirectory(root, root)).toThrow(/project directory or one of its ancestors/);
    expect(() => validateNewOutputDirectory(dirname(root), root)).toThrow(/project directory or one of its ancestors/);
    mkdirSync(join(root, 'already-exists'));
    expect(() => validateNewOutputDirectory(join(root, 'already-exists'), root)).toThrow(/already exists/);
  });

  it('refuses output paths through directory symlinks/reparse points', () => {
    const root = makeRoot();
    const realParent = join(root, 'real-parent');
    const linkedParent = join(root, 'linked-parent');
    mkdirSync(realParent);
    try {
      symlinkSync(realParent, linkedParent, 'junction');
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EPERM' || code === 'EACCES' || code === 'ENOTSUP') return;
      throw error;
    }
    expect(() => validateNewOutputDirectory(join(linkedParent, 'new-report'), root)).toThrow(/symlink\/reparse-point/);
  });

  it('does not overwrite an existing output directory from the runner', async () => {
    const root = makeRoot();
    const outputDirectory = join(root, 'existing');
    mkdirSync(outputDirectory);
    await expect(executeVerificationPlan({
      checks: [], outputDirectory, mode: 'default', projectRoot: root, spawn: fakeSpawn([], []),
    })).rejects.toThrow(/already exists/);
  });
});

describe('project doctor readiness', () => {
  const perfectRun: ProbeResult = {exitCode: 0, stdout: 'ok\n', stderr: ''};
  function doctorOverrides(options: {platform?: string; stableInstalled?: boolean} = {}) {
    const tools = new Map([
      ['rustc', '/tools/rustc'], ['cargo', '/tools/cargo'], ['rustup', '/tools/rustup'], ['rustfmt', '/tools/rustfmt'],
    ]);
    const executableRequests: string[] = [];
    const commands: string[][] = [];
    return {
      root: makeRoot(),
      platform: options.platform ?? 'linux',
      nodeVersion: 'v24.19.0',
      env: {PATH: '/tools'},
      npmLauncherAvailable: true,
      toolchainReference: {
        nodeSelector: '24.19.0', testedNode: '24.19.0', testedNpm: '11.17.0',
        rustChannel: 'stable', testedRustCompiler: '1.98.1', rustExactCompilerPinned: false,
        rustComponents: ['rustfmt'], rustTargets: ['wasm32-unknown-unknown'],
        wasmTarget: 'wasm32-unknown-unknown', testedPlaywright: '1.66.1', selectorsPresent: true,
      },
      findExecutable: (name: string) => {
        executableRequests.push(name);
        return tools.get(name) ?? null;
      },
      fileExists: () => true,
      directoryExists: () => true,
      commands,
      executableRequests,
      optionalBrowser: () => ({
        id: 'playwright-chromium', label: 'Optional browser', status: 'optional-missing' as const,
        requiredFor: [], detail: 'Optional package absent.',
      }),
      run: async (_executable: string, args: string[]) => {
        commands.push(args);
        if (args[0] === 'toolchain') return {
          exitCode: 0,
          stdout: options.stableInstalled === false ? '' : 'stable-x86_64-unknown-linux-gnu (default)\n',
          stderr: '',
        };
        if (args[0] === 'component') return {exitCode: 0, stdout: 'rustfmt-x86_64-unknown-linux-gnu\n', stderr: ''};
        if (args[0] === 'target') return {exitCode: 0, stdout: 'wasm32-unknown-unknown\nx86_64-unknown-linux-gnu\n', stderr: ''};
        if (args[0] === 'run' && args[2] === 'rustc' && args[3] === '-vV') {
          return {exitCode: 0, stdout: 'host: x86_64-unknown-linux-gnu\n', stderr: ''};
        }
        return perfectRun;
      },
    };
  }

  it('treats absent Playwright/Chromium as optional and never a false full-suite pass condition', async () => {
    const overrides = doctorOverrides();
    const report = await collectDoctorReport(overrides);
    expect(report.readiness['frontend-build'].preflightReady).toBe(true);
    expect(report.readiness['full-test-suite'].preflightReady).toBe(true);
    expect(report.checks.find(({id}) => id === 'playwright-chromium')?.status).toBe('optional-missing');
    expect(report.exitCode).toBe(0);
    expect(report.readOnly).toBe(true);
    expect(report.launchedUi).toBe(false);
    expect(overrides.commands).toContainEqual(['run', 'stable', 'rustc', '--version']);
    expect(overrides.commands).toContainEqual(['component', 'list', '--installed', '--toolchain', 'stable']);
    expect(overrides.commands).toContainEqual(['target', 'list', '--installed', '--toolchain', 'stable']);
    expect(overrides.commands.some((args) => args.includes('add'))).toBe(false);
  });

  it('does not invoke a rustup shim when the configured stable toolchain is absent', async () => {
    const overrides = doctorOverrides({stableInstalled: false});
    const report = await collectDoctorReport(overrides);
    expect(report.checks.find(({id}) => id === 'rust-stable-selector')?.status).toBe('missing');
    expect(overrides.commands.some((args) => args[0] === 'run')).toBe(false);
    expect(overrides.commands.some((args) => args[0] === 'target' || args[0] === 'component')).toBe(false);
    expect(overrides.commands.some((args) => args.includes('add'))).toBe(false);
  });

  it('never requests dotnet and keeps full-test readiness independent of .NET', async () => {
    const overrides = doctorOverrides();
    const report = await collectDoctorReport(overrides);
    expect(overrides.executableRequests).not.toContain('dotnet');
    expect(report.checks.some(({id}) => id.startsWith('dotnet'))).toBe(false);
    expect(report.readiness['full-test-suite']).toEqual({preflightReady: true, blockers: [], proofRequired: false});
  });

  it('does not fall back from an invalid explicit PLAYWRIGHT_MODULE override', () => {
    const check = createOptionalBrowserCheck(PROJECT_ROOT, {
      PLAYWRIGHT_MODULE: 'check-environment-module-that-does-not-exist',
    }, '1.66.1');
    expect(check.status).toBe('optional-missing');
    expect(check.detail).toContain('PLAYWRIGHT_MODULE');
    expect(check.detail).toContain('No fallback was attempted');
  });

  it('leaves Visual Studio/Windows SDK/WebView readiness unassessed for native build/smoke proof', async () => {
    const report = await collectDoctorReport(doctorOverrides({platform: 'win32'}));
    expect(report.checks.find(({id}) => id === 'native-prerequisites')).toMatchObject({
      status: 'not-assessed', requiredFor: [],
    });
    expect(report.policyNotes.nativePrerequisites.status).toBe('build-and-smoke-required');
    expect(report.readiness['desktop-release'].proofRequired).toBe(true);
  });
});
