#!/usr/bin/env node
/**
 * Final release smoke check for one owned Windows executable. This script does
 * not build: pass --variant dashboard or standalone and a new output directory.
 * It uses --engine-test-profile (the dedicated .rewrite-test app identifier),
 * a unique WebView2 directory per launch, and CDP-driven real native windows.
 */
import { createHash, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { createReadStream, existsSync, lstatSync, mkdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from './playwright-runtime.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FAILURE_TOKEN = 'NATIVE_SMOKE_INJECTED_WORKSPACE_WRITE_FAILURE';
const WINDOW_TITLE_BY_LABEL = Object.freeze({ main: 'Kill Team Match History', calculator: 'Kill Team Calculator' });

function parseArgs(args) {
  const options = { variant: 'standalone' };
  const valueOptions = new Map([['--variant', 'variant'], ['--output-dir', 'outputDir'], ['--playwright-module', 'playwrightModule']]);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') { options.help = true; continue; }
    const equal = arg.indexOf('='), name = equal < 0 ? arg : arg.slice(0, equal), key = valueOptions.get(name);
    if (!key) throw new Error(`Unknown option: ${arg}`);
    const value = equal < 0 ? args[++i] : arg.slice(equal + 1);
    if (!value || value.startsWith('--')) throw new Error(`Expected a value after ${name}.`);
    options[key] = value;
  }
  if (!options.help && !['dashboard', 'standalone'].includes(options.variant)) throw new Error('--variant must be dashboard or standalone.');
  if (!options.help && !options.outputDir?.trim()) throw new Error('--output-dir is required and must not already exist.');
  return options;
}

function help() {
  console.log(`Native calculator release smoke check (no build is performed)\n\nUsage:\n  node scripts/check-calculator-native-smoke.mjs --variant dashboard|standalone --output-dir NEW-DIR [--playwright-module PATH]\n\nRun the two variants sequentially. The executable must already exist at its owned release path. The dashboard-exit check posts WM_CLOSE only to the exact visible title and HWND owned by the launched process. The report records pass/fail/not-run checks, executable SHA-256, process cleanup, and isolated WebView directories. A one-shot SQL bridge failure is attempted only for the exact calculator_workspace INSERT/UPSERT; it is restored before retry and never changes or resets database rows.`);
}

function within(parent, child) {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}
function exists(path) {
  try { lstatSync(path); return true; } catch (error) { if (error?.code === 'ENOENT') return false; throw error; }
}
function resolveMissing(path) {
  let existing = path; const rest = [];
  while (!exists(existing)) {
    const parent = dirname(existing);
    if (parent === existing) return path;
    rest.unshift(existing.slice(parent.length + (parent.endsWith(sep) ? 0 : 1))); existing = parent;
  }
  return resolve(realpathSync(existing), ...rest);
}
function outputPath(value) {
  const path = resolveMissing(resolve(ROOT, value)), project = resolveMissing(ROOT);
  if (path === project || within(path, project)) throw new Error('Output must not be the project root or one of its parents.');
  if (exists(path)) throw new Error(`Refusing to overwrite existing output: ${path}`);
  return path;
}
function hashFile(path) {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha256'), stream = createReadStream(path);
    stream.on('data', chunk => hash.update(chunk)); stream.once('error', reject);
    stream.once('end', () => resolvePromise(hash.digest('hex')));
  });
}
async function freePort() {
  const server = createServer();
  await new Promise((resolvePromise, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolvePromise); });
  const address = server.address(), port = typeof address === 'object' && address ? address.port : 0;
  await new Promise(resolvePromise => server.close(resolvePromise));
  if (!port) throw new Error('Could not reserve a WebView2 debugging port.');
  return port;
}
const exited = child => child.exitCode !== null || child.signalCode !== null;
function waitExit(child, timeoutMs) {
  if (exited(child)) return Promise.resolve(true);
  return new Promise(resolvePromise => {
    const finish = value => { clearTimeout(timer); child.removeListener('exit', onExit); resolvePromise(value); };
    const onExit = () => finish(true), timer = setTimeout(() => finish(exited(child)), timeoutMs);
    child.once('exit', onExit);
  });
}
async function pages(browser) { return browser.contexts().flatMap(context => context.pages()); }
async function windowLabel(page) {
  try { return await page.evaluate(() => window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label ?? null); } catch { return null; }
}
async function waitPage(session, label, description, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (exited(session.child)) throw new Error(`Application exited before ${description} was ready.`);
    for (const page of await pages(session.browser)) if (!page.isClosed() && await windowLabel(page) === label) return page;
    await new Promise(resolvePromise => setTimeout(resolvePromise, 150));
  }
  throw new Error(`Timed out waiting for ${description}.`);
}
async function native(page, command, extra = {}) {
  return page.evaluate(async ({ name, args }) => {
    const bridge = window.__TAURI_INTERNALS__;
    if (!bridge) throw new Error('Tauri bridge is unavailable.');
    return bridge.invoke(`plugin:window|${name}`, { label: bridge.metadata?.currentWindow?.label, ...args });
  }, { name: command, args: extra });
}
async function waitNative(page, command, expected, timeoutMs = 10_000) {
  await page.waitForFunction(async ({ name, value }) => {
    const bridge = window.__TAURI_INTERNALS__;
    try { return await bridge.invoke(`plugin:window|${name}`, { label: bridge.metadata?.currentWindow?.label }) === value; } catch { return false; }
  }, { name: command, value: expected }, { timeout: timeoutMs });
}
async function readyCalculator(page) {
  await page.locator('[data-calculation-state]').waitFor({ state: 'attached', timeout: 60_000 });
  await page.getByRole('combobox', { name: 'Attack dice', exact: true }).first().waitFor({ state: 'visible', timeout: 60_000 });
  await page.waitForFunction(() => document.querySelector('[data-calculation-state]')?.getAttribute('data-calculation-state') === 'complete', null, { timeout: 60_000 });
}
async function launch(executable, variant, playwrightModule) {
  const port = await freePort(), webviewDir = join(ROOT, '.tmp', `native-smoke-${variant}-${Date.now()}-${process.pid}-${randomUUID()}`);
  mkdirSync(dirname(webviewDir), { recursive: true }); mkdirSync(webviewDir, { recursive: false });
  const child = spawn(executable, ['--engine-test-profile'], { cwd: ROOT, stdio: 'ignore', windowsHide: false,
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`, WEBVIEW2_USER_DATA_FOLDER: webviewDir } });
  await new Promise((resolvePromise, reject) => {
    const onSpawn = () => { child.removeListener('error', onError); resolvePromise(); };
    const onError = error => { child.removeListener('spawn', onSpawn); reject(error); };
    child.once('spawn', onSpawn); child.once('error', onError);
  });
  let browser;
  try {
    let endpoint;
    for (let attempt = 0; attempt < 160; attempt += 1) {
      if (exited(child)) throw new Error(`Owned application exited during startup (code ${child.exitCode}, signal ${child.signalCode}).`);
      try { const response = await fetch(`http://127.0.0.1:${port}/json/version`); if (response.ok) { endpoint = (await response.json()).webSocketDebuggerUrl; break; } } catch { /* WebView2 startup */ }
      await new Promise(resolvePromise => setTimeout(resolvePromise, 150));
    }
    if (!endpoint) throw new Error('WebView2 CDP endpoint did not become available.');
    const { chromium } = loadPlaywright(playwrightModule);
    browser = await chromium.connectOverCDP(endpoint);
    const session = { child, browser, webviewDir, dashboard: null, calculator: null };
    if (variant === 'dashboard') {
      session.dashboard = await waitPage(session, 'main', 'dashboard window');
      const calculatorButton = session.dashboard.getByRole('button', { name: 'Calculator', exact: true });
      await calculatorButton.waitFor({ state: 'visible', timeout: 60_000 });
      // QA startup hides every configured window. Show the ready dashboard
      // before interacting so the exact-title WM_CLOSE helper can find its HWND.
      await native(session.dashboard, 'show');
      await calculatorButton.click();
      session.calculator = await waitPage(session, 'calculator', 'embedded calculator window');
    } else session.calculator = await waitPage(session, 'calculator', 'standalone calculator window');
    await readyCalculator(session.calculator);
    await native(session.calculator, 'show'); await native(session.calculator, 'set_focus');
    return session;
  } catch (error) {
    await browser?.close().catch(() => {});
    try { if (!exited(child)) child.kill(); } catch { /* cleanup below */ }
    await waitExit(child, 12_000);
    try { rmSync(webviewDir, { recursive: true, force: true }); } catch { /* report from caller if needed */ }
    throw error;
  }
}
async function requestNativeWindowClose(session, page, report) {
  const label = await windowLabel(page);
  const expectedTitle = WINDOW_TITLE_BY_LABEL[label];
  if (!expectedTitle) throw new Error(`Cannot map current Tauri window label ${JSON.stringify(label)} to an expected native title.`);
  if (!Number.isInteger(session.child.pid) || session.child.pid <= 0) throw new Error('Owned application process ID is unavailable.');

  const helper = join(ROOT, 'scripts', 'close-native-window.ps1');
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper,
    '-TargetProcessId', String(session.child.pid), '-ExpectedTitle', expectedTitle,
  ], { encoding: 'utf8', timeout: 15_000, windowsHide: true });
  if (result.error) throw new Error(`Could not request WM_CLOSE for ${label}/${expectedTitle}: ${errorText(result.error)}`);
  if (result.status !== 0) {
    throw new Error(`WM_CLOSE helper failed for ${label}/${expectedTitle} (exit ${result.status}): ${(result.stderr || result.stdout || '').trim()}`);
  }
  let details;
  try { details = JSON.parse(result.stdout.trim()); }
  catch (error) { throw new Error(`WM_CLOSE helper returned invalid diagnostics for ${label}/${expectedTitle}: ${errorText(error)}; output=${result.stdout.trim()}`); }
  if (details.processId !== session.child.pid || details.title !== expectedTitle || details.message !== 'WM_CLOSE' || details.matchedWindowCount !== 1) {
    throw new Error(`WM_CLOSE helper diagnostics did not match the owned ${label}/${expectedTitle} window: ${JSON.stringify(details)}`);
  }
  const request = { label, expectedTitle, processId: session.child.pid, hwnd: details.hwnd, message: details.message, requestedAt: new Date().toISOString() };
  report.nativeCloseRequests.push(request);
  return request;
}
async function stop(session, variant, report, dashboardExit = true) {
  if (!session) return;
  let forcedCleanup = false;
  try {
    if (variant === 'dashboard' && dashboardExit && session.dashboard && !session.dashboard.isClosed()) {
      // Deliberately leave the embedded calculator open: exercise the owned
      // dashboard HWND's real Windows close path while the calculator remains open.
      await requestNativeWindowClose(session, session.dashboard, report);
    } else if (session.calculator && !session.calculator.isClosed()) {
      // Preserve the existing non-dashboard close probe; the dashboard exit
      // regression is the check that requires a real Windows titlebar request.
      await native(session.calculator, 'close');
    }
  } catch (error) { report.cleanupWarnings.push(`Native WM_CLOSE request failed: ${String(error)}`); }
  let processStopped = await waitExit(session.child, 30_000);
  if (!processStopped) {
    forcedCleanup = true; report.forcedCleanup = true;
    try { session.child.kill(); } catch (error) { report.cleanupWarnings.push(`Could not signal owned application: ${String(error)}`); }
    processStopped = await waitExit(session.child, 12_000);
    if (!processStopped) report.cleanupWarnings.push('Owned application did not exit after forced cleanup; its WebView2 directory was retained.');
  }
  await session.browser.close().catch(error => report.cleanupWarnings.push(`CDP cleanup failed: ${String(error)}`));
  if (processStopped) {
    try { rmSync(session.webviewDir, { recursive: true, force: true }); }
    catch (error) { report.cleanupWarnings.push(`Could not remove isolated WebView2 directory: ${String(error)}`); }
  }
  report.processes.push({ exitCode: session.child.exitCode, signal: session.child.signalCode, forcedCleanup, processStopped, webviewDirectoryRemoved: !exists(session.webviewDir) });
}
async function attackField(page, preferredIndex = 0) {
  const fields = page.getByRole('combobox', { name: 'Attack dice', exact: true }), count = await fields.count();
  for (let index = preferredIndex; index < count; index += 1) {
    const field = fields.nth(index);
    if (await field.isEnabled() && await field.isVisible()) return { field, index };
  }
  throw new Error('No enabled Attack dice numeric field is available.');
}
async function readAttack(page, index = 0) {
  const { field, index: actualIndex } = await attackField(page, index), raw = await field.inputValue(), value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 6) throw new Error(`Unexpected Attack dice value: ${raw}`);
  return { value, index: actualIndex };
}
async function setAttack(page, index, value) {
  const { field } = await attackField(page, index);
  const listboxId = await field.getAttribute('aria-controls');
  if (!listboxId) throw new Error('Attack dice combobox does not identify its options listbox.');
  await field.click();
  await page.locator(`#${listboxId}`).getByRole('option', { name: String(value), exact: true }).click();
  await page.waitForFunction(({ i, v }) => {
    const fields = [...document.querySelectorAll('input[role="combobox"][aria-label="Attack dice"]')];
    return Boolean(fields[i] && !fields[i].disabled && fields[i].value === String(v));
  }, { i: index, v: value }, { timeout: 10_000 });
}
function errorText(error) {
  return typeof error === 'string' ? error : error instanceof Error ? error.message : String(error);
}
function recordOriginalValueRestored(report, value) {
  const process = report.processes.at(-1);
  const saved = process?.processStopped === true && process.exitCode === 0 && !process.forcedCleanup;
  report.originalValueRestored = {
    status: saved ? 'pass' : 'fail',
    value,
    detail: saved
      ? 'Original Attack dice value was restored through the UI and saved on a clean native close.'
      : process?.forcedCleanup
        ? 'Original Attack dice value was restored through the UI, but forced process cleanup means its save cannot be claimed.'
        : 'Original Attack dice value was restored through the UI, but a clean native close/save was not verified.',
  };
}
function maximizeAclDenial(error) {
  return /Command\s+plugin:window\|maximize\s+not allowed by ACL/i.test(errorText(error));
}
async function domWindowDimensions(page) {
  return page.evaluate(() => ({
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    outerWidth: window.outerWidth,
    outerHeight: window.outerHeight,
    availableScreenWidth: window.screen.availWidth,
    availableScreenHeight: window.screen.availHeight,
    devicePixelRatio: window.devicePixelRatio,
  }));
}
async function exerciseNativeGeometry(page) {
  const details = {
    maximization: { status: 'not-run' },
    normalSize: { status: 'not-run' },
    programmaticSizeSetter: { status: 'not-run' },
    minimumSize: { status: 'not-run', expectedInteractiveMinimumLogical: { width: 480, height: 360 }, reason: 'Not tested: programmatic set_size does not exercise Windows interactive drag-size constraints.' },
    restoredSize: { status: 'not-run' },
  };
  let maximized = false;
  try {
    await native(page, 'maximize');
    maximized = true;
    try {
      await page.waitForFunction(() =>
        window.outerWidth >= window.screen.availWidth - 24 &&
        window.outerHeight >= window.screen.availHeight - 48,
      null, { timeout: 10_000 });
      details.maximization = { status: 'pass', dimensions: await domWindowDimensions(page) };
    } catch (error) {
      details.maximization = { status: 'fail', reason: `Maximize command resolved but DOM dimensions did not reach the available screen area: ${errorText(error)}`, dimensions: await domWindowDimensions(page) };
    }
  } catch (error) {
    details.maximization = maximizeAclDenial(error)
      ? { status: 'not-run', reason: errorText(error) }
      : { status: 'fail', reason: errorText(error) };
  }

  if (maximized) {
    try {
      await native(page, 'unmaximize');
    } catch (error) {
      details.maximization = { status: 'fail', reason: `Could not restore the window after maximize: ${errorText(error)}`, dimensions: await domWindowDimensions(page).catch(() => null) };
    }
  }

  try {
    await native(page, 'set_size', { value: { Logical: { width: 800, height: 600 } } });
    details.normalSize = { status: 'pass', viewportLogical: await domWindowDimensions(page) };
  } catch (error) {
    details.normalSize = { status: 'fail', reason: errorText(error) };
  }

  try {
    await native(page, 'set_size', { value: { Logical: { width: 1, height: 1 } } });
    await page.waitForTimeout(250);
    const dimensions = await domWindowDimensions(page);
    const actualLogical = { width: dimensions.innerWidth, height: dimensions.innerHeight };
    const honored = actualLogical.width === 1 && actualLogical.height === 1;
    details.programmaticSizeSetter = {
      status: honored ? 'pass' : 'fail',
      requestedLogical: { width: 1, height: 1 },
      actualViewportLogical: actualLogical,
      devicePixelRatio: dimensions.devicePixelRatio,
      detail: honored
        ? 'The programmatic set_size request reached 1×1. This is expected for the setter path and is not evidence of a user-resize minimum-size defect.'
        : `The programmatic set_size request did not reach 1×1: ${JSON.stringify(actualLogical)} logical pixels.`,
    };
    details.minimumSize = {
      status: 'not-run',
      expectedInteractiveMinimumLogical: { width: 480, height: 360 },
      reason: 'Programmatic set_size uses the native SetWindowPos path; it does not exercise Windows WM_GETMINMAXINFO interactive tracking limits. A real drag-resize check is required to assess this minimum.',
    };
  } catch (error) {
    details.programmaticSizeSetter = { status: 'fail', reason: errorText(error) };
  } finally {
    try {
      await native(page, 'set_size', { value: { Logical: { width: 1280, height: 900 } } });
      details.restoredSize = { status: 'pass', viewportLogical: await domWindowDimensions(page) };
    } catch (error) {
      details.restoredSize = { status: 'fail', reason: errorText(error) };
    }
  }

  const subStatuses = Object.values(details).map(detail => detail.status);
  const status = subStatuses.includes('fail') ? 'fail' : subStatuses.includes('not-run') ? 'partial' : 'pass';
  const detail = details.maximization.status === 'not-run'
    ? `Maximization not run (${details.maximization.reason}); programmatic set-size and geometry restoration checks continued. Interactive minimum-size behavior remains unverified.`
    : status === 'pass' ? 'Maximization, programmatic set-size, and geometry restoration checks passed. Interactive minimum-size behavior remains unverified.'
      : 'One or more native geometry subchecks failed; interactive minimum-size behavior remains unverified and independent lifecycle checks continue.';
  return { status, detail, details };
}
async function installWriteFailure(page, { armOnCalculatorClose = false } = {}) {
  return page.evaluate(({ token, armOnCalculatorClose: closeOnly }) => {
    const bridge = window.__TAURI_INTERNALS__;
    if (!bridge || typeof bridge.invoke !== 'function') return { installed: false, reason: 'Tauri invoke bridge unavailable.' };
    const original = bridge.invoke;
    let hit = false;
    let armed = !closeOnly;
    const wrapped = function (command, args) {
      if (!armed && closeOnly && command === 'plugin:window|close' && args?.label === 'calculator') armed = true;
      const query = typeof args?.query === 'string' ? args.query.trim().toLowerCase() : '';
      if (armed && !hit && command === 'plugin:sql|execute' && args?.db === 'sqlite:kill-team.db' && query.startsWith('insert into calculator_workspace') && query.includes('on conflict(singleton)')) {
        hit = true;
        return Promise.reject(new Error(token));
      }
      return Reflect.apply(original, bridge, [command, args]);
    };
    try { bridge.invoke = wrapped; } catch { return { installed: false, reason: 'Tauri invoke bridge is not writable.' }; }
    if (bridge.invoke !== wrapped) return { installed: false, reason: 'Tauri invoke bridge rejected the wrapper.' };
    window.__nativeSmokeWriteFailure = { original, bridge, get hit() { return hit; }, restore() { bridge.invoke = original; delete window.__nativeSmokeWriteFailure; } };
    return { installed: true };
  }, { token: FAILURE_TOKEN, armOnCalculatorClose });
}
async function hookStatus(page) {
  return page.evaluate(() => Boolean(window.__nativeSmokeWriteFailure?.hit));
}
async function restoreWriteFailure(page) {
  if (!page || page.isClosed()) return;
  await page.evaluate(() => window.__nativeSmokeWriteFailure?.restore());
}
async function failedSaveRecovery(page, report) {
  const check = report.checks.failedSaveRecovery;
  const installation = await installWriteFailure(page);
  const { value, index } = await readAttack(page);
  const changed = value === 1 ? 2 : value - 1;
  if (!installation.installed) {
    check.status = 'not-run';
    check.detail = `${installation.reason} No failure was injected; the required UI input edit still proceeds.`;
    await setAttack(page, index, changed);
    return { value: changed, index };
  }
  await setAttack(page, index, changed);
  const error = page.getByRole('alert').filter({ hasText: FAILURE_TOKEN });
  try { await error.waitFor({ state: 'visible', timeout: 15_000 }); } catch { /* classified below */ }
  const intercepted = await hookStatus(page).catch(() => false);
  await restoreWriteFailure(page).catch(() => {});
  if (!intercepted) {
    check.status = 'not-run';
    check.detail = 'Exact workspace INSERT/UPSERT did not reach the one-shot bridge interceptor; no failure was injected.';
    const visible = await error.count().catch(() => 0);
    if (visible) await page.getByRole('button', { name: 'Retry workspace save', exact: true }).click().catch(() => {});
    return { value: changed, index };
  }
  check.interceptorHit = true;
  if (!(await error.isVisible().catch(() => false))) {
    check.status = 'fail';
    check.detail = 'The injected workspace-write error was intercepted but not shown in the calculator UI.';
    await page.getByRole('button', { name: 'Retry workspace save', exact: true }).click().catch(() => {});
    return { value: changed, index };
  }
  await page.getByRole('button', { name: 'Retry workspace save', exact: true }).click();
  try {
    await error.waitFor({ state: 'hidden', timeout: 15_000 });
    check.status = 'pass';
    check.detail = 'One exact workspace UPSERT was rejected, the app surfaced the error, the hook was restored, and explicit retry cleared the error.';
  } catch {
    check.status = 'fail';
    check.detail = 'The app surfaced the injected failure, but explicit retry did not clear it.';
  }
  return { value: changed, index };
}
async function failedSaveOnClose(session, variant, report) {
  const check = report.checks.failedSaveOnClose;
  if (variant !== 'dashboard') {
    check.status = 'not-run';
    check.detail = 'Not run for standalone: deliberately avoided a close-failure probe that could terminate the only QA window if the bridge interceptor is unavailable.';
    return readAttack(session.calculator);
  }

  const page = session.calculator;
  const installation = await installWriteFailure(page, { armOnCalculatorClose: true });
  if (!installation.installed) {
    check.status = 'not-run';
    check.detail = `${installation.reason} No close-failure probe was attempted.`;
    return readAttack(page);
  }

  const { value, index } = await readAttack(page);
  const changed = value === 6 ? 5 : value + 1;
  await setAttack(page, index, changed);
  // Closing only the embedded calculator is safe here: the dashboard remains
  // alive even if the bridge hook fails to intercept the save.
  await native(page, 'close');
  try {
    await page.waitForFunction(() => Boolean(window.__nativeSmokeWriteFailure?.hit), null, { timeout: 15_000 });
  } catch { /* classified as not-run below */ }
  const intercepted = await hookStatus(page).catch(() => false);
  await restoreWriteFailure(page).catch(() => {});

  if (!intercepted) {
    check.status = 'not-run';
    check.detail = 'The exact workspace UPSERT did not reach the one-shot interceptor during calculator close; no close-save failure was confirmed.';
    const visible = await native(page, 'is_visible').catch(() => false);
    if (!visible) {
      await session.dashboard.getByRole('button', { name: 'Calculator', exact: true }).click();
      await waitNative(page, 'is_visible', true);
      await readyCalculator(page);
    }
    return { value: changed, index };
  }

  check.interceptorHit = true;
  try {
    await waitNative(page, 'is_visible', false);
    await session.dashboard.getByRole('button', { name: 'Calculator', exact: true }).click();
    await waitNative(page, 'is_visible', true);
    await readyCalculator(page);
    const error = page.getByRole('alert').filter({ hasText: FAILURE_TOKEN }).first();
    await error.waitFor({ state: 'visible', timeout: 15_000 });
    if (exited(session.child)) throw new Error('The QA application exited after a failed calculator close save.');
    await page.getByRole('button', { name: 'Retry workspace save', exact: true }).click();
    await error.waitFor({ state: 'hidden', timeout: 15_000 });
    check.status = 'pass';
    check.closeRejected = true;
    check.retryCleared = true;
    check.detail = 'A close-time workspace UPSERT was rejected, the save error remained recoverable after reopening the calculator, and explicit retry cleared it without exiting the dashboard.';
  } catch (error) {
    check.status = 'fail';
    check.detail = `Close-time save failure did not recover as expected: ${String(error)}`;
  }
  return { value: changed, index };
}

