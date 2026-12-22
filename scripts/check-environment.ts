import {accessSync, constants, existsSync, readFileSync, statSync} from 'node:fs';
import {spawn as nodeSpawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {delimiter, dirname, isAbsolute, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {loadPlaywright} from './playwright-runtime.mjs';
import {PROJECT_ROOT, resolveNpmLauncher} from './verify-project.ts';

export type DoctorCheckStatus = 'pass' | 'missing' | 'optional-missing' | 'not-applicable' | 'not-assessed' | 'informational-drift';
export type ReadinessArea = 'frontend-build' | 'full-test-suite' | 'desktop-release';

export interface DoctorCheck {
  id: string;
  label: string;
  status: DoctorCheckStatus;
  requiredFor: ReadinessArea[];
  observed?: string;
  detail?: string;
}

export interface ToolchainReference {
  nodeSelector: string | null;
  testedNode: string | null;
  testedNpm: string | null;
  rustChannel: string | null;
  testedRustCompiler: string | null;
  rustExactCompilerPinned: boolean | null;
  rustComponents: string[];
  rustTargets: string[];
  wasmTarget: string | null;
  testedPlaywright: string | null;
  selectorsPresent: boolean;
}

export interface DoctorReport {
  schemaVersion: 1;
  kind: 'check-environment';
  checkedAt: string;
  projectRoot: string;
  platform: string;
  readOnly: true;
  launchedUi: false;
  toolchainReference: ToolchainReference;
  checks: DoctorCheck[];
  readiness: Record<ReadinessArea, {preflightReady: boolean; blockers: string[]; proofRequired: boolean}>;
  policyNotes: {
    npmAudit: {
      status: 'separately-tracked';
      note: string;
    };
    nativePrerequisites: {
      status: 'build-and-smoke-required';
      note: string;
    };
  };
  exitCode: 0 | 1;
}

export interface ProbeResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  error?: string;
}

export type ProbeRunner = (executable: string, args: string[], cwd: string) => Promise<ProbeResult>;

export interface DoctorDependencies {
  root: string;
  platform: string;
  env: NodeJS.ProcessEnv;
  nodeVersion: string;
  findExecutable: (name: string, env: NodeJS.ProcessEnv, platform: string) => string | null;
  run: ProbeRunner;
  fileExists: (path: string) => boolean;
  directoryExists: (path: string) => boolean;
  optionalBrowser: (root: string, env: NodeJS.ProcessEnv, expectedVersion: string | null) => DoctorCheck;
  npmLauncherAvailable: boolean;
  toolchainReference: ToolchainReference;
}

function readToolchainReference(root: string): ToolchainReference {
  let nodeSelector: string | null = null;
  let testedNode: string | null = null;
  let testedNpm: string | null = null;
  let rustChannel: string | null = null;
  let testedRustCompiler: string | null = null;
  let rustExactCompilerPinned: boolean | null = null;
  let rustComponents: string[] = [];
  let rustTargets: string[] = [];
  let wasmTarget: string | null = null;
  let testedPlaywright: string | null = null;
  let selectorsPresent = true;

  try {
    nodeSelector = readFileSync(join(root, '.node-version'), 'utf8').trim();
    const rust = readFileSync(join(root, 'rust-toolchain.toml'), 'utf8');
    rustChannel = rust.match(/^channel\s*=\s*"([^"]+)"/m)?.[1] ?? null;
    rustComponents = rust.match(/^components\s*=\s*\[([^\]]*)\]/m)?.[1]?.match(/"([^"]+)"/g)?.map((value) => value.slice(1, -1)) ?? [];
    rustTargets = rust.match(/^targets\s*=\s*\[([^\]]*)\]/m)?.[1]?.match(/"([^"]+)"/g)?.map((value) => value.slice(1, -1)) ?? [];
    const versions = JSON.parse(readFileSync(join(root, 'docs', 'toolchain-versions.json'), 'utf8')) as {
      node?: {tested?: string}; npm?: {tested?: string}; rust?: {tested?: string; exactCompilerPinned?: boolean; additionalTargets?: string[]};
      browserQA?: {playwright?: string};
    };
    testedNode = versions.node?.tested ?? null;
    testedNpm = versions.npm?.tested ?? null;
    testedRustCompiler = versions.rust?.tested ?? null;
    rustExactCompilerPinned = versions.rust?.exactCompilerPinned ?? null;
    wasmTarget = versions.rust?.additionalTargets?.[0] ?? null;
    testedPlaywright = versions.browserQA?.playwright ?? null;
    selectorsPresent = Boolean(nodeSelector && rustChannel && rustComponents.length && rustTargets.length);
  } catch {
    selectorsPresent = false;
  }

  return {
    nodeSelector, testedNode, testedNpm,
    rustChannel, testedRustCompiler, rustExactCompilerPinned, rustComponents, rustTargets,
    wasmTarget, testedPlaywright, selectorsPresent,
  };
}

