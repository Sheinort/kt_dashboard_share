#!/usr/bin/env node
/**
 * Capture standalone native calculator screenshots at the reference window
 * sizes. All application data is isolated with --engine-test-profile; the
 * WebView2 user-data directory is unique per run and kept out of evidence.
 *
 * Examples:
 *   node scripts/check-calculator-native-ui.mjs --phase source-baseline --output-dir artifacts/calculator-native-ui/source-baseline
 *   node scripts/check-calculator-native-ui.mjs --phase dashboard-check --variant dashboard --output-dir artifacts/calculator-native-ui/dashboard-check
 *
 * This script does not build the app. Run the foreground process through the
 * visible computer-use tool when actually capturing native UI evidence.
 */
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import {
  existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync,
  rmSync, statSync, writeFileSync, createReadStream,
} from 'node:fs';
import {
  dirname, extname, isAbsolute, join, relative, resolve, sep,
} from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from './playwright-runtime.mjs';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGINAL_EVIDENCE_ROOT = resolve(PROJECT_ROOT, 'artifacts/calculator-ui-audit-2026-10-23');
const NATIVE_SIZES = [
  [2560, 1440], [1920, 1080], [1600, 900], [1280, 900],
  [1100, 800], [800, 600], [480, 360],
];
const SOURCE_DIRECTORIES = ['src', 'src-tauri', 'crates/calculator-engine'];
const SOURCE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.css', '.html', '.json', '.rs', '.sql',
  '.toml', '.svg', '.lock',
]);
const SKIP_DIRECTORIES = new Set([
  '.git', '.tmp', '.test-temp', 'artifacts', 'calculator-target', 'coverage',
  'dist', 'gen', 'node_modules', 'target',
]);

function parseArgs(argv) {
  const options = {
    phase: undefined,
    outputDir: undefined,
    variant: 'standalone',
  };
  const values = new Map([
    ['--phase', 'phase'],
    ['--output-dir', 'outputDir'],
    ['--variant', 'variant'],
    ['--playwright-module', 'playwrightModule'],
  ]);
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    const separator = arg.indexOf('=');
    const name = separator < 0 ? arg : arg.slice(0, separator);
    const inlineValue = separator < 0 ? undefined : arg.slice(separator + 1);
    const key = values.get(name);
    if (!key) throw new Error(`Unknown option: ${arg}`);
    const value = inlineValue ?? argv[++index];
    if (!value || value.startsWith('--')) throw new Error(`Expected a value after ${name}.`);
    options[key] = value;
  }
  if (options.help) return options;
  if (!options.phase?.trim()) throw new Error('Set --phase NAME.');
  if (!options.outputDir?.trim()) throw new Error('Set --output-dir DIR to a new path that does not already exist.');
  if (!['standalone', 'dashboard'].includes(options.variant)) throw new Error('--variant must be standalone or dashboard.');
  return options;
}

function printHelp() {
  console.log(`Calculator native UI evidence capture

Required:
  --phase NAME                 Evidence phase label
  --output-dir DIR             New output directory; existing paths are never overwritten

Options:
  --variant standalone|dashboard  Capture the standalone calculator (default), or launch the
                                  dashboard and open Calculator through its accessible button
  --playwright-module PATH        Playwright module path (or PLAYWRIGHT_MODULE)
  --help                          Show this help

Captures default Shoot and Fight at seven native logical window sizes. Uses the
--engine-test-profile QA identity and a unique WebView2 directory under .tmp.
This script does not build the application or change the original audit evidence.`);
}