async function dashboardToggleCycles(session, report) {
  const check = report.checks.dashboardToggleCycles;
  if (!session.dashboard) { check.status = 'not-run'; check.detail = 'Dashboard-only check.'; return; }
  for (let cycle = 0; cycle < 2; cycle += 1) {
    await session.dashboard.getByRole('button', { name: 'Calculator', exact: true }).click();
    await waitNative(session.calculator, 'is_visible', false);
    await session.dashboard.getByRole('button', { name: 'Calculator', exact: true }).click();
    await waitNative(session.calculator, 'is_visible', true);
    await readyCalculator(session.calculator);
  }
  check.status = 'pass';
  check.detail = 'Calculator was hidden and reopened twice through the dashboard action and native close/save lifecycle.';
}
async function openAfterRestart(session, variant) {
  if (variant === 'standalone') return session.calculator;
  // launch() opens and readies the embedded calculator on every fresh process.
  // Toggling here would hide the already-visible window and make the readiness
  // check fail against a hidden restart session.
  await waitNative(session.calculator, 'is_visible', true);
  await readyCalculator(session.calculator);
  return session.calculator;
}

async function main() {
  let options;
  try { options = parseArgs(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 2; return; }
  if (options.help) { help(); return; }
  let out;
  try { out = outputPath(options.outputDir); } catch (error) { console.error(error.message); process.exitCode = 2; return; }
  const executable = resolve(ROOT, options.variant === 'dashboard' ? 'src-tauri/target/release/kill-team-match-history.exe' : 'calculator-target/release/kill-team-calculator.exe');
  const report = {
    version: 1, variant: options.variant, startedAt: new Date().toISOString(), executable, qaArgument: '--engine-test-profile',
    qaIdentifierSuffix: '.rewrite-test', webviewDirectories: [], nativeCloseRequests: [], executableFingerprint: null,
    originalValueRestored: { status: 'not-run', value: null, detail: 'Original Attack dice restoration has not been attempted.' }, checks: {
      nativeGeometry: { status: 'not-run' }, dashboardToggleCycles: { status: 'not-run' }, failedSaveRecovery: { status: 'not-run' }, failedSaveOnClose: { status: 'not-run' },
      latestInputOnCloseAndRestart: { status: 'not-run' }, dashboardExitWithCalculatorOpen: { status: 'not-run' }, standaloneClose: { status: 'not-run' },
    }, processes: [], cleanupWarnings: [], failure: null,
  };
  let created = false;
  let active = null;
  let inputOriginal = null;
  let restoreIndex = 0;
  let dashboardExitProcess = null;
  let runError = null;
  const closeActive = async (dashboardExit = true) => {
    if (!active) return;
    const session = active;
    active = null;
    report.webviewDirectories.push(session.webviewDir);
    await stop(session, options.variant, report, dashboardExit);
  };
  try {
    mkdirSync(dirname(out), { recursive: true });
    mkdirSync(out, { recursive: false });
    created = true;
    if (!existsSync(executable) || !statSync(executable).isFile()) throw new Error(`Owned release executable not found: ${executable}. Build it separately; this script never builds.`);
    const stat = statSync(executable);
    report.executableFingerprint = { sha256: await hashFile(executable), bytes: stat.size, modifiedAt: stat.mtime.toISOString() };

    active = await launch(executable, options.variant, options.playwrightModule);
    report.webviewDirectories.push(active.webviewDir);
    const page = active.calculator;
    try {
      Object.assign(report.checks.nativeGeometry, await exerciseNativeGeometry(page));
    } catch (error) {
      report.checks.nativeGeometry.status = 'fail';
      report.checks.nativeGeometry.detail = `Native geometry probe failed unexpectedly; independent lifecycle checks continued: ${errorText(error)}`;
    }
    await dashboardToggleCycles(active, report);
    const original = await readAttack(page);
    inputOriginal = original.value;
    restoreIndex = original.index;
    const failedSave = await failedSaveRecovery(page, report);
    const closeSave = await failedSaveOnClose(active, options.variant, report);
    const changed = closeSave ?? failedSave ?? { value: inputOriginal === 1 ? 2 : inputOriginal - 1, index: restoreIndex };
    // Both save-failure probes edit through the UI; their last value is what
    // the subsequent native close/restart persistence check expects.
    report.checks.latestInputOnCloseAndRestart.expectedValue = changed.value;
    report.checks.latestInputOnCloseAndRestart.originalValue = inputOriginal;
    if (options.variant === 'dashboard') {
      await closeActive(true);
      dashboardExitProcess = report.processes.at(-1) ?? null;
      report.checks.dashboardExitWithCalculatorOpen.status = 'not-run';
      report.checks.dashboardExitWithCalculatorOpen.detail = 'Dashboard WM_CLOSE was sent to the exact owned main-window HWND while its calculator window was open. Process exit was observed; this check remains pending until restart verifies the latest workspace value.';
    } else {
      await closeActive(false);
      const process = report.processes.at(-1);
      report.checks.standaloneClose.status = process?.exitCode === 0 && !process?.forcedCleanup ? 'pass' : 'fail';
      report.checks.standaloneClose.detail = 'Standalone calculator native close was requested and owned process exit was awaited.';
    }

    active = await launch(executable, options.variant, options.playwrightModule);
    report.webviewDirectories.push(active.webviewDir);
    const restartPage = await openAfterRestart(active, options.variant);
    const stored = await readAttack(restartPage, restoreIndex);
    report.checks.latestInputOnCloseAndRestart.actualValue = stored.value;
    report.checks.latestInputOnCloseAndRestart.status = stored.value === changed.value ? 'pass' : 'fail';
    report.checks.latestInputOnCloseAndRestart.detail = stored.value === changed.value
      ? 'The UI-edited Attack dice value was present after native close and a fresh process launched with the same isolated QA identifier.'
      : `Expected ${changed.value} after restart, observed ${stored.value}.`;
    if (options.variant === 'dashboard') {
      const cleanExit = dashboardExitProcess?.processStopped === true && dashboardExitProcess.exitCode === 0 && !dashboardExitProcess.forcedCleanup;
      const latestSaveVerified = report.checks.latestInputOnCloseAndRestart.status === 'pass';
      report.checks.dashboardExitWithCalculatorOpen.status = cleanExit && latestSaveVerified ? 'pass' : 'fail';
      report.checks.dashboardExitWithCalculatorOpen.detail = cleanExit && latestSaveVerified
        ? 'The owned dashboard exited cleanly through its real Windows WM_CLOSE path with the calculator open, and the latest UI-edited workspace value was verified after restart.'
        : `Dashboard WM_CLOSE exit/save verification failed: cleanExit=${cleanExit}, latestValueSaved=${latestSaveVerified}, process=${JSON.stringify(dashboardExitProcess)}.`;
    }
    await setAttack(restartPage, restoreIndex, inputOriginal);
    await closeActive(options.variant === 'dashboard');
    recordOriginalValueRestored(report, inputOriginal);
  } catch (error) {
    runError = error instanceof Error ? error : new Error(String(error));
    report.failure = runError.stack ?? runError.message;
  } finally {
    if (active) {
      try {
        await restoreWriteFailure(active.calculator);
        if (inputOriginal !== null && active.calculator && !active.calculator.isClosed()) {
          const current = await readAttack(active.calculator, restoreIndex).catch(() => null);
          if (current && current.value !== inputOriginal) await setAttack(active.calculator, restoreIndex, inputOriginal);
        }
      } catch (error) { report.cleanupWarnings.push(`Could not restore original Attack dice value during cleanup: ${String(error)}`); }
      await closeActive(options.variant === 'dashboard').catch(error => report.cleanupWarnings.push(`Application shutdown cleanup failed: ${String(error)}`));
    }
    if (inputOriginal !== null && report.originalValueRestored.status === 'not-run') {
      recordOriginalValueRestored(report, inputOriginal);
    }
    report.finishedAt = new Date().toISOString();
    if (created) {
      try { writeFileSync(join(out, 'native-smoke-report.json'), JSON.stringify(report, null, 2)); }
      catch (error) { runError ??= error instanceof Error ? error : new Error(String(error)); }
    }
    console.log(JSON.stringify({ variant: options.variant, outputDirectory: out, executable: report.executableFingerprint, checks: report.checks, originalValueRestored: report.originalValueRestored, processes: report.processes, cleanupWarnings: report.cleanupWarnings, failure: report.failure }, null, 2));
  }
  if (runError || Object.values(report.checks).some(check => check.status === 'fail')) {
    if (runError) console.error(runError.stack ?? runError.message);
    process.exitCode = 1;
  }
}

await main();