export function findExecutable(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): string | null {
  const extensions = platform === 'win32'
    ? (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    : [''];
  const rawPath = env.PATH ?? env.Path ?? '';
  const directories = rawPath.split(delimiter).filter(Boolean);
  const names = platform === 'win32' && !/\.[^\\/.]+$/.test(name)
    ? [name, ...extensions.map((extension) => `${name}${extension.toLowerCase()}`), ...extensions.map((extension) => `${name}${extension.toUpperCase()}`)]
    : [name];

  for (const directory of directories) {
    for (const candidateName of names) {
      const candidate = isAbsolute(candidateName) ? candidateName : join(directory, candidateName);
      try {
        const info = statSync(candidate);
        if (info.isFile()) {
          if (platform === 'win32') return candidate;
          accessSync(candidate, constants.X_OK);
          return candidate;
        }
      } catch {
        // Continue scanning PATH without invoking a shell.
      }
    }
  }
  return null;
}

export function spawnProbe(
  executable: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<ProbeResult> {
  return new Promise((resolvePromise) => {
    let child: ReturnType<typeof nodeSpawn>;
    try {
      child = nodeSpawn(executable, args, {
        cwd,
        // rustup shims can auto-install a selected toolchain. Prevent that so
        // this prerequisite probe remains read-only on fresh machines.
        env: {...env, RUSTUP_AUTO_INSTALL: '0'},
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolvePromise({exitCode: null, stdout: '', stderr: '', error: error instanceof Error ? error.message : String(error)});
      return;
    }

    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result: ProbeResult) => {
      if (settled) return;
      settled = true;
      resolvePromise(result);
    };
    child.stdout?.on('data', (chunk: Buffer | string) => { stdout += chunk.toString(); });
    child.stderr?.on('data', (chunk: Buffer | string) => { stderr += chunk.toString(); });
    child.once('error', (error) => finish({exitCode: null, stdout, stderr, error: error.message}));
    child.once('close', (exitCode) => finish({exitCode, stdout, stderr}));
  });
}

function packageVersionFromEntry(packageName: string, entry: string): string | null {
  let directory = dirname(entry);
  for (let depth = 0; depth < 6; depth += 1) {
    try {
      const metadata = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')) as {name?: string; version?: string};
      if (metadata.name === packageName && metadata.version) return metadata.version;
    } catch {
      // Walk upward until the package root is found.
    }
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return null;
}

export function createOptionalBrowserCheck(root: string, env: NodeJS.ProcessEnv, expectedVersion: string | null): DoctorCheck {
  const requireFromProject = createRequire(join(root, 'package.json'));
  const configuredOverride = env.PLAYWRIGHT_MODULE !== undefined;
  try {
    // Share the same authoritative resolver as browser verification. In
    // particular, an invalid PLAYWRIGHT_MODULE must never pass via a fallback.
    const playwright = loadPlaywright(undefined, {env}) as {
      chromium?: {executablePath?: () => string};
      default?: {chromium?: {executablePath?: () => string}};
    };
    const chromium = playwright.chromium ?? playwright.default?.chromium;
    if (!chromium?.executablePath) {
      return {
        id: 'playwright-chromium',
        label: 'Optional Playwright Chromium browser (no browser launch)',
        status: 'optional-missing',
        requiredFor: [],
        detail: 'The configured Playwright module did not expose chromium.executablePath; browser checks remain optional.',
      };
    }

    const moduleName = configuredOverride ? env.PLAYWRIGHT_MODULE! : 'playwright';
    const packageVersion = packageVersionFromEntry(moduleName, requireFromProject.resolve(moduleName));
    const executablePath = env.CHROME_PATH || chromium.executablePath();
    const browserPresent = existsSync(executablePath);
    const localVersionMatches = configuredOverride || expectedVersion === null || packageVersion === expectedVersion;
    const passed = browserPresent && localVersionMatches;
    return {
      id: 'playwright-chromium',
      label: 'Optional Playwright Chromium browser (no browser launch)',
      status: passed ? 'pass' : 'optional-missing',
      requiredFor: [],
      ...(browserPresent ? {observed: `${moduleName}@${packageVersion ?? 'unknown'}; ${executablePath}`} : {}),
      detail: passed
        ? `Resolved the ${configuredOverride ? 'explicit' : 'local'} Playwright module ${moduleName}@${packageVersion ?? 'unknown'}; Chromium executable exists. No browser was launched.`
        : !browserPresent
          ? `Resolved ${moduleName}@${packageVersion ?? 'unknown'}, but Chromium executable is not present at ${executablePath}. Optional browser check only.`
          : `Local Playwright ${packageVersion ?? 'unknown'} does not match recorded ${expectedVersion}; optional browser check only.`,
    };
  } catch (error) {
    return {
      id: 'playwright-chromium',
      label: 'Optional Playwright Chromium browser (no browser launch)',
      status: 'optional-missing',
      requiredFor: [],
      detail: `Optional browser check unavailable: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

function makeCheck(
  id: string,
  label: string,
  passed: boolean,
  requiredFor: ReadinessArea[],
  detail?: string,
  observed?: string,
): DoctorCheck {
  return {
    id,
    label,
    status: passed ? 'pass' : 'missing',
    requiredFor,
    ...(observed ? {observed} : {}),
    ...(detail ? {detail} : {}),
  };
}

function parseMajor(version: string): number | null {
  const match = version.match(/(?:^|\s)v?(\d+)\./);
  return match ? Number(match[1]) : null;
}

function sameVersion(left: string, right: string): boolean {
  return left.trim().replace(/^v/, '') === right.trim().replace(/^v/, '');
}

async function runTool(
  deps: DoctorDependencies,
  name: string,
  args: string[],
): Promise<{path: string | null; result?: ProbeResult}> {
  const executable = deps.findExecutable(name, deps.env, deps.platform);
  if (!executable) return {path: null};
  return {path: executable, result: await deps.run(executable, args, deps.root)};
}

function commandSucceeded(result: ProbeResult | undefined): boolean {
  return result !== undefined && result.exitCode === 0 && !result.error;
}

export async function collectDoctorReport(
  overrides: Partial<DoctorDependencies> = {},
): Promise<DoctorReport> {
  const root = resolve(overrides.root ?? PROJECT_ROOT);
  const platform = overrides.platform ?? process.platform;
  const env = overrides.env ?? process.env;
  const reference = overrides.toolchainReference ?? readToolchainReference(root);
  const deps: DoctorDependencies = {
    root,
    platform,
    env,
    nodeVersion: overrides.nodeVersion ?? process.version,
    findExecutable: overrides.findExecutable ?? findExecutable,
    run: overrides.run ?? ((executable, args, cwd) => spawnProbe(executable, args, cwd, env)),
    fileExists: overrides.fileExists ?? existsSync,
    directoryExists: overrides.directoryExists ?? ((path) => {
      try { return statSync(path).isDirectory(); } catch { return false; }
    }),
    optionalBrowser: overrides.optionalBrowser ?? createOptionalBrowserCheck,
    npmLauncherAvailable: overrides.npmLauncherAvailable ?? resolveNpmLauncher({projectRoot: root, env, platform}) !== null,
    toolchainReference: reference,
  };
  const checks: DoctorCheck[] = [];
  const nodeMajor = parseMajor(deps.nodeVersion);
  checks.push(makeCheck(
    'node-24', 'Node.js 24 or newer', nodeMajor !== null && nodeMajor >= 24,
    ['frontend-build', 'full-test-suite', 'desktop-release'],
    nodeMajor === null ? `Could not parse ${deps.nodeVersion}.` : `Detected Node ${nodeMajor}; the project minimum is 24.`, deps.nodeVersion,
  ));
  const selectorMatchesNode = reference.nodeSelector !== null && sameVersion(deps.nodeVersion, reference.nodeSelector);
  checks.push({
    id: 'node-version-selector',
    label: 'Node .node-version selector match',
    status: selectorMatchesNode ? 'pass' : 'informational-drift',
    requiredFor: [],
    observed: deps.nodeVersion,
    detail: `Selector is ${reference.nodeSelector ?? 'unavailable'}; tested baseline is ${reference.testedNode ?? 'unavailable'}. This check reports selection drift but does not pretend to switch Node.`,
  });
  checks.push({
    id: 'toolchain-selectors',
    label: 'Project toolchain selector files',
    status: reference.selectorsPresent && reference.nodeSelector === reference.testedNode &&
      reference.rustChannel === 'stable' && reference.rustExactCompilerPinned === false &&
      reference.rustComponents.includes('rustfmt') && reference.rustTargets.includes(reference.wasmTarget ?? 'wasm32-unknown-unknown')
      ? 'pass' : 'missing',
    requiredFor: ['frontend-build', 'full-test-suite', 'desktop-release'],
    detail: `Node ${reference.nodeSelector ?? '?'}; Rust channel ${reference.rustChannel ?? '?'}, exact compiler pinned: ${String(reference.rustExactCompilerPinned)}. Rust stable is intentionally floating; tested compiler ${reference.testedRustCompiler ?? 'not recorded'}.`,
  });

  let npmObserved: string | undefined;
  let npmPassed = false;
  if (deps.npmLauncherAvailable) {
    const launcher = resolveNpmLauncher({projectRoot: root, env, platform});
    if (launcher) {
      const result = await deps.run(launcher.executable, [...launcher.prefixArgs, '--version'], root);
      npmPassed = commandSucceeded(result);
      npmObserved = result.stdout.trim() || result.stderr.trim() || result.error;
    }
  } else if (platform !== 'win32') {
    const npmPath = deps.findExecutable('npm', env, platform);
    if (npmPath) {
      const result = await deps.run(npmPath, ['--version'], root);
      npmPassed = commandSucceeded(result);
      npmObserved = result.stdout.trim() || result.stderr.trim() || result.error;
    }
  }
  checks.push(makeCheck(
    'npm', 'npm command-line client', npmPassed,
    ['frontend-build', 'full-test-suite', 'desktop-release'],
    npmPassed ? `Invoked without a shell; project recorded npm ${reference.testedNpm ?? 'version unspecified'}.` : 'npm CLI could not be resolved or its version command failed.', npmObserved,
  ));

  const dependenciesPath = join(root, 'node_modules');
  const requiredPackages = ['vite', 'vitest', 'typescript', '@tauri-apps/cli'];
  const missingPackages = requiredPackages.filter((name) => !deps.fileExists(join(dependenciesPath, name, 'package.json')));
  checks.push(makeCheck(
    'npm-dependencies', 'Installed frontend/test npm dependencies', deps.directoryExists(dependenciesPath) && missingPackages.length === 0,
    ['frontend-build', 'full-test-suite', 'desktop-release'],
    missingPackages.length ? `Missing package(s): ${missingPackages.join(', ')}. The doctor does not run npm ci.` : 'Vite, Vitest, TypeScript, and Tauri CLI package files are present.',
  ));

  const rustup = await runTool(deps, 'rustup', ['--version']);
  checks.push(makeCheck(
    'rustup', 'rustup toolchain manager', commandSucceeded(rustup.result),
    ['frontend-build', 'full-test-suite', 'desktop-release'],
    rustup.result?.error ?? (rustup.path ? rustup.result?.stderr.trim() : 'rustup was not found on PATH.'),
    rustup.result?.stdout.trim(),
  ));

  let installedToolchains: string[] = [];
  let toolchainListResult: ProbeResult | undefined;
  if (rustup.path && commandSucceeded(rustup.result)) {
    toolchainListResult = await deps.run(rustup.path, ['toolchain', 'list'], root);
    if (commandSucceeded(toolchainListResult)) {
      installedToolchains = toolchainListResult.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    }
  }
  const stableInstalled = reference.rustChannel === 'stable' && installedToolchains.some((line) => /^stable(?:-|\s|$)/i.test(line));
  checks.push(makeCheck(
    'rust-stable-selector', 'Rust stable toolchain selected by rust-toolchain.toml', stableInstalled,
    ['frontend-build', 'full-test-suite', 'desktop-release'],
    stableInstalled
      ? `Installed ${installedToolchains.find((line) => /^stable(?:-|\s|$)/i.test(line))}; checks invoke rustup run stable explicitly. Tested rustc ${reference.testedRustCompiler ?? 'not recorded'} is informational, not an exact pin.`
      : toolchainListResult?.error ?? `The floating ${reference.rustChannel ?? 'stable'} toolchain is not installed. Doctor will not provision it.`,
    installedToolchains.join(', ') || undefined,
  ));

  const stableRustc = rustup.path && stableInstalled
    ? await deps.run(rustup.path, ['run', 'stable', 'rustc', '--version'], root)
    : undefined;
  checks.push(makeCheck(
    'rustc', 'Rust compiler from installed stable toolchain', commandSucceeded(stableRustc),
    ['frontend-build', 'full-test-suite', 'desktop-release'],
    stableRustc?.error ?? (stableInstalled ? stableRustc?.stderr.trim() : 'rustc was not invoked because stable is not installed; no auto-provisioning attempted.'),
    stableRustc?.stdout.trim(),
  ));
  const stableCargo = rustup.path && stableInstalled
    ? await deps.run(rustup.path, ['run', 'stable', 'cargo', '--version'], root)
    : undefined;
  checks.push(makeCheck(
    'cargo', 'Cargo from installed stable toolchain', commandSucceeded(stableCargo),
    ['frontend-build', 'full-test-suite', 'desktop-release'],
    stableCargo?.error ?? (stableInstalled ? stableCargo?.stderr.trim() : 'cargo was not invoked because stable is not installed; no auto-provisioning attempted.'),
    stableCargo?.stdout.trim(),
  ));

  let installedComponents = '';
  let componentListResult: ProbeResult | undefined;
  if (rustup.path && stableInstalled) {
    componentListResult = await deps.run(rustup.path, ['component', 'list', '--installed', '--toolchain', 'stable'], root);
    installedComponents = componentListResult.stdout;
  }
  const rustfmtInstalled = commandSucceeded(componentListResult) && /^rustfmt(?:-|$)/im.test(installedComponents);
  checks.push(makeCheck(
    'rustfmt', 'rustfmt component from rust-toolchain.toml', rustfmtInstalled,
    ['full-test-suite', 'desktop-release'],
    rustfmtInstalled
      ? 'rustfmt is installed in the explicit stable toolchain; no rustup component installation was attempted.'
      : componentListResult?.error ?? 'rustfmt is not listed as installed for stable; doctor does not install components.',
    rustfmtInstalled ? installedComponents.split(/\r?\n/).find((line) => /^rustfmt(?:-|$)/i.test(line.trim()))?.trim() : undefined,
  ));

  let installedTargets = '';
  let targetListResult: ProbeResult | undefined;
  if (rustup.path && stableInstalled) {
    targetListResult = await deps.run(rustup.path, ['target', 'list', '--installed', '--toolchain', 'stable'], root);
    installedTargets = targetListResult.stdout;
  }
  const expectedTarget = reference.wasmTarget ?? 'wasm32-unknown-unknown';
  const wasmInstalled = commandSucceeded(targetListResult) && installedTargets.split(/\r?\n/).some((line) => line.trim() === expectedTarget);
  const wasmDetail = wasmInstalled
    ? `${expectedTarget} is installed for explicit stable; doctor does not add targets.`
    : targetListResult?.error ?? `Target status is absent or stable is not installed. Doctor does not run rustup target add ${expectedTarget}.`;
  checks.push(makeCheck(
    'wasm32-target', 'Rust wasm32-unknown-unknown target', wasmInstalled,
    ['frontend-build', 'full-test-suite', 'desktop-release'], wasmDetail,
  ));

  if (platform === 'win32') {
    const rustDetails = rustup.path && stableInstalled
      ? await deps.run(rustup.path, ['run', 'stable', 'rustc', '-vV'], root)
      : undefined;
    const host = rustDetails?.stdout.match(/^host:\s*(.+)$/m)?.[1]?.trim();
    checks.push(makeCheck(
      'windows-rust-host', 'Windows Rust MSVC host target', commandSucceeded(rustDetails) && host?.endsWith('-pc-windows-msvc') === true,
      ['desktop-release'],
      `Observed Rust host ${host ?? 'unknown'}; rust-toolchain.toml intentionally selects stable rather than pinning an exact compiler.`,
      host,
    ));
    checks.push({
      id: 'native-prerequisites',
      label: 'Visual Studio C++ tools, Windows SDK, and WebView2 runtime',
      status: 'not-assessed',
      requiredFor: [],
      detail: 'A read-only doctor cannot establish native linker or WebView runtime readiness. The actual Tauri release build and separate native smoke test are the proof; neither is implied by this check.',
    });
  } else {
    checks.push({
      id: 'native-prerequisites',
      label: 'Windows native prerequisites (MSVC, Windows SDK, WebView2)',
      status: 'not-applicable',
      requiredFor: [],
      detail: `This host is ${platform}. Windows native prerequisites remain unverified and require Windows build/smoke evidence.`,
    });
  }

  checks.push(deps.optionalBrowser(root, env, reference.testedPlaywright));
  const areas: ReadinessArea[] = ['frontend-build', 'full-test-suite', 'desktop-release'];
  const readiness = Object.fromEntries(areas.map((area) => {
    const blockers = checks.filter((check) => check.requiredFor.includes(area) && check.status !== 'pass').map((check) => check.id);
    return [area, {preflightReady: blockers.length === 0, blockers, proofRequired: area === 'desktop-release'}];
  })) as DoctorReport['readiness'];
  return {
    schemaVersion: 1,
    kind: 'check-environment',
    checkedAt: new Date().toISOString(),
    projectRoot: root,
    platform,
    readOnly: true,
    launchedUi: false,
    toolchainReference: reference,
    checks,
    readiness,
    policyNotes: {
      npmAudit: {
        status: 'separately-tracked',
        note: 'Dependency audit findings are tracked in docs/known-issues.md. Rerun npm audit for current counts; doctor does not run it, change lockfiles, or force dependency upgrades.',
      },
      nativePrerequisites: {
        status: 'build-and-smoke-required',
        note: 'Doctor preflight does not prove Visual Studio/MSVC linking, Windows SDK availability, WebView2 installation, or native runtime acceptance.',
      },
    },
    exitCode: areas.some((area) => !readiness[area].preflightReady) ? 1 : 0,
  };
}

export async function main(args = process.argv.slice(2)): Promise<number> {
  if (args.some((arg) => arg === '--help' || arg === '-h')) {
    process.stdout.write('Usage: npm run doctor [-- --help]\n\nRead-only prerequisite and selector report. Emits one JSON object. Optional Playwright/Chromium availability does not block frontend-build or full-test-suite readiness. Native MSVC/SDK/WebView readiness is not asserted; release build and smoke evidence are required.\n');
    return 0;
  }
  if (args.length > 0) {
    process.stdout.write(`${JSON.stringify({kind: 'check-environment', exitCode: 2, error: `Unknown option: ${args[0]}`}, null, 2)}\n`);
    return 2;
  }
  const report = await collectDoctorReport();
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  return report.exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = await main();
  } catch (error) {
    process.stdout.write(`${JSON.stringify({
      schemaVersion: 1,
      kind: 'check-environment',
      readOnly: true,
      launchedUi: false,
      exitCode: 2,
      error: error instanceof Error ? error.message : String(error),
    }, null, 2)}\n`);
    process.exitCode = 2;
  }
}