function isWithin(parent, child) {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

function pathsOverlap(first, second) {
  return isWithin(first, second) || isWithin(second, first);
}

function pathExists(path) {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

// Resolve through the closest existing ancestor too, so a symlinked parent
// cannot redirect newly-created output into the immutable original evidence.
function canonicalizeMissingPath(path) {
  let existing = path;
  const remainder = [];
  while (!pathExists(existing)) {
    const parent = dirname(existing);
    if (parent === existing) return path;
    remainder.unshift(existing.slice(parent.length + (parent.endsWith(sep) ? 0 : 1)));
    existing = parent;
  }
  return resolve(realpathSync(existing), ...remainder);
}

function safeOutputPath(value) {
  const requested = resolve(PROJECT_ROOT, value);
  const outputDir = canonicalizeMissingPath(requested);
  const originalRoot = canonicalizeMissingPath(ORIGINAL_EVIDENCE_ROOT);
  if (pathsOverlap(outputDir, originalRoot)) {
    throw new Error(`Refusing to write into or over the immutable original evidence tree: ${ORIGINAL_EVIDENCE_ROOT}`);
  }
  if (outputDir === PROJECT_ROOT || isWithin(outputDir, PROJECT_ROOT)) {
    throw new Error('Evidence output must not be the project root or one of its parents.');
  }
  if (pathExists(outputDir)) throw new Error(`Refusing to overwrite existing output/evidence: ${outputDir}`);
  return outputDir;
}

function sha256File(path) {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(path);
    stream.on('data', chunk => hash.update(chunk));
    stream.once('error', reject);
    stream.once('end', () => resolvePromise(hash.digest('hex')));
  });
}

function sourceFingerprint() {
  const files = [];
  const addTree = directory => {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (!SKIP_DIRECTORIES.has(entry.name)) addTree(path);
      } else if (entry.isFile() && SOURCE_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
        // The generated Rust/WASM output is not source; it is neither included
        // in the manifest nor touched by this capture script.
        if (path.endsWith('src/generated/calculator-engine.wasm')) continue;
        const bytes = readFileSync(path);
        files.push({
          path: relative(PROJECT_ROOT, path).replaceAll('\\', '/'),
          bytes: bytes.byteLength,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        });
      }
    }
  };
  for (const directory of SOURCE_DIRECTORIES) addTree(join(PROJECT_ROOT, directory));
  for (const path of [
    'package.json', 'package-lock.json', 'index.html', 'calculator.html',
    'vite.config.ts', 'tsconfig.json',
  ]) {
    const absolutePath = join(PROJECT_ROOT, path);
    if (!existsSync(absolutePath)) continue;
    const bytes = readFileSync(absolutePath);
    files.push({ path, bytes: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return {
    algorithm: 'sha256',
    identity: createHash('sha256').update(JSON.stringify(files)).digest('hex'),
    fileCount: files.length,
    files,
  };
}

async function reservePort() {
  const server = createServer();
  await new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolvePromise);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : undefined;
  await new Promise(resolvePromise => server.close(resolvePromise));
  if (!port) throw new Error('Could not reserve a WebView2 debugging port.');
  return port;
}


function childHasExited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

function waitForChildExit(child, timeoutMs) {
  if (childHasExited(child)) return Promise.resolve(true);
  return new Promise(resolvePromise => {
    let timer;
    const finish = result => {
      if (timer) clearTimeout(timer);
      child.removeListener('exit', onExit);
      child.removeListener('error', onError);
      resolvePromise(result);
    };
    const onExit = () => finish(true);
    const onError = () => {
      if (childHasExited(child)) finish(true);
      else if (timeoutMs !== undefined) finish(false);
    };
    child.once('exit', onExit);
    child.on('error', onError);
    if (timeoutMs !== undefined) timer = setTimeout(() => finish(childHasExited(child)), timeoutMs);
    if (childHasExited(child)) finish(true);
  });
}

async function stopChildAndWait(child, report) {
  if (!child || !child.pid || childHasExited(child)) return;
  if (await waitForChildExit(child, 12_000)) return;
  report.forcedCleanup = true;
  try {
    child.kill();
  } catch (error) {
    report.cleanupWarnings.push(`Could not signal the native process: ${String(error)}`);
  }
  // Do not leave an owned native app running after the foreground script ends.
  // After requesting termination, wait for the actual process exit event.
  await waitForChildExit(child);
}

function allPages(browser) {
  return browser.contexts().flatMap(context => context.pages());
}

async function currentWindowLabel(page) {
  try {
    return await page.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label ?? null);
  } catch {
    return null;
  }
}

async function waitForPage(browser, predicate, child, description, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (childHasExited(child)) throw new Error(`Native application exited before ${description} was ready (code=${child.exitCode}, signal=${child.signalCode}).`);
    for (const page of allPages(browser)) {
      if (page.isClosed()) continue;
      if (await predicate(page)) return page;
    }
    await new Promise(resolvePromise => setTimeout(resolvePromise, 150));
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

async function waitForCalculation(page) {
  await page.locator('[data-calculation-state]').waitFor({ state: 'attached', timeout: 60_000 });
  await page.waitForFunction(
    () => document.querySelector('[data-calculation-state]')?.getAttribute('data-calculation-state') === 'complete',
    null,
    { timeout: 60_000 },
  );
  await page.evaluate(() => new Promise(resolvePromise => requestAnimationFrame(() => requestAnimationFrame(resolvePromise))));
}

async function readMode(page) {
  const shoot = await page.getByRole('button', { name: 'Shoot', exact: true }).count();
  if (shoot) return 'shoot';
  const fight = await page.getByRole('button', { name: 'Fight', exact: true }).count();
  if (fight) return 'fight';
  throw new Error('Calculator mode toggle was not found by its accessible name.');
}

async function setMode(page, mode) {
  const current = await readMode(page);
  if (current !== mode) {
    await page.getByRole('button', { name: current === 'shoot' ? 'Shoot' : 'Fight', exact: true }).click();
    await waitForCalculation(page);
  }
}

async function setNativeWindowSize(page, width, height) {
  const label = await page.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label ?? 'calculator');
  await page.evaluate(async ({ windowLabel, requestedWidth, requestedHeight }) => {
    await window.__TAURI_INTERNALS__.invoke('plugin:window|set_size', {
      label: windowLabel,
      value: { Logical: { width: requestedWidth, height: requestedHeight } },
    });
  }, { windowLabel: label, requestedWidth: width, requestedHeight: height });
  await page.waitForTimeout(300);
  await page.evaluate(() => new Promise(resolvePromise => requestAnimationFrame(() => requestAnimationFrame(resolvePromise))));
  return page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    devicePixelRatio,
    pageOverflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
  }));
}

async function closeSettingsIfOpen(page) {
  const close = page.getByRole('button', { name: 'Close settings', exact: true });
  if (await close.count()) {
    await close.click();
    await page.getByRole('dialog', { name: 'Settings', exact: true }).waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
  }
}

async function setLayout(page, desiredLayout, report) {
  const settingsButton = page.getByRole('button', { name: 'Settings', exact: true });
  if ((await settingsButton.count()) === 0) {
    report.layoutToggleAvailable = false;
    report.layoutHandling = 'Settings control unavailable; existing layout left unchanged.';
    return false;
  }
  await settingsButton.click();
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  await dialog.waitFor({ state: 'visible', timeout: 15_000 });
  const toggle = dialog.getByRole('switch', { name: /Mobile layout/i });
  if ((await toggle.count()) === 0) {
    report.layoutToggleAvailable = false;
    report.layoutHandling = 'Mobile layout switch is not present; existing layout left unchanged.';
    await closeSettingsIfOpen(page);
    return false;
  }
  report.layoutToggleAvailable = true;
  const checked = (await toggle.getAttribute('aria-checked')) === 'true';
  const currentLayout = checked ? 'mobile' : 'desktop';
  if (currentLayout !== desiredLayout) {
    await toggle.click();
    await page.waitForFunction(
      expected => document.documentElement.dataset.calculatorLayoutMode === expected,
      desiredLayout,
      { timeout: 15_000 },
    );
  }
  await closeSettingsIfOpen(page);
  return currentLayout !== desiredLayout;
}

async function showAndFocusCalculator(page, label) {
  await page.evaluate(async windowLabel => {
    const internals = window.__TAURI_INTERNALS__;
    if (!internals) throw new Error('Tauri window bridge is unavailable.');
    await internals.invoke('plugin:window|show', { label: windowLabel });
    await internals.invoke('plugin:window|set_focus', { label: windowLabel });
  }, label);
}

async function closeNativeWindow(page, label) {
  if (!page || page.isClosed()) return;
  await page.evaluate(async windowLabel => {
    const internals = window.__TAURI_INTERNALS__;
    if (!internals) throw new Error('Tauri window bridge is unavailable while closing the native window.');
    await internals.invoke('plugin:window|close', { label: windowLabel });
  }, label);
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
    return;
  }
  if (options.help) {
    printHelp();
    return;
  }

  let outputDir;
  try {
    outputDir = safeOutputPath(options.outputDir);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
    return;
  }

  const executable = resolve(PROJECT_ROOT, options.variant === 'standalone'
    ? 'calculator-target/release/kill-team-calculator.exe'
    : 'src-tauri/target/release/kill-team-match-history.exe');
  const report = {
    version: 1,
    phase: options.phase,
    variant: options.variant,
    startedAt: new Date().toISOString(),
    source: 'Existing native release executable; this script does not build.',
    executable,
    executableFingerprint: null,
    sourceFingerprint: null,
    qaProfile: '--engine-test-profile',
    webviewUserDataFolder: null,
    dashboardLaunchControl: options.variant === 'dashboard' ? { role: 'button', accessibleName: 'Calculator' } : null,
    referenceSizes: NATIVE_SIZES.map(([width, height]) => ({ width, height, units: 'logical pixels' })),
    environment: null,
    originalMode: null,
    originalLayout: null,
    layoutToggleAvailable: null,
    layoutHandling: null,
    captures: [],
    cleanupWarnings: [],
    failure: null,
  };

  let outputCreated = false;
  let nativeDir;
  let webviewDirectory;
  let child;
  let browser;
  let calculatorPage;
  let dashboardPage;
  let originalMode;
  let originalLayout;
  let layoutChanged = false;
  let runError;

  try {
    mkdirSync(dirname(outputDir), { recursive: true });
    mkdirSync(outputDir, { recursive: false });
    outputCreated = true;
    nativeDir = join(outputDir, 'native');
    mkdirSync(nativeDir, { recursive: false });

    if (!existsSync(executable) || !statSync(executable).isFile()) {
      throw new Error(`Release executable not found: ${executable}. Build it separately; this script never builds.`);
    }
    const executableStat = statSync(executable);
    report.executableFingerprint = {
      sha256: await sha256File(executable),
      bytes: executableStat.size,
      modifiedAt: executableStat.mtime.toISOString(),
    };
    report.sourceFingerprint = sourceFingerprint();

    const webviewRoot = join(PROJECT_ROOT, '.tmp');
    mkdirSync(webviewRoot, { recursive: true });
    webviewDirectory = join(webviewRoot, `calculator-native-ui-${Date.now()}-${process.pid}-${randomUUID()}`);
    mkdirSync(webviewDirectory, { recursive: false });
    report.webviewUserDataFolder = webviewDirectory;

    const port = await reservePort();
    child = spawn(executable, ['--engine-test-profile'], {
      cwd: PROJECT_ROOT,
      stdio: 'ignore',
      windowsHide: false,
      env: {
        ...process.env,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
        WEBVIEW2_USER_DATA_FOLDER: webviewDirectory,
      },
    });
    child.on('error', error => report.cleanupWarnings.push(`Native child process error: ${error.message}`));
    const spawnResult = await new Promise(resolvePromise => {
      const onSpawn = () => {
        child.removeListener('error', onError);
        resolvePromise({ spawned: true });
      };
      const onError = error => {
        child.removeListener('spawn', onSpawn);
        resolvePromise({ error });
      };
      child.once('spawn', onSpawn);
      child.once('error', onError);
    });
    if ('error' in spawnResult) throw spawnResult.error;

    let endpoint;
    for (let attempt = 0; attempt < 120; attempt += 1) {
      if (childHasExited(child)) throw new Error(`Native application exited before WebView2 debugging was available (code=${child.exitCode}, signal=${child.signalCode}).`);
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json/version`);
        if (response.ok) {
          endpoint = (await response.json()).webSocketDebuggerUrl;
          break;
        }
      } catch { /* WebView2 may still be starting. */ }
      await new Promise(resolvePromise => setTimeout(resolvePromise, 150));
    }
    if (!endpoint) throw new Error('Native WebView2 debugging endpoint did not become available.');

    const { chromium } = loadPlaywright(options.playwrightModule);
    browser = await chromium.connectOverCDP(endpoint);

    if (options.variant === 'dashboard') {
      dashboardPage = await waitForPage(
        browser,
        async page => await currentWindowLabel(page) === 'main',
        child,
        'the dashboard window',
      );
      // This accessible name is the actual aria-label on the dashboard's
      // calculator action button in src/app/App.tsx.
      await dashboardPage.getByRole('button', { name: 'Calculator', exact: true }).click();
      calculatorPage = await waitForPage(
        browser,
        async page => await currentWindowLabel(page) === 'calculator',
        child,
        'the calculator window opened from the dashboard',
      );
    } else {
      calculatorPage = await waitForPage(
        browser,
        async page => await currentWindowLabel(page) === 'calculator',
        child,
        'the standalone calculator window',
      );
      await showAndFocusCalculator(calculatorPage, 'calculator');
    }

    await calculatorPage.locator('[data-calculation-state]').waitFor({ state: 'attached', timeout: 60_000 });
    await waitForCalculation(calculatorPage);
    report.environment = await calculatorPage.evaluate(() => ({
      userAgent: navigator.userAgent,
      devicePixelRatio,
      screen: {
        width: screen.width,
        height: screen.height,
        availWidth: screen.availWidth,
        availHeight: screen.availHeight,
      },
      layout: document.documentElement.dataset.calculatorLayoutMode ?? null,
      windowLabel: window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label ?? null,
    }));

    originalMode = await readMode(calculatorPage);
    originalLayout = report.environment.layout;
    report.originalMode = originalMode;
    report.originalLayout = originalLayout;

    // Capture a desktop layout when the current app still offers the optional
    // mobile-layout switch. Newer UI revisions may remove that switch entirely.
    if (originalLayout === 'mobile') {
      layoutChanged = await setLayout(calculatorPage, 'desktop', report);
      await waitForCalculation(calculatorPage);
    } else {
      report.layoutToggleAvailable = null;
      report.layoutHandling = 'No layout change required; original layout was not mobile.';
    }

    for (const mode of ['shoot', 'fight']) {
      // Re-center mode switching at a comfortable native geometry; the prior
      // mode's final reference size is only 480x360.
      await setNativeWindowSize(calculatorPage, 1280, 900);
      await setMode(calculatorPage, mode);
      for (const [width, height] of NATIVE_SIZES) {
        // Tauri Window.setSize expects Size under `value`, with `label`; the
        // Logical variant prevents accidental physical-pixel sizing.
        const actual = await setNativeWindowSize(calculatorPage, width, height);
        const filename = `${mode}-requested-${width}x${height}-actual-${actual.width}x${actual.height}.png`;
        const filepath = join(nativeDir, filename);
        await calculatorPage.screenshot({ path: filepath, animations: 'disabled' });
        report.captures.push({
          mode,
          requested: { width, height, units: 'logical pixels' },
          actual,
          file: `native/${filename}`,
        });
      }
    }
  } catch (error) {
    runError = error instanceof Error ? error : new Error(String(error));
    report.failure = runError.stack ?? runError.message;
  } finally {
    if (calculatorPage && !calculatorPage.isClosed()) {
      try {
        if (originalMode) {
          await setNativeWindowSize(calculatorPage, 1280, 900);
          const currentMode = await readMode(calculatorPage);
          if (currentMode !== originalMode) {
            await setMode(calculatorPage, originalMode);
            report.modeRestored = true;
          } else report.modeRestored = true;
        }
      } catch (error) {
        report.modeRestored = false;
        report.cleanupWarnings.push(`Could not restore the original calculator mode: ${String(error)}`);
      }
      if (layoutChanged && originalLayout === 'mobile') {
        try {
          const changedAgain = await setLayout(calculatorPage, 'mobile', report);
          report.layoutRestored = changedAgain || (await calculatorPage.evaluate(() => document.documentElement.dataset.calculatorLayoutMode === 'mobile'));
        } catch (error) {
          report.layoutRestored = false;
          report.cleanupWarnings.push(`Could not restore the original calculator layout: ${String(error)}`);
        }
      } else if (originalLayout !== null) {
        report.layoutRestored = true;
      }
    }

    // Close through Tauri's own window command, then wait for the launched app
    // process to exit. Dashboard mode closes the calculator first and dashboard
    // second so the retained embedded window cannot keep the QA app alive.
    if (options.variant === 'dashboard') {
      try {
        if (calculatorPage && !calculatorPage.isClosed()) await closeNativeWindow(calculatorPage, 'calculator');
      } catch (error) {
        report.cleanupWarnings.push(`Could not close the calculator window cleanly: ${String(error)}`);
      }
      try {
        if (dashboardPage && !dashboardPage.isClosed()) await closeNativeWindow(dashboardPage, 'main');
      } catch (error) {
        report.cleanupWarnings.push(`Could not close the dashboard window cleanly: ${String(error)}`);
      }
    } else {
      try {
        if (calculatorPage && !calculatorPage.isClosed()) await closeNativeWindow(calculatorPage, 'calculator');
      } catch (error) {
        report.cleanupWarnings.push(`Could not close the standalone calculator cleanly: ${String(error)}`);
      }
    }

    if (child) await stopChildAndWait(child, report).catch(error => report.cleanupWarnings.push(`Waiting for native process exit failed: ${String(error)}`));
    await browser?.close().catch(error => report.cleanupWarnings.push(`Closing the Playwright CDP connection failed: ${String(error)}`));
    if (webviewDirectory && pathExists(webviewDirectory)) {
      try {
        rmSync(webviewDirectory, { recursive: true, force: true });
        report.webviewDirectoryRemoved = true;
      } catch (error) {
        report.webviewDirectoryRemoved = false;
        report.cleanupWarnings.push(`Could not remove the isolated WebView2 directory after application exit: ${String(error)}`);
      }
    }

    report.finishedAt = new Date().toISOString();
    if (child) report.process = { exitCode: child.exitCode, signal: child.signalCode, forcedCleanup: Boolean(report.forcedCleanup) };
    if (outputCreated) {
      try {
        writeFileSync(join(outputDir, 'native-report.json'), JSON.stringify(report, null, 2));
      } catch (error) {
        runError ??= error instanceof Error ? error : new Error(String(error));
        console.error(`Could not write native report: ${runError.message}`);
      }
    }
    console.log(JSON.stringify({
      phase: options.phase,
      variant: options.variant,
      outputDirectory: outputDir,
      captures: report.captures.length,
      executableSha256: report.executableFingerprint?.sha256 ?? null,
      sourceFingerprint: report.sourceFingerprint?.identity ?? null,
      failure: report.failure,
      cleanupWarnings: report.cleanupWarnings,
    }, null, 2));
  }

  if (runError) {
    console.error(runError.stack ?? runError.message);
    process.exitCode = 1;
  }
}

await main();
