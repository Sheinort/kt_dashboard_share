#!/usr/bin/env node
/**
 * Repeatable headed-browser evidence harness for the calculator UI.
 *
 * Run this script through the visible computer-use tool. It does not alter app
 * source or install test hooks: its request/state probes are injected into the
 * isolated browser page before the app loads. The browser-preview repository is
 * used as-is; this script never seeds pretend persistence or reads a user's DB.
 *
 * Examples:
 *   node scripts/check-calculator-ui.mjs --phase source-baseline --output-dir artifacts/calculator-ui-runs/source-baseline
 *   node scripts/check-calculator-ui.mjs --phase css-final --output-dir artifacts/calculator-ui-runs/css-final --baseline-issues artifacts/calculator-ui-runs/source-baseline/issue-report.json --sweep-step 1
 *   CALCULATOR_UI_SWEEP_STEP=1 node scripts/check-calculator-ui.mjs --phase final --output-dir artifacts/calculator-ui-runs/final --server preview
 */
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import {
  existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromiumLaunchOptions, loadPlaywright } from './playwright-runtime.mjs';

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AUDIT_ROOT = resolve(PROJECT_ROOT, 'artifacts/calculator-ui-audit-2026-10-23');
const DEFAULT_SWEEP_FROM = 320;
const DEFAULT_SWEEP_TO = 2560;
const MAX_SWEEP_SAMPLES = 12_000;
const MAX_ISSUE_GROUPS = 3_000;
const MAX_ISSUE_EXAMPLES = 24;
const MAX_PROBE_EVENTS = 2_000;
const DEFAULT_PORT = 1438;
const FIT_CONTRACT_THRESHOLD = 1140;
const FIT_SEARCH_MIN_WIDTH = 1421;
const REFERENCE_SCALE_SIZES = [[1420, 900], [1421, 900], [1920, 900], [2560, 900]];
const REFERENCE_SIZES = [
  [2560, 1440], [1920, 1080], [1600, 900], [1440, 900],
  [1421, 900], [1420, 900], [1419, 900], [1280, 900],
  [1243, 900], [1242, 900], [1241, 900], [1100, 800], [1000, 700],
  [901, 900], [900, 900], [899, 900], [800, 600],
  [761, 800], [760, 800], [759, 800], [641, 800], [640, 800], [639, 800],
  [421, 900], [420, 900], [419, 900], [341, 800], [340, 800], [339, 800],
  [600, 600], [480, 360], [390, 844], [360, 740], [320, 568],
  [844, 390], [1600, 400],
];
const STRESS_SIZES = [[2560, 1440], [1280, 900], [1100, 700], [800, 600], [480, 360], [390, 844]];
const NAMED_CONTAINER_THRESHOLDS = [560, 400, 322, 290, 220];
const CONTAINER_QUERY_THRESHOLDS = {
  'calculator-attack-inputs': [FIT_CONTRACT_THRESHOLD, 560, 250, 247],
  'calculator-results': [290, 220],
  'calculator-main-results': [322, 252],
  'calculator-shoot-attack': [400],
};
const STRUCTURAL_RESIZE_PATHS = [
  { id: 'results-stack-forward-reverse', widths: [1243, 1242, 1241, 1242, 1243, 1280] },
  { id: 'compact-shell-forward-reverse', widths: [1000, 901, 900, 899, 900, 901, 1000, 1280] },
];
const RULE_MENU_SIZES = [[2560, 1440], [1280, 900], [800, 600], [480, 360], [390, 844]];
const RULE_BUTTON_PRESENTATION_SIZES = [
  [2560, 1440], [1920, 1080], [1420, 900], [1280, 900], [800, 600],
  [480, 360], [390, 844], [320, 568], [1902, 900], [1903, 900],
];
const RULE_BUTTON_ROLE_COUNTS = {
  shoot: { shooter: 7, target: 3 },
  fight: { fighter: 14, retaliator: 14 },
};
const RULE_BUTTON_ACTION_PROBE_SIZES = [[480, 360], [390, 844], [320, 568]];
const TAB_STRESS_SIZES = [[2560, 1440], [1280, 900], [901, 500], [900, 500], [480, 360], [390, 844]];
const AUDIT_DEFECTS = [
  { id: 'F1', title: 'Compact result clipping', expectedEvidence: 'Summary borders/health icon or Fight ending-health percentage columns can extend beyond the visible results region (audit measured an 8 CSS px summary clip at 320, 390, 480, 900 and 1242px).' },
  { id: 'F2', title: 'Floating Settings/Help control obstruction', expectedEvidence: 'Fixed Settings/Help controls may cover calculator inputs at short/narrow sizes; require rendered hit-testing and scroll-reachability review.' },
  { id: 'F3', title: '320px form minima/action overflow', expectedEvidence: 'At 320px the target-reduction form minimum exceeds its available width and section actions extend 4px past their heading.' },
  { id: 'F4', title: 'Compact tab containment', expectedEvidence: 'The long tab label may escape the compact Tabs panel; intentional ellipsis is exempt, text painting outside the panel is not.' },
];

function parseArgs(argv) {
  const options = {
    phase: process.env.CALCULATOR_UI_PHASE,
    outputDir: process.env.CALCULATOR_UI_OUTPUT,
    server: process.env.CALCULATOR_UI_SERVER ?? 'dev',
    url: process.env.CALCULATOR_UI_URL,
    sweepFrom: DEFAULT_SWEEP_FROM,
    sweepTo: DEFAULT_SWEEP_TO,
    sweepStep: Number(process.env.CALCULATOR_UI_SWEEP_STEP ?? 8),
    sweepHeights: [900, 360],
    baselineIssues: (process.env.CALCULATOR_UI_BASELINE_ISSUES ?? '').split(';').filter(Boolean),
    chromePath: process.env.CHROME_PATH,
    supplemental: true,
    rulePresentations: false,
    lethalRuleProbe: false,
  };
  const values = new Map([
    ['--phase', 'phase'], ['--output-dir', 'outputDir'], ['--server', 'server'], ['--url', 'url'],
    ['--sweep-from', 'sweepFrom'], ['--sweep-to', 'sweepTo'], ['--sweep-step', 'sweepStep'],
    ['--sweep-heights', 'sweepHeights'], ['--baseline-issues', 'baselineIssues'],
    ['--playwright-module', 'playwrightModule'], ['--chrome-path', 'chromePath'],
  ]);
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') { options.help = true; continue; }
    if (arg === '--final') { options.sweepStep = 1; continue; }
    if (arg === '--skip-supplemental') { options.supplemental = false; continue; }
    if (arg === '--rule-presentations') { options.rulePresentations = true; continue; }
    if (arg === '--lethal-rule-probe') { options.lethalRuleProbe = true; continue; }
    const [name, inlineValue] = arg.split('=', 2);
    const key = values.get(name);
    if (!key) throw new Error(`Unknown option: ${arg}`);
    const value = inlineValue ?? argv[++i];
    if (!value || value.startsWith('--')) throw new Error(`Expected a value after ${name}.`);
    if (key === 'baselineIssues') options.baselineIssues.push(value);
    else options[key] = value;
  }
  for (const key of ['sweepFrom', 'sweepTo', 'sweepStep']) options[key] = Number(options[key]);
  if (typeof options.sweepHeights === 'string') options.sweepHeights = options.sweepHeights.split(',').map(Number);
  if (options.help) return options;
  if (!options.phase?.trim()) throw new Error('Set --phase (or CALCULATOR_UI_PHASE).');
  if (!options.outputDir?.trim()) throw new Error('Set --output-dir (or CALCULATOR_UI_OUTPUT) to a new, empty path that does not yet exist.');
  if (!['dev', 'preview'].includes(options.server)) throw new Error('--server must be dev or preview.');
  if (!Number.isInteger(options.sweepFrom) || !Number.isInteger(options.sweepTo) || options.sweepFrom > options.sweepTo) throw new Error('Sweep bounds must be ordered integer CSS widths.');
  if (!Number.isInteger(options.sweepStep) || options.sweepStep < 1) throw new Error('--sweep-step must be a positive integer (8 default; use 1 for final sweep).');
  if (options.sweepHeights.length < 1 || options.sweepHeights.some(height => !Number.isInteger(height) || height < 200 || height > 4000)) throw new Error('--sweep-heights must be comma-separated integer CSS heights from 200 through 4000.');
  const samples = 2 * options.sweepHeights.length * (Math.floor((options.sweepTo - options.sweepFrom) / options.sweepStep) + 1);
  if (samples > MAX_SWEEP_SAMPLES) throw new Error(`Sweep requires ${samples} samples; bounded maximum is ${MAX_SWEEP_SAMPLES}.`);
  return options;
}

function printHelp() {
  console.log(`Calculator UI headed-browser evidence harness

Required:
  --phase NAME                  Evidence phase label
  --output-dir DIR              New output directory (existing paths are never overwritten)

Options:
  --server dev|preview          Start Vite dev (default) or Vite preview; preview requires an existing dist/
  --url URL                     Use an already-running server; do not start/stop one
  --sweep-step N                Integer width interval (default 8; final: --final or CALCULATOR_UI_SWEEP_STEP=1)
  --sweep-from N --sweep-to N   CSS width range (default 320..2560)
  --sweep-heights 900,360       CSS heights (default 900,360)
  --baseline-issues FILE        Compare against an accepted issue-report.json (repeat for original + prior accepted phase)
  --skip-supplemental            Skip Settings/Help/theme/profile/menu, centered-action reachability and touch/reduced-motion captures
  --rule-presentations           Capture/assert the list/button switch plus both-mode button layouts at the reference, narrow and 1902/1903 fit-boundary sizes; verify role counts, selection/input identity and focused narrow reachability
  --lethal-rule-probe            Probe the actual Shoot/Fight Lethal threshold combobox, options, summaries, calculations and popup captures
  --playwright-module PATH      Playwright package/module path if not locally resolvable
  --chrome-path PATH            Explicit Chrome executable (default: Playwright bundled Chromium; CHROME_PATH is also supported)

No baseline means capture/report mode: issues are recorded but not gated. A later phase
fails only for new issue signatures or severity growth above the baseline tolerance.
All browser launches and execution must be run through the visible computer-use tool.`);
}

function isWithin(parent, child) {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

function safeOutputPath(value) {
  const outputDir = resolve(PROJECT_ROOT, value);
  if (outputDir === PROJECT_ROOT || isWithin(outputDir, PROJECT_ROOT) || isWithin(PROJECT_ROOT, outputDir)) {
    if (outputDir === PROJECT_ROOT || isWithin(outputDir, PROJECT_ROOT)) throw new Error('Evidence output must not be the project root or a parent of it.');
  }
  if (isWithin(AUDIT_ROOT, outputDir) || isWithin(outputDir, AUDIT_ROOT)) throw new Error('The immutable original audit directory is not an output target. Choose a new phase directory elsewhere.');
  if (existsSync(outputDir)) throw new Error(`Refusing to overwrite existing phase output: ${outputDir}`);
  return outputDir;
}

async function reservePort() {
  const server = createServer();
  await new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolvePromise);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : DEFAULT_PORT;
  await new Promise(resolvePromise => server.close(resolvePromise));
  return port;
}

function spawnVite(kind, port) {
  const viteCli = resolve(PROJECT_ROOT, 'node_modules/vite/bin/vite.js');
  if (!existsSync(viteCli)) throw new Error('Vite CLI is missing. Install project dependencies first; the harness does not install packages or build the app.');
  const args = kind === 'dev'
    ? [viteCli, '--host', '127.0.0.1', '--port', String(port), '--strictPort']
    : [viteCli, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'];
  return spawn(process.execPath, args, { cwd: PROJECT_ROOT, stdio: 'ignore', windowsHide: true });
}

async function waitForServer(url, child) {
  for (let i = 0; i < 120; i += 1) {
    if (child?.exitCode !== null && child?.exitCode !== undefined) throw new Error(`Vite ${child.killed ? 'stopped' : `exited (${child.exitCode})`} before becoming ready.`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch { /* server may still be starting */ }
    await new Promise(resolvePromise => setTimeout(resolvePromise, 100));
  }
  throw new Error(`Timed out waiting for calculator page: ${url}`);
}

function normalizeClass(element) {
  return [...element.classList].filter(name => !name.includes('--')).sort().join('.');
}

// Inspect parsed CSSOM rules, rather than source text, so Vite's/minifier's
// formatting and nesting do not affect the audit. The known 1140px fit
// contract is also included separately in the matrix as an explicit fallback.
function detectContainerQueries() {
  const found = new Map();
  const unreadableStylesheets = [];
  let scannedRules = 0;
  const maxRules = 20_000;
  const record = (name, condition, source) => {
    if (!name || !condition) return;
    const widthPattern = /\b(min|max)-width\s*:\s*(\d+(?:\.\d+)?)px\b/gi;
    for (const match of condition.matchAll(widthPattern)) {
      const direction = match[1].toLowerCase();
      const threshold = Number(match[2]);
      if (!Number.isFinite(threshold)) continue;
      const key = `${name}|${direction}|${threshold}`;
      const item = found.get(key) ?? { name, direction, threshold, sources: [] };
      if (!item.sources.includes(source) && item.sources.length < 8) item.sources.push(source);
      found.set(key, item);
    }
  };
  const visit = (rules, source) => {
    for (const rule of rules) {
      scannedRules += 1;
      if (scannedRules > maxRules) return;
      const cssText = String(rule.cssText ?? '');
      const containerRule = cssText.match(/@container\s+([\w-]+)\s*\(([^)]*)\)/i);
      const name = rule.containerName || containerRule?.[1] || '';
      const condition = `${rule.conditionText ?? ''} ${containerRule?.[2] ?? ''}`;
      if (name && condition) record(name, condition, source);
      if (rule.cssRules) {
        try { visit(rule.cssRules, source); } catch { /* opaque nested CSSOM rule */ }
      }
      if (scannedRules > maxRules) return;
    }
  };
  for (const sheet of document.styleSheets) {
    const source = sheet.href || '<inline stylesheet>';
    try { visit(sheet.cssRules, source); }
    catch (error) { unreadableStylesheets.push({ source, reason: String(error).slice(0, 180) }); }
  }
  return {
    rulesScanned: Math.min(scannedRules, maxRules), truncated: scannedRules > maxRules,
    queries: [...found.values()].sort((a, b) => a.name.localeCompare(b.name) || a.direction.localeCompare(b.direction) || a.threshold - b.threshold),
    unreadableStylesheets,
  };
}

function issueName(issue) {
  return `${issue.kind}|${issue.mode}|${issue.subject}|${issue.context ?? ''}`;
}

function boundedPush(list, item, max = MAX_PROBE_EVENTS) {
  if (list.length < max) list.push(item);
}

function addIssues(issueObservations, sample) {
  for (const issue of issueObservations) {
    const normalized = { ...issue, mode: sample.mode, sample: { label: sample.label, width: sample.width, height: sample.height } };
    const signature = issueName(normalized);
    let group = issueGroups.get(signature);
    if (!group) {
      if (issueGroups.size >= MAX_ISSUE_GROUPS) throw new Error(`Issue report exceeded bounded group limit (${MAX_ISSUE_GROUPS}).`);
      group = { signature, kind: issue.kind, mode: sample.mode, subject: issue.subject, context: issue.context ?? '', count: 0, maxSeverity: 0, samples: [] };
      issueGroups.set(signature, group);
    }
    group.count += 1;
    group.maxSeverity = Math.max(group.maxSeverity, Number(issue.severity) || 0);
    if (group.samples.length < MAX_ISSUE_EXAMPLES) group.samples.push({ ...normalized.sample, severity: issue.severity, details: issue.details });
  }
}

// The worker wrapper logs request IDs and a numerical-input identity only. It
// never records profile/workspace persistence or changes worker behavior.
function installAuditProbe() {
  const max = 2000;
  const probe = { workerRequests: [], calcStates: [], userEvents: [] };
  const controlNodeIds = new WeakMap();
  let nextControlNodeId = 1;
  const safePush = (list, value) => { if (list.length < max) list.push(value); };
  const sortKeys = value => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value;
  const inputIdentity = tab => {
    const selected = tab?.[tab?.mode];
    if (!selected) return null;
    const normalized = JSON.stringify(selected, (key, value) => key === 'weaponName' || key === 'targetName' ? undefined
      : key === 'attacks' || key === 'fights' ? value.filter(section => section.enabled).map(({ id: _id, ...section }) => section)
      : sortKeys(value));
    let hash = 2166136261;
    for (let i = 0; i < normalized.length; i += 1) { hash ^= normalized.charCodeAt(i); hash = Math.imul(hash, 16777619); }
    return `${tab.mode}:${(hash >>> 0).toString(16)}:${normalized.length}`;
  };
  const visibleText = element => (element?.getAttribute('aria-label') || element?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 160);
  probe.snapshot = () => {
    const selectedTabs = [...document.querySelectorAll('[role="tab"][aria-selected="true"]')].map(visibleText);
    const controls = [...document.querySelectorAll('.calculator-workspace input, .calculator-workspace select, .calculator-workspace textarea')].map(element => {
      if (!controlNodeIds.has(element)) controlNodeIds.set(element, nextControlNodeId++);
      return {
      nodeId: controlNodeIds.get(element), tag: element.tagName.toLowerCase(), id: element.id, label: visibleText(element), type: element.type ?? '',
      value: element.value ?? '', checked: Boolean(element.checked), disabled: Boolean(element.disabled),
      expanded: element.getAttribute('aria-expanded'), selected: element.getAttribute('aria-selected'),
    }; });
    const sectionStates = [...document.querySelectorAll('.calculator-sequence-section')].map(section => ({
      enabled: !section.classList.contains('calculator-card--disabled'),
      useCount: section.querySelector('input[aria-label*="use"]')?.value ?? null,
      heading: visibleText(section.querySelector('.calculator-card-title')),
    }));
    const signatureText = JSON.stringify({ selectedTabs, controls, sectionStates });
    let stateHash = 2166136261;
    for (let i = 0; i < signatureText.length; i += 1) { stateHash ^= signatureText.charCodeAt(i); stateHash = Math.imul(stateHash, 16777619); }
    const inputValuesText = JSON.stringify({ selectedTabs, controls: controls.map(({ nodeId: _nodeId, ...control }) => control), sectionStates });
    let inputValuesHash = 2166136261;
    for (let i = 0; i < inputValuesText.length; i += 1) { inputValuesHash ^= inputValuesText.charCodeAt(i); inputValuesHash = Math.imul(inputValuesHash, 16777619); }
    // List only mounts its Lethal editor while the menu is open. Compare all
    // other inputs across presentation switches; Lethal is checked explicitly
    // while its List menu is open in verifyPreferenceRetention below.
    const stableText = JSON.stringify({ selectedTabs, controls: controls.filter(control => !control.id.endsWith('-lethal-threshold')).map(({ nodeId: _nodeId, ...control }) => control), sectionStates });
    let stableHash = 2166136261;
    for (let i = 0; i < stableText.length; i += 1) { stableHash ^= stableText.charCodeAt(i); stableHash = Math.imul(stableHash, 16777619); }
    return {
      requestCount: probe.workerRequests.length, latestRequest: probe.workerRequests.at(-1) ?? null,
      selectedTabs, controlCount: controls.length, sectionCount: sectionStates.length,
      stateIdentity: (stateHash >>> 0).toString(16), inputValuesIdentity: (inputValuesHash >>> 0).toString(16), presentationStableValuesIdentity: (stableHash >>> 0).toString(16),
      calcState: document.querySelector('[data-calculation-state]')?.getAttribute('data-calculation-state') ?? 'missing',
      viewport: { width: innerWidth, height: innerHeight },
    };
  };
  Object.defineProperty(window, '__calculatorUiAudit', { value: probe, configurable: false, writable: false });
  if (window.Worker?.prototype) {
    const nativePostMessage = window.Worker.prototype.postMessage;
    window.Worker.prototype.postMessage = function (message, transfer) {
      if (message && typeof message === 'object' && message.tab && typeof message.requestId === 'string') {
        safePush(probe.workerRequests, {
          requestId: message.requestId,
          mode: message.tab.mode,
          inputIdentity: inputIdentity(message.tab),
          sectionCount: (message.tab[message.tab.mode]?.attacks ?? message.tab[message.tab.mode]?.fights ?? []).filter(section => section.enabled).length,
          at: Math.round(performance.now()),
        });
      }
      return transfer === undefined ? nativePostMessage.call(this, message) : nativePostMessage.call(this, message, transfer);
    };
  }
  const observeState = () => {
    const state = document.querySelector('[data-calculation-state]')?.getAttribute('data-calculation-state');
    if (state) safePush(probe.calcStates, { state, at: Math.round(performance.now()) });
  };
  new MutationObserver(records => {
    if (records.some(record => record.attributeName === 'data-calculation-state')) observeState();
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-calculation-state'] });
  document.addEventListener('input', event => safePush(probe.userEvents, { type: 'input', target: event.target?.getAttribute?.('aria-label') ?? event.target?.id ?? '', at: Math.round(performance.now()) }), true);
  document.addEventListener('change', event => safePush(probe.userEvents, { type: 'change', target: event.target?.getAttribute?.('aria-label') ?? event.target?.id ?? '', at: Math.round(performance.now()) }), true);
}

function readProbe() {
  const snapshot = window.__calculatorUiAudit?.snapshot;
  if (typeof snapshot === 'function') return snapshot();
  return { requestCount: 0, latestRequest: null, selectedTabs: [], controlCount: 0, sectionCount: 0, stateIdentity: 'unavailable', inputValuesIdentity: 'unavailable', calcState: 'missing', viewport: { width: innerWidth, height: innerHeight } };
}

async function measurePage({ mode, label }) {
  const round = value => Math.round(value * 100) / 100;
  const normalize = element => [...element.classList].filter(name => !name.includes('--')).sort().join('.');
  const rect = element => { const box = element.getBoundingClientRect(); return { left: round(box.left), top: round(box.top), right: round(box.right), bottom: round(box.bottom), width: round(box.width), height: round(box.height) }; };
  const hasRenderedLayoutBox = element => {
    const box = element.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return false;
    for (let node = element; node && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.display === 'contents' && node === element || style.visibility === 'hidden' || style.visibility === 'collapse' || Number(style.opacity) === 0 || style.contentVisibility === 'hidden') return false;
    }
    return true;
  };
  const visible = element => {
    const style = getComputedStyle(element), box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && style.display !== 'none' && style.display !== 'contents' && style.visibility !== 'hidden' && Number(style.opacity) !== 0;
  };
  const visibleRect = element => {
    const box = element.getBoundingClientRect();
    const bounds = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    for (let ancestor = element.parentElement; ancestor && ancestor !== document.documentElement; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      if (style.display === 'contents') continue;
      const clipX = ['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowX);
      const clipY = ['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowY);
      if (!clipX && !clipY) continue;
      const a = ancestor.getBoundingClientRect();
      if (a.width <= 0 || a.height <= 0) continue;
      const left = a.left + ancestor.clientLeft, top = a.top + ancestor.clientTop;
      if (clipX) { bounds.left = Math.max(bounds.left, left); bounds.right = Math.min(bounds.right, left + ancestor.clientWidth); }
      if (clipY) { bounds.top = Math.max(bounds.top, top); bounds.bottom = Math.min(bounds.bottom, top + ancestor.clientHeight); }
    }
    return {
      left: Math.max(box.left, bounds.left), top: Math.max(box.top, bounds.top),
      right: Math.min(box.right, bounds.right), bottom: Math.min(box.bottom, bounds.bottom),
    };
  };
  const scrollOwner = (element, stopAt = null) => {
    for (let ancestor = element.parentElement; ancestor && ancestor !== stopAt; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      if (style.display === 'contents' || !['auto', 'scroll'].includes(style.overflowY)) continue;
      if (ancestor.scrollHeight > ancestor.clientHeight + 1) return ancestor;
    }
    return null;
  };
  const isAtScrollEnd = element => element.scrollTop + element.clientHeight >= element.scrollHeight - 2;
  const issues = [];
  const issue = (kind, subject, context, severity, details) => issues.push({ kind, subject, context, severity: round(severity), details });
  const selectors = [
    '.calculator-workspace', '.calculator-layout', '.calculator-tabs', '.calculator-tab-list', '.calculator-main',
    '.calculator-attacks-zone', '.calculator-form-stack', '.calculator-results-zone', '.calculator-results',
    '.calculator-result-summary', '.calculator-health-columns', '.calculator-distribution-table',
    '.calculator-shooter-primary-row', '.calculator-fight-primary-row', '.calculator-target-defense-row',
    '.calculator-target-options-row', '.calculator-damage-control', '.calculator-profile-columns',
    '.calculator-card-heading', '.calculator-section-actions', '.calculator-compact-toolbar', '.calculator-dice-host',
    '.calculator-shoot-attack-breakdown',
  ];
  const geometry = {};
  const criticalAttackContainer = document.querySelector('.calculator-attacks-zone');
  if (!criticalAttackContainer) throw new Error('Could not find the critical .calculator-attacks-zone container for the 1140px fit measurement.');
  const criticalAttackStyle = getComputedStyle(criticalAttackContainer);
  if (criticalAttackStyle.containerName !== 'calculator-attack-inputs' || criticalAttackStyle.containerType === 'normal') {
    throw new Error(`Expected .calculator-attacks-zone to be the named calculator-attack-inputs query container; found name="${criticalAttackStyle.containerName}" type="${criticalAttackStyle.containerType}".`);
  }
  let containerResizeObserver;
  let containerResizeTimeoutId;
  const observedAttackContentWidth = await new Promise((resolve, reject) => {
    if (typeof ResizeObserver !== 'function') {
      reject(new Error('ResizeObserver is unavailable; the critical calculator-attack-inputs content width cannot be measured accurately.'));
      return;
    }
    containerResizeTimeoutId = window.setTimeout(() => {
      reject(new Error('Timed out waiting for ResizeObserver content-box width for the critical .calculator-attacks-zone (calculator-attack-inputs) container.'));
    }, 2000);
    containerResizeObserver = new ResizeObserver(entries => {
      const entry = entries.find(candidate => candidate.target === criticalAttackContainer);
      if (!entry) return;
      const contentBox = entry.contentBoxSize;
      const firstContentBox = Array.isArray(contentBox) ? contentBox[0] : contentBox;
      const width = Number.isFinite(firstContentBox?.inlineSize) ? firstContentBox.inlineSize : entry.contentRect.width;
      if (!Number.isFinite(width) || width < 0) {
        reject(new Error(`ResizeObserver returned an invalid content-box width for critical calculator-attack-inputs: ${width}.`));
        return;
      }
      // A zero content width is valid. Only the critical attack container is
      // awaited; hidden/nested unrelated named containers are estimated below.
      resolve(width);
    });
    try {
      containerResizeObserver.observe(criticalAttackContainer);
    } catch (error) {
      reject(error);
    }
  }).finally(() => {
    window.clearTimeout(containerResizeTimeoutId);
    // This is a one-shot snapshot; disconnect before the next viewport sample.
    containerResizeObserver?.disconnect();
  });
  const measureContainerContentWidth = (element, style, box) => {
    if (element === criticalAttackContainer) {
      if (!Number.isFinite(observedAttackContentWidth)) {
        throw new Error('Could not resolve the critical calculator-attack-inputs content width from ResizeObserver.');
      }
      return { width: observedAttackContentWidth, method: 'resize-observer-content-box' };
    }

    const paddingWidth = parseFloat(style.paddingLeft || '0') + parseFloat(style.paddingRight || '0');
    if (!hasRenderedLayoutBox(element)) {
      return { width: 0, method: style.containerType !== 'normal' ? 'estimated-no-layout-box' : 'no-layout-box' };
    }

    // Retain the existing fractional client/rect geometry helper for unrelated
    // named containers. It is explicitly estimated because only the critical
    // attack-input container is observed for an exact CSS query width.
    const fallbackWidth = Math.max(0, element.clientWidth - paddingWidth + box.width - element.offsetWidth);
    const method = style.containerType !== 'normal'
      ? 'estimated-fractional-border-box-minus-client-gutter'
      : 'fractional-border-box-minus-client-gutter';
    return { width: fallbackWidth, method };
  };
  for (const selector of selectors) {
    const element = document.querySelector(selector);
    if (!element) { geometry[selector] = null; continue; }
    const box = rect(element), style = getComputedStyle(element);
    const containerContent = measureContainerContentWidth(element, style, box);
    geometry[selector] = {
      ...box, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
      scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
      display: style.display, overflowX: style.overflowX, overflowY: style.overflowY,
      columns: style.gridTemplateColumns, container: style.containerName,
      containerContentWidth: round(containerContent.width), containerContentWidthMethod: containerContent.method,
    };
  }
  const styleSnapshot = (selector) => {
    const element = document.querySelector(selector);
    if (!element) return null;
    const style = getComputedStyle(element);
    return {
      fontSize: style.fontSize, lineHeight: style.lineHeight,
      gap: style.gap, rowGap: style.rowGap, columnGap: style.columnGap,
      paddingInline: `${style.paddingLeft} ${style.paddingRight}`,
      columns: style.gridTemplateColumns, display: style.display,
    };
  };
  const scaleMetrics = {
    heights: Object.fromEntries(['.calculator-workspace', '.calculator-layout', '.calculator-main', '.calculator-tabs', '.calculator-tab-list', '.calculator-attacks-zone', '.calculator-results-zone', '.calculator-results']
      .map(selector => [selector, geometry[selector] ? { height: geometry[selector].height, scrollHeight: geometry[selector].scrollHeight, clientHeight: geometry[selector].clientHeight } : null])),
    fonts: Object.fromEntries(['.calculator-workspace', '.calculator-card-heading h3', '.calculator-profile-title h4', '.calculator-profile-combobox > input', '.calculator-result-bar-label', '.calculator-result-number']
      .map(selector => [selector, styleSnapshot(selector)])),
    gaps: Object.fromEntries(['.calculator-workspace', '.calculator-layout', '.calculator-main', '.calculator-tabs', '.calculator-results']
      .map(selector => [selector, styleSnapshot(selector)])),
    tokens: {
      workspace: Object.fromEntries(['--ui-font-control', '--ui-font-value', '--ui-font-secondary', '--ui-font-label', '--ui-gap', '--ui-control-padding']
        .map(token => [token, getComputedStyle(document.querySelector('.calculator-workspace') ?? document.documentElement).getPropertyValue(token).trim()])),
      formStack: Object.fromEntries(['--calculator-control-height', '--calculator-stat-cell-width', '--calculator-damage-group-width', '--calculator-profile-row-gap']
        .map(token => [token, getComputedStyle(document.querySelector('.calculator-form-stack') ?? document.documentElement).getPropertyValue(token).trim()])),
    },
    rails: {
      layoutColumns: geometry['.calculator-layout']?.columns ?? null,
      tabs: geometry['.calculator-tabs'] ? { left: geometry['.calculator-tabs'].left, width: geometry['.calculator-tabs'].width } : null,
      tabList: geometry['.calculator-tab-list'] ? { left: geometry['.calculator-tab-list'].left, width: geometry['.calculator-tab-list'].width } : null,
    },
    resultTrack: {
      mainColumns: geometry['.calculator-main']?.columns ?? null,
      zone: geometry['.calculator-results-zone'] ? { left: geometry['.calculator-results-zone'].left, width: geometry['.calculator-results-zone'].width } : null,
    },
  };
  const primaryRows = [];
  const makeRowMeasurement = (section, sectionIndex, role, rowElements, panel, extraControls = []) => {
    const controls = [
      ...rowElements.flatMap(row => [...row.children].map(element => ({ element, rowDisplay: getComputedStyle(row).display }))),
      ...extraControls.map(element => ({ element, rowDisplay: null })),
    ].filter(({ element }) => visible(element));
    const boxes = controls.map(({ element, rowDisplay }) => ({
      label: element.getAttribute('aria-label') || element.getAttribute('title') || element.innerText?.replace(/\s+/g, ' ').trim().slice(0, 80) || normalize(element),
      selector: normalize(element) || element.tagName.toLowerCase(), rowDisplay, rect: rect(element),
    }));
    const panelBox = rect(panel);
    const bottoms = boxes.map(item => item.rect.bottom);
    const bottomSpread = boxes.length > 0 ? Math.max(...bottoms) - Math.min(...bottoms) : null;
    let overlapCount = 0;
    for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i].rect, b = boxes[j].rect;
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) overlapCount += 1;
    }
    return {
      sectionIndex, enabled: !section.classList.contains('calculator-card--disabled'), role,
      panel: panelBox, rowDisplays: rowElements.map(row => getComputedStyle(row).display), controlCount: boxes.length,
      alignmentMethod: 'bottom', bottomSpread: bottomSpread === null ? null : round(bottomSpread),
      oneLine: bottomSpread !== null && bottomSpread <= 1.5,
      withinPanel: boxes.length > 0 && boxes.every(item => item.rect.left >= panelBox.left - 1 && item.rect.right <= panelBox.right + 1),
      overlapCount, controls: boxes,
    };
  };
  const sections = [...document.querySelectorAll('.calculator-sequence-section')];
  sections.forEach((section, sectionIndex) => {
    if (mode === 'shoot') {
      const shooter = section.querySelector('.calculator-shooter-primary-row');
      const shooterMode = section.querySelector('.calculator-shooter-mode-row');
      const targetRows = [...section.querySelectorAll('.calculator-target-defense-row, .calculator-target-options-row')];
      const shooterPanel = section.querySelector('.calculator-shooter-profile-panel');
      const targetPanel = section.querySelector('.calculator-target-profile-panel');
      if (shooter && shooterMode && shooterPanel) primaryRows.push(makeRowMeasurement(section, sectionIndex, 'shooter', [shooter, shooterMode], shooterPanel));
      if (targetRows.length && targetPanel) primaryRows.push(makeRowMeasurement(section, sectionIndex, 'target', targetRows, targetPanel));
    } else {
      for (const panel of section.querySelectorAll('.calculator-fight-profile-panel')) {
        const row = panel.querySelector('.calculator-fight-primary-row');
        if (row) {
          const extraControls = [
            panel.querySelector('.calculator-fight-settings-reduction > .calculator-rule-mode-stat'),
            panel.querySelector('.calculator-fight-strategy-row .calculator-fight-strategy-field select'),
          ].filter(Boolean);
          primaryRows.push(makeRowMeasurement(section, sectionIndex, panel.classList.contains('calculator-fight-profile-panel--fighter') ? 'fighter' : 'retaliator', [row], panel, extraControls));
        }
      }
    }
  });
  const toggle = document.querySelector('.calculator-mode-toggle .calculator-pill-toggle');
  const modeLabels = {
    current: toggle?.getAttribute('aria-label') ?? null,
    visible: [...document.querySelectorAll('.calculator-mode-toggle .calculator-pill-toggle-label')]
      .map(element => element.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean),
  };

  const internalOverflowSelector = [
    '.calculator-card-heading', '.calculator-form-stack', '.calculator-profile-columns',
    '.calculator-primary-stat-row', '.calculator-target-options-row', '.calculator-damage-control',
    '.calculator-section-actions', '.calculator-result-summary', '.calculator-health-columns',
    '.calculator-distribution-table', '.calculator-tab-wrapper',
  ].join(',');
  for (const element of document.querySelectorAll(internalOverflowSelector)) {
    if (!visible(element) || element.scrollWidth <= element.clientWidth + 1) continue;
    const extra = element.scrollWidth - element.clientWidth;
    issue('internal-horizontal-overflow', normalize(element) || element.tagName.toLowerCase(), '', extra, { extra: round(extra), rect: rect(element), scrollWidth: element.scrollWidth, clientWidth: element.clientWidth });
  }

  // Check measured boxes against real clipping ancestors. display:contents
  // contributes no clip box; ordinary content may be scrolled vertically, so
  // vertical clipping is retained for popups while horizontal clipping stays
  // visible for every target. Ellipsis-only text selectors are omitted.
  const clippingTargets = [
    '.calculator-result-summary', '.calculator-health-columns', '.calculator-distribution-table',
    '.calculator-result-bar-copy', '.calculator-card-heading', '.calculator-section-actions',
    '.calculator-form-stack', '.calculator-profile-columns', '.calculator-primary-stat-row',
    '.calculator-shooter-primary-row', '.calculator-fight-primary-row', '.calculator-target-defense-row',
    '.calculator-target-options-row', '.calculator-damage-control', '.calculator-tab-wrapper',
    '.calculator-profile-menu', '.calculator-value-menu', '.calculator-reroll-menu', '.calculator-rule-menu',
  ].join(',');
  for (const element of document.querySelectorAll(clippingTargets)) {
    if (!visible(element)) continue;
    const target = rect(element);
    for (let ancestor = element.parentElement; ancestor && ancestor !== document.documentElement; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      if (style.display === 'contents') continue;
      const popup = element.matches('.calculator-profile-menu, .calculator-value-menu, .calculator-reroll-menu, .calculator-rule-menu');
      const clipX = ['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowX);
      // Scrolled-off ordinary content is not a vertical clipping defect. Keep
      // horizontal clipping for all targets and vertical clipping for popups.
      const clipY = popup && ['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowY);
      if (!clipX && !clipY) continue;
      const a = ancestor.getBoundingClientRect();
      if (a.width <= 0 || a.height <= 0) continue;
      const left = a.left + ancestor.clientLeft, top = a.top + ancestor.clientTop;
      const right = left + ancestor.clientWidth, bottom = top + ancestor.clientHeight;
      const clippedLeft = clipX ? Math.max(0, left - target.left) : 0;
      const clippedRight = clipX ? Math.max(0, target.right - right) : 0;
      const clippedTop = clipY ? Math.max(0, top - target.top) : 0;
      const clippedBottom = clipY ? Math.max(0, target.bottom - bottom) : 0;
      const amount = Math.max(clippedLeft, clippedRight, clippedTop, clippedBottom);
      if (amount > 1) {
        issue('ancestor-clipping', normalize(element) || element.tagName.toLowerCase(), normalize(ancestor) || ancestor.tagName.toLowerCase(), amount, {
          clippedLeft: round(clippedLeft), clippedRight: round(clippedRight), clippedTop: round(clippedTop), clippedBottom: round(clippedBottom),
          target: { left: target.left, top: target.top, right: target.right, bottom: target.bottom },
          clip: { left: round(left), top: round(top), right: round(right), bottom: round(bottom) },
        });
      }
      // The closest clipping ancestor is the relevant ownership boundary.
      if (amount > 1) break;
    }
  }

  const overlapParents = [
    '.calculator-card-heading', '.calculator-section-actions', '.calculator-profile-search-row',
    '.calculator-form-columns', '.calculator-profile-columns', '.calculator-primary-stat-row',
    '.calculator-target-options-row', '.calculator-result-summary', '.calculator-health-columns',
    '.calculator-compact-toolbar', '.calculator-tab-wrapper',
  ].join(',');
  for (const parent of document.querySelectorAll(overlapParents)) {
    if (!visible(parent)) continue;
    const children = [...parent.children].filter(child => {
      const style = getComputedStyle(child);
      return visible(child) && !['absolute', 'fixed'].includes(style.position) && !child.closest('.calculator-dropdown--top, .calculator-dropdown--bottom');
    });
    for (let i = 0; i < children.length; i += 1) for (let j = i + 1; j < children.length; j += 1) {
      const a = rect(children[i]), b = rect(children[j]);
      const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (width > 2 && height > 2) {
        issue('sibling-overlap', normalize(children[i]) || children[i].tagName.toLowerCase(), normalize(parent) || parent.tagName.toLowerCase(), Math.min(width, height), {
          other: normalize(children[j]) || children[j].tagName.toLowerCase(), overlapWidth: round(width), overlapHeight: round(height),
        });
      }
    }
  }

  // Actual hit-testing distinguishes a fixed button that visually overlaps an
  // actionable calculator control from harmless bounding-box intersection.
  const floats = [...document.querySelectorAll('.app-settings-button, .guided-help-toggle:not(.guided-help-toggle--covered), .settings-load-status, .settings-load-error')].filter(visible);
  const actions = [...document.querySelectorAll('.calculator-workspace button, .calculator-workspace input, .calculator-workspace select, .calculator-workspace textarea, .calculator-workspace [role="tab"], .calculator-workspace [role="option"], .calculator-workspace [tabindex="0"]')].filter(visible);
  for (const floating of floats) {
    const f = rect(floating), floatingName = floating.getAttribute('aria-label') || normalize(floating) || 'fixed-control';
    for (const targetElement of actions) {
      if (floating.contains(targetElement) || targetElement.contains(floating)) continue;
      const t = visibleRect(targetElement), left = Math.max(f.left, t.left), right = Math.min(f.right, t.right), top = Math.max(f.top, t.top), bottom = Math.min(f.bottom, t.bottom);
      if (right - left <= 2 || bottom - top <= 2) continue;
      const points = [[.5, .5], [.25, .25], [.75, .25], [.25, .75], [.75, .75]];
      let blocked = 0;
      for (const [x, y] of points) {
        const hit = document.elementFromPoint(left + (right - left) * x, top + (bottom - top) * y);
        if (hit && (hit === floating || floating.contains(hit))) blocked += 1;
      }
      if (blocked > 0) {
        const owner = scrollOwner(targetElement);
        const ownerAtEnd = owner ? isAtScrollEnd(owner) : null;
        const obstructionPosition = owner ? (ownerAtEnd ? 'scroller-end' : 'scroll-position') : 'viewport-position';
        const classification = owner ? (ownerAtEnd ? 'obstructed-at-scroller-end' : 'obstructed-before-scroller-end') : 'viewport-position-obstruction';
        issue('fixed-control-obstruction', normalize(targetElement) || targetElement.tagName.toLowerCase(), floatingName, Math.min(right - left, bottom - top), {
          targetLabel: targetElement.getAttribute('aria-label') || targetElement.id || '', blockedHitPoints: blocked,
          obstructionPosition, classification, scrollPotential: owner ? 'scrollable-owner' : 'no-scroll-owner',
          scrollOwner: owner ? normalize(owner) || owner.tagName.toLowerCase() : null,
          scrollOwnerAtEnd: ownerAtEnd,
          overlap: { left: round(left), top: round(top), right: round(right), bottom: round(bottom) },
        });
      }
    }
  }

  const scrollReachability = [];
  for (const selector of ['.calculator-main', '.calculator-attacks-zone', '.calculator-results-zone', '.calculator-tab-list']) {
    for (const scroller of document.querySelectorAll(selector)) {
      const style = getComputedStyle(scroller);
      if (!visible(scroller) || !['auto', 'scroll'].includes(style.overflowY) || scroller.scrollHeight <= scroller.clientHeight + 1) continue;
      const atBottom = isAtScrollEnd(scroller);
      if (!atBottom) continue;
      const candidates = [...scroller.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [role="tab"], [role="option"], tr[tabindex="0"]')]
        .filter(action => visible(action) && !scrollOwner(action, scroller));
      const lastActionable = candidates.at(-1);
      const clip = scroller.getBoundingClientRect(), clipTop = clip.top + scroller.clientTop, clipBottom = clipTop + scroller.clientHeight;
      const last = lastActionable ? rect(lastActionable) : null;
      const geometryReachable = !last || (last.top >= clipTop - 1 && last.bottom <= clipBottom + 1);
      let hitTestClear = true, hitTarget = null;
      if (lastActionable && geometryReachable) {
        const visible = visibleRect(lastActionable);
        const x = Math.max(visible.left, Math.min(visible.right, lastActionable.getBoundingClientRect().left + lastActionable.getBoundingClientRect().width / 2));
        const y = Math.max(visible.top, Math.min(visible.bottom, lastActionable.getBoundingClientRect().top + lastActionable.getBoundingClientRect().height / 2));
        const hit = visible.right > visible.left && visible.bottom > visible.top ? document.elementFromPoint(x, y) : null;
        hitTestClear = Boolean(hit && (hit === lastActionable || lastActionable.contains(hit)));
        hitTarget = hit ? (normalize(hit) || hit.tagName.toLowerCase()) : null;
      } else if (lastActionable) hitTestClear = false;
      const reachable = geometryReachable && hitTestClear;
      const lastLabel = lastActionable ? (lastActionable.getAttribute('aria-label') || lastActionable.id || normalize(lastActionable)) : null;
      scrollReachability.push({ selector, scrollTop: round(scroller.scrollTop), clientHeight: scroller.clientHeight, scrollHeight: scroller.scrollHeight, atBottom, lastActionable: lastLabel, lastRect: last, geometryReachable, lastActionableHitTestClear: hitTestClear, hitTarget, reachable });
      if (!geometryReachable && lastActionable) {
        issue('last-item-not-reachable', normalize(lastActionable) || lastActionable.tagName.toLowerCase(), normalize(scroller) || selector, Math.max(clipTop - (last?.top ?? clipTop), (last?.bottom ?? clipBottom) - clipBottom), { lastActionable: lastLabel, lastRect: last, clipTop: round(clipTop), clipBottom: round(clipBottom), position: 'scroller-end' });
      } else if (lastActionable && !hitTestClear) {
        issue('last-item-obstructed', normalize(lastActionable) || lastActionable.tagName.toLowerCase(), normalize(scroller) || selector, 1, { lastActionable: lastLabel, hitTarget, lastRect: last, position: 'scroller-end' });
      }
    }
  }
  const pageOverflowX = Math.max(0, document.documentElement.scrollWidth - innerWidth);
  const pageOverflowY = Math.max(0, document.documentElement.scrollHeight - innerHeight);
  if (pageOverflowX > 1) issue('document-overflow-x', 'document', '', pageOverflowX, { excess: pageOverflowX });
  if (pageOverflowY > 1) issue('document-overflow-y', 'document', '', pageOverflowY, { excess: pageOverflowY });
  const probe = window.__calculatorUiAudit?.snapshot?.() ?? { requestCount: 0, latestRequest: null, stateIdentity: 'unavailable', inputValuesIdentity: 'unavailable', controlCount: 0, selectedTabs: [], sectionCount: 0, calcState: 'missing' };
  return {
    label, mode, modeLabels, width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
    pageOverflowX, pageOverflowY, geometry, scaleMetrics, primaryRows, scrollReachability, issues, probe,
  };
}

async function waitPaint(page) {
  await page.evaluate(() => new Promise(resolvePromise => requestAnimationFrame(() => requestAnimationFrame(resolvePromise))));
}

async function waitReady(page, timeout = 120_000) {
  await page.locator('[data-calculation-state="complete"]').waitFor({ state: 'attached', timeout });
  await page.waitForFunction(() => document.querySelector('[data-calculation-state]')?.getAttribute('data-calculation-state') === 'complete', null, { timeout });
  await waitPaint(page);
}

function sourceFingerprint() {
  const include = new Set(['index.html', 'calculator.html', 'vite.config.ts', 'package.json', 'package-lock.json', 'tsconfig.json', 'scripts/check-calculator-ui.mjs']);
  const allowedExtensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.css', '.html', '.json', '.rs', '.sql', '.toml', '.md', '.svg']);
  const paths = [];
  const walk = directory => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (['node_modules', 'target', 'dist', 'artifacts', 'gen', 'coverage'].includes(entry.name)) continue;
        walk(path);
      } else if (allowedExtensions.has(extname(entry.name).toLowerCase()) && !path.endsWith('src/generated/calculator-engine.wasm')) paths.push(path);
    }
  };
  walk(join(PROJECT_ROOT, 'src'));
  for (const file of include) if (existsSync(join(PROJECT_ROOT, file))) paths.push(join(PROJECT_ROOT, file));
  return paths.sort().map(path => ({ path: relative(PROJECT_ROOT, path).replaceAll('\\', '/'), sha256: createHash('sha256').update(readFileSync(path)).digest('hex'), bytes: statSync(path).size }));
}

function productionFingerprint() {
  const distDir = join(PROJECT_ROOT, 'dist');
  if (!existsSync(distDir)) return { available: false, reason: 'dist/ is absent; preview expects an existing production build.' };
  const extensions = new Set(['.html', '.js', '.css', '.wasm', '.json', '.svg', '.woff', '.woff2']);
  const files = [];
  const walk = directory => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && extensions.has(extname(entry.name).toLowerCase())) {
        if (files.length >= 2_000) throw new Error('Production fingerprint exceeded its 2,000-file bound.');
        files.push({ path: relative(distDir, path).replaceAll('\\', '/'), bytes: statSync(path).size, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') });
      }
    }
  };
  walk(distDir);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { available: true, identity: createHash('sha256').update(JSON.stringify(files)).digest('hex'), bundleReport: files.find(file => file.path === 'bundle-report.json')?.sha256 ?? null, files };
}

function metricLeaves(value, prefix = '', output = {}) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) metricLeaves(child, prefix ? `${prefix}.${key}` : key, output);
  } else output[prefix] = value;
  return output;
}

function compareReferenceScaleMetrics(measurements) {
  const modes = ['shoot', 'fight'];
  const comparisons = [];
  for (const mode of modes) {
    const byWidth = new Map(measurements.filter(item => item.label === `reference-scale-${mode}` && item.height === 900).map(item => [item.width, item]));
    const baseline = byWidth.get(1420);
    if (!baseline) continue;
    const baselineLeaves = metricLeaves(baseline.scaleMetrics ?? {});
    const references = [];
    for (const width of [1421, 1920, 2560]) {
      const sample = byWidth.get(width);
      if (!sample) continue;
      const leaves = metricLeaves(sample.scaleMetrics ?? {});
      const deltaFrom1420 = {};
      for (const [key, value] of Object.entries(leaves)) {
        const base = baselineLeaves[key];
        const numericValue = typeof value === 'number' ? value : typeof value === 'string' && /^-?\d+(?:\.\d+)?px$/.test(value) ? Number.parseFloat(value) : null;
        const numericBase = typeof base === 'number' ? base : typeof base === 'string' && /^-?\d+(?:\.\d+)?px$/.test(base) ? Number.parseFloat(base) : null;
        deltaFrom1420[key] = numericValue !== null && numericBase !== null
          ? { reference: base, current: value, delta: Math.round((numericValue - numericBase) * 100) / 100, unit: typeof value === 'string' ? 'px' : 'number' }
          : { reference: base ?? null, current: value, unchanged: base === value };
      }
      references.push({ width, height: sample.height, metrics: sample.scaleMetrics, deltaFrom1420 });
    }
    comparisons.push({ mode, baseline: { width: 1420, height: baseline.height, metrics: baseline.scaleMetrics }, references });
  }
  return comparisons;
}

function buildComparison(currentIssues, baselinePaths) {
  if (!baselinePaths?.length) return { status: 'baseline-capture', baselines: [], known: [], resolved: [], unexpected: [], severityRegressions: [], tolerancePx: 1 };
  const after = new Map(currentIssues.map(item => [item.signature, item]));
  const comparisons = [];
  for (const baselinePath of baselinePaths) {
    const fullPath = resolve(PROJECT_ROOT, baselinePath);
    const baseline = JSON.parse(readFileSync(fullPath, 'utf8'));
    if (baseline.version !== 1 || !Array.isArray(baseline.issues)) throw new Error(`Unsupported issue baseline format: ${fullPath}`);
    const before = new Map(baseline.issues.map(item => [item.signature, item]));
    const known = [], resolved = [], unexpected = [], severityRegressions = [];
    for (const item of currentIssues) {
      const previous = before.get(item.signature);
      if (!previous) unexpected.push(item);
      else {
        const delta = item.maxSeverity - previous.maxSeverity;
        const record = { signature: item.signature, kind: item.kind, mode: item.mode, subject: item.subject, context: item.context, baselineCount: previous.count, currentCount: item.count, baselineMaxSeverity: previous.maxSeverity, currentMaxSeverity: item.maxSeverity, delta: Math.round(delta * 100) / 100 };
        known.push(record);
        if (delta > 1) severityRegressions.push({ ...record, allowedGrowth: 1 });
      }
    }
    for (const item of baseline.issues) if (!after.has(item.signature)) resolved.push({ signature: item.signature, kind: item.kind, mode: item.mode, subject: item.subject, context: item.context, baselineCount: item.count, baselineMaxSeverity: item.maxSeverity });
    comparisons.push({ baseline: relative(PROJECT_ROOT, fullPath).replaceAll('\\', '/'), status: unexpected.length || severityRegressions.length ? 'regression' : 'matched', known, resolved, unexpected, severityRegressions });
  }
  const unexpected = comparisons.flatMap(item => item.unexpected.map(issue => ({ ...issue, baseline: item.baseline })));
  const severityRegressions = comparisons.flatMap(item => item.severityRegressions.map(issue => ({ ...issue, baseline: item.baseline })));
  return { status: unexpected.length || severityRegressions.length ? 'regression' : 'matched', baselines: comparisons, known: comparisons.flatMap(item => item.known), resolved: comparisons.flatMap(item => item.resolved), unexpected, severityRegressions, tolerancePx: 1 };
}

async function terminateOwnedServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
  await Promise.race([new Promise(resolvePromise => child.once('exit', resolvePromise)), new Promise(resolvePromise => setTimeout(resolvePromise, 5_000))]);
  if (child.exitCode === null && process.platform === 'win32') {
    // Vite is the directly spawned Node process; this is limited to that owned PID.
    try { process.kill(child.pid, 'SIGTERM'); } catch { /* it exited between checks */ }
  }
}

let options;
try { options = parseArgs(process.argv.slice(2)); } catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 2; }
if (options?.help) { printHelp(); process.exit(0); }
if (process.exitCode) process.exit(process.exitCode);

const outputDir = safeOutputPath(options.outputDir);
const screenshotDir = join(outputDir, 'screenshots');
const issueGroups = new Map();
const report = {
  version: 1,
  phase: options.phase,
  startedAt: new Date().toISOString(),
  source: options.server === 'preview' ? 'Vite preview of existing production dist; this script did not build.' : 'Vite dev server current source; this script did not build.',
  config: { server: options.server, sweepFrom: options.sweepFrom, sweepTo: options.sweepTo, sweepStep: options.sweepStep, sweepHeights: options.sweepHeights, baselineIssues: options.baselineIssues, supplemental: options.supplemental, rulePresentationCapture: options.supplemental || options.rulePresentations, rulePresentations: options.rulePresentations, lethalRuleProbe: options.lethalRuleProbe },
  matrix: { referenceSizes: REFERENCE_SIZES.map(([width, height]) => ({ width, height })), referenceScaleSizes: REFERENCE_SCALE_SIZES.map(([width, height]) => ({ width, height })), ruleButtonPresentationSizes: RULE_BUTTON_PRESENTATION_SIZES.map(([width, height]) => ({ width, height })), ruleButtonActionProbeSizes: RULE_BUTTON_ACTION_PROBE_SIZES.map(([width, height]) => ({ width, height })), ruleButtonExpectedRoleCounts: RULE_BUTTON_ROLE_COUNTS, modes: ['shoot', 'fight'], fitContract: { container: 'calculator-attack-inputs', minWidth: FIT_CONTRACT_THRESHOLD }, namedContainerThresholds: [...new Set([FIT_CONTRACT_THRESHOLD, ...NAMED_CONTAINER_THRESHOLDS])], containerQueryThresholds: CONTAINER_QUERY_THRESHOLDS, structuralResizePaths: STRUCTURAL_RESIZE_PATHS, defectsToReview: AUDIT_DEFECTS },
  screenshots: [],
  measurements: [],
  sweeps: [],
  structuralResizeSequences: [],
  containerFitProbes: [],
  focusedInputResizeProbes: [],
  referenceScaleComparisons: [],
  rulePresentationProbes: [],
  lethalRuleProbe: null,
  scrollReachability: [],
  actionReachabilityProbes: [],
  requestStateProbes: { resizeChecks: 0, requestOnResize: [], stateIdentityChangedOnResize: [], workerRequests: [], calculationStates: [], userEvents: [], caps: { events: MAX_PROBE_EVENTS } },
  pageErrors: [],
  failure: null,
};
let serverChild, browser, runError, outputCreated = false;

try {
  mkdirSync(dirname(outputDir), { recursive: true });
  mkdirSync(outputDir, { recursive: false });
  outputCreated = true;
  mkdirSync(screenshotDir, { recursive: false });
  const port = options.url ? null : await reservePort();
  if (!options.url) serverChild = spawnVite(options.server, port);
  const pageUrl = options.url ? new URL(options.url) : new URL('/calculator.html', `http://127.0.0.1:${port}`);
  if (!pageUrl.pathname.endsWith('.html')) pageUrl.pathname = '/calculator.html';
  await waitForServer(pageUrl.href, serverChild);
  const { chromium } = loadPlaywright(options.playwrightModule);
  browser = await chromium.launch(chromiumLaunchOptions({
    headless: false,
    ...(options.chromePath ? { executablePath: options.chromePath } : {}),
  }));
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(installAuditProbe);
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', error => boundedPush(report.pageErrors, error.message));
  await page.goto(pageUrl.href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await waitReady(page);
  report.environment = await page.evaluate(() => ({
    browserUserAgent: navigator.userAgent, browserLanguage: navigator.language, dpr: devicePixelRatio,
    screen: { width: screen.width, height: screen.height, availWidth: screen.availWidth, availHeight: screen.availHeight },
    href: location.href, theme: document.documentElement.dataset.theme ?? getComputedStyle(document.documentElement).colorScheme,
  }));
  report.browserVersion = browser.version();
  report.cssomContainerQueries = await page.evaluate(detectContainerQueries);
  const detectedThresholds = { ...CONTAINER_QUERY_THRESHOLDS };
  for (const query of report.cssomContainerQueries.queries) {
    if (query.direction !== 'min') continue;
    detectedThresholds[query.name] = [...new Set([...(detectedThresholds[query.name] ?? []), query.threshold])].sort((a, b) => b - a);
  }
  const fitQueryDetected = report.cssomContainerQueries.queries.some(query => query.name === 'calculator-attack-inputs' && query.direction === 'min' && query.threshold === FIT_CONTRACT_THRESHOLD);
  report.cssomContainerQueries.knownContracts = [{
    name: 'calculator-attack-inputs', direction: 'min', threshold: FIT_CONTRACT_THRESHOLD,
    detectedInCssom: fitQueryDetected, includedByKnownContract: true,
  }];
  report.matrix.containerQueryThresholds = detectedThresholds;
  report.sourceManifest = sourceFingerprint();
  report.buildIdentity = options.server === 'preview'
    ? { kind: 'vite-preview-production', ...productionFingerprint() }
    : { kind: 'vite-dev-source', identity: createHash('sha256').update(JSON.stringify(report.sourceManifest)).digest('hex') };

  const recordMeasurement = async (label, width, height, mode, screenshot = true, saveMeasurement = true, settle = true, issuePolicy = 'strict') => {
    const before = await page.evaluate(readProbe);
    await page.setViewportSize({ width, height });
    if (settle) await waitPaint(page);
    const measurement = await page.evaluate(measurePage, { mode, label });
    const after = measurement.probe;
    report.requestStateProbes.resizeChecks += 1;
    if (after.requestCount > before.requestCount) {
      const item = { label, from: before.viewport, to: { width, height }, requestIds: after.requestCount - before.requestCount, latestRequest: after.latestRequest };
      boundedPush(report.requestStateProbes.requestOnResize, item);
      addIssues([{ kind: 'calculation-request-on-resize', subject: 'worker-request', context: '', severity: 1, details: item }], { mode, label, width, height });
    }
    if (after.stateIdentity !== before.stateIdentity) {
      const item = { label, to: { width, height }, before: before.stateIdentity, after: after.stateIdentity, beforeControlCount: before.controlCount, afterControlCount: after.controlCount };
      boundedPush(report.requestStateProbes.stateIdentityChangedOnResize, item);
      addIssues([{ kind: 'calculator-state-changed-on-resize', subject: 'calculator-input-state', context: '', severity: 1, details: item }], { mode, label, width, height });
    }
    const { probe, ...compact } = measurement;
    const sample = { label, mode, modeLabels: measurement.modeLabels, width, height, pageOverflowX: measurement.pageOverflowX, pageOverflowY: measurement.pageOverflowY, geometry: measurement.geometry, scaleMetrics: measurement.scaleMetrics, primaryRows: measurement.primaryRows, scrollReachability: measurement.scrollReachability, issueCount: measurement.issues.length };
    if (measurement.scrollReachability.length) report.scrollReachability.push({ label, mode, width, height, containers: measurement.scrollReachability });
    if (saveMeasurement) report.measurements.push(sample);
    const deferredButtonOverlays = issuePolicy === 'button-presentation-reachability'
      && RULE_BUTTON_ACTION_PROBE_SIZES.some(([probeWidth, probeHeight]) => probeWidth === width && probeHeight === height)
      ? measurement.issues.filter(issue => ['fixed-control-obstruction', 'last-item-obstructed'].includes(issue.kind) && /calculator-rule-state-button|calculator-rule-control-tile/.test(issue.subject))
      : [];
    const deferredSet = new Set(deferredButtonOverlays);
    addIssues(measurement.issues.filter(issue => !deferredSet.has(issue)), sample);
    if (screenshot) {
      const file = `screenshots/${label}-${width}x${height}.png`;
      await page.screenshot({ path: join(outputDir, file), animations: 'disabled' });
      report.screenshots.push(file);
    }
    return compact;
  };

  const setMode = async mode => {
    const current = (await page.locator('.calculator-mode-toggle .calculator-pill-toggle').getAttribute('aria-label'))?.toLowerCase();
    if (current !== mode) {
      // This is a single two-state pill: its accessible name is the current
      // value, and activating it switches to the other value.
      await page.getByRole('button', { name: current === 'shoot' ? 'Shoot' : 'Fight', exact: true }).click();
      await waitReady(page);
    }
  };
  const capture = (label, width, height, mode, issuePolicy = 'strict') => recordMeasurement(label, width, height, mode, true, true, true, issuePolicy);
  const resizeOnly = (label, width, height, mode) => recordMeasurement(label, width, height, mode, false, false);
  const actualContainerWidth = (measurement, name = 'calculator-attack-inputs') => {
    const box = Object.values(measurement.geometry ?? {}).find(candidate => candidate?.container === name && candidate.display !== 'contents');
    return box ? box.containerContentWidth : null;
  };
  const assertFitControlRows = (measurement, mode, boundarySide) => {
    const sectionIndices = [...new Set((measurement.primaryRows ?? []).map(row => row.sectionIndex))].sort((a, b) => a - b);
    if (sectionIndices.length < 2) throw new Error(`Fit-row probe requires first and later ${mode} sections; observed ${sectionIndices.length}.`);
    const selectedSections = [sectionIndices[0], sectionIndices.at(-1)];
    const roles = mode === 'shoot' ? ['shooter', 'target'] : ['fighter', 'retaliator'];
    const selectedRows = selectedSections.flatMap(sectionIndex => roles.map(role =>
      measurement.primaryRows.find(row => row.sectionIndex === sectionIndex && row.role === role)));
    if (selectedRows.some(row => !row || row.controlCount < 3)) {
      throw new Error(`Fit-row probe could not measure every first/later ${mode} role at ${measurement.width}px.`);
    }
    const expectedControlCount = row => mode === 'shoot'
      ? (row.role === 'shooter' ? 6 : row.sectionIndex === 0 ? 6 : 5)
      : row.sectionIndex === 0 ? 6 : 5;
    const badControlCounts = selectedRows.filter(row => row.controlCount !== expectedControlCount(row));
    if (badControlCounts.length) throw new Error(`${mode} fit-row probe did not capture every row-1 control at ${measurement.width}px: ${JSON.stringify(badControlCounts.map(row => ({ sectionIndex: row.sectionIndex, role: row.role, expectedControlCount: expectedControlCount(row), controlCount: row.controlCount, controls: row.controls.map(control => control.selector) })))}`);
    const expectedDisplay = boundarySide === 'below' ? 'not-contents' : 'contents';
    const badDisplay = selectedRows.filter(row => row.rowDisplays.some(display => expectedDisplay === 'contents' ? display !== 'contents' : display === 'contents'));
    if (badDisplay.length) throw new Error(`${mode} ${boundarySide} fit-row query state mismatch at ${measurement.width}px: ${JSON.stringify(badDisplay.map(row => ({ sectionIndex: row.sectionIndex, role: row.role, rowDisplays: row.rowDisplays })))}`);
    if (boundarySide !== 'below') {
      const badGeometry = selectedRows.filter(row => !row.oneLine || !row.withinPanel || row.overlapCount > 0);
      if (badGeometry.length) throw new Error(`${mode} fit controls do not form clear single rows at ${measurement.width}px: ${JSON.stringify(badGeometry.map(row => ({ sectionIndex: row.sectionIndex, role: row.role, alignmentMethod: row.alignmentMethod, bottomSpread: row.bottomSpread, oneLine: row.oneLine, withinPanel: row.withinPanel, overlapCount: row.overlapCount })))}`);
    }
    return { side: boundarySide, mode, width: measurement.width, actualContainerWidth: actualContainerWidth(measurement), alignmentMethod: 'bottom', rolesChecked: selectedRows.map(row => ({ sectionIndex: row.sectionIndex, role: row.role, rowDisplays: row.rowDisplays, controlCount: row.controlCount, alignmentMethod: row.alignmentMethod, bottomSpread: row.bottomSpread, oneLine: row.oneLine, withinPanel: row.withinPanel, overlapCount: row.overlapCount })) };
  };
  const probeFitContainer = async mode => {
    const name = 'calculator-attack-inputs';
    const measureAt = async width => {
      const measurement = await recordMeasurement(`fit-container-search-${mode}`, width, 900, mode, false, false);
      const contentWidth = actualContainerWidth(measurement, name);
      if (!Number.isFinite(contentWidth)) throw new Error(`Could not measure named ${name} container at ${width}px.`);
      return { viewportWidth: width, height: 900, actualContentWidth: contentWidth, measurement };
    };
    let low = await measureAt(FIT_SEARCH_MIN_WIDTH), high = await measureAt(2560);
    if (!(low.actualContentWidth < FIT_CONTRACT_THRESHOLD && high.actualContentWidth >= FIT_CONTRACT_THRESHOLD)) {
      throw new Error(`Could not bracket the ${FIT_CONTRACT_THRESHOLD}px ${name} fit contract from actual container widths: ${low.actualContentWidth}px at ${FIT_SEARCH_MIN_WIDTH} and ${high.actualContentWidth}px at 2560.`);
    }
    while (high.viewportWidth - low.viewportWidth > 1) {
      const width = Math.floor((low.viewportWidth + high.viewportWidth) / 2);
      const sample = await measureAt(width);
      if (sample.actualContentWidth < FIT_CONTRACT_THRESHOLD) low = sample;
      else high = sample;
    }
    const direct1903 = await measureAt(1903);
    const boundary = {
      mode, container: name, threshold: FIT_CONTRACT_THRESHOLD,
      method: 'binary search of the rendered CSS query content width measured by ResizeObserver contentBoxSize/contentRect; not a viewport-width estimate',
      below: { viewportWidth: low.viewportWidth, height: low.height, actualContentWidth: low.actualContentWidth },
      above: { viewportWidth: high.viewportWidth, height: high.height, actualContentWidth: high.actualContentWidth },
      fitAt1903: { viewportWidth: direct1903.viewportWidth, height: direct1903.height, actualContentWidth: direct1903.actualContentWidth },
    };
    report.containerFitProbes.push(boundary);
    const checked = [];
    checked.push(assertFitControlRows(low.measurement, mode, 'below'));
    checked.push(assertFitControlRows(high.measurement, mode, 'above'));
    // 1903px is a historical reference sample, not the fit boundary. Side
    // tracks now grow, so decide its expected query state from the measured
    // named-container content width rather than the viewport width.
    checked.push(assertFitControlRows(direct1903.measurement, mode,
      direct1903.actualContentWidth < FIT_CONTRACT_THRESHOLD ? 'below' : 'wide-1903'));
    const qhd = await recordMeasurement(`fit-container-qhd-${mode}`, 2560, 900, mode, false, true);
    checked.push(assertFitControlRows(qhd, mode, 'qhd'));
    boundary.rowAssertions = checked;

    const sequenceWidths = [...new Set([1420, 1421, low.viewportWidth, high.viewportWidth, 1903, 1920, 2560])];
    const forwardReverseWidths = [...sequenceWidths, ...sequenceWidths.slice(0, -1).reverse()];
    await resizeOnly(`structural-fit-reset-${mode}`, 1280, 900, mode);
    const sequence = { mode, id: 'attack-inputs-fit-forward-reverse', height: 900, threshold: FIT_CONTRACT_THRESHOLD, container: name, widths: forwardReverseWidths, transitions: [] };
    let fromWidth = 1280;
    for (const width of forwardReverseWidths) {
      const measurement = await recordMeasurement(`structural-fit-${mode}`, width, 900, mode, false, false);
      const state = await page.evaluate(readProbe);
      sequence.transitions.push({
        fromWidth, toWidth: width, actualContainerWidth: actualContainerWidth(measurement, name),
        geometry: Object.fromEntries(['.calculator-layout', '.calculator-main', '.calculator-attacks-zone', '.calculator-results-zone']
          .map(selector => { const box = measurement.geometry[selector]; return [selector, box ? { left: box.left, right: box.right, width: box.width, display: box.display, columns: box.columns, scrollWidth: box.scrollWidth, clientWidth: box.clientWidth } : null]; })),
        primaryRows: measurement.primaryRows, stateIdentity: state.stateIdentity, controlCount: state.controlCount, requestCount: state.requestCount,
      });
      fromWidth = width;
    }
    report.structuralResizeSequences.push(sequence);

    const inputSelector = mode === 'shoot' ? '.calculator-shoot-section .calculator-shooter-primary-row input' : '.calculator-fight-section .calculator-fight-primary-row input';
    const focusedInput = page.locator(inputSelector).first();
    await focusedInput.scrollIntoViewIfNeeded();
    await focusedInput.focus();
    const inputHandle = await focusedInput.elementHandle();
    if (!inputHandle) throw new Error(`Could not retain a focused ${mode} primary-row input handle for resize identity probe.`);
    try {
      const original = await inputHandle.evaluate(element => ({ id: element.id, value: element.value, ariaLabel: element.getAttribute('aria-label') }));
      const widths = [...new Set([low.viewportWidth, high.viewportWidth, 2560, 1421, 1420, high.viewportWidth])];
      const checks = [];
      for (const width of widths) {
        const measurement = await recordMeasurement(`focused-input-resize-${mode}`, width, 900, mode, false, false);
        const state = await inputHandle.evaluate(element => ({ connected: element.isConnected, focused: document.activeElement === element, id: element.id, value: element.value, ariaLabel: element.getAttribute('aria-label') }));
        const sameNodeAndFocus = state.connected && state.focused && state.id === original.id && state.value === original.value && state.ariaLabel === original.ariaLabel;
        const item = { mode, width, actualContainerWidth: actualContainerWidth(measurement, name), original, state, sameNodeAndFocus };
        checks.push(item);
        if (!sameNodeAndFocus) throw new Error(`Focused ${mode} input DOM identity/focus did not survive resize to ${width}px: ${JSON.stringify(item)}.`);
      }
      // Focusing a value-combobox can open its menu. Close popups only after
      // the identity assertions, before later resize/scroll fixtures.
      await dismissTransientPopups();
      report.focusedInputResizeProbes.push({ mode, selector: inputSelector, identityMethod: 'retained ElementHandle; verifies original node remains connected and is still document.activeElement', checks });
    } finally {
      await inputHandle.dispose();
    }
    await resizeOnly(`fit-container-reset-${mode}`, 1280, 900, mode);
    return boundary;
  };
  const transientPopupSelector = '.calculator-value-menu, .calculator-profile-menu, .calculator-reroll-menu, .calculator-rule-menu, .calculator-profile-actions-menu, .calculator-tab-menu';
  const waitForTransientPopupsHidden = () => page.waitForFunction(selector => ![...document.querySelectorAll(selector)].some(element => {
    const style = getComputedStyle(element);
    return element.getClientRects().length > 0 && style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0;
  }), transientPopupSelector, { timeout: 5_000 });
  const dismissTransientPopups = async () => {
    await page.keyboard.press('Escape').catch(() => {});
    // Some multi-select menus intentionally do not bind Escape. Click the app's
    // outer gutter (outside the workspace, which starts at x=18/y=12) to close
    // them without the popup intercepting a click targeted at calculator-main.
    await page.mouse.click(1, 1);
    await waitForTransientPopupsHidden();
  };
  const getRulePresentationSignature = () => page.evaluate(() => JSON.stringify(
    [...document.querySelectorAll('.calculator-rules, .calculator-rules *, [aria-label*="Special rules"]')]
      .map(element => ({ tag: element.tagName.toLowerCase(), className: [...element.classList].sort().join('.'), role: element.getAttribute('role'), ariaLabel: element.getAttribute('aria-label'), text: (element.getAttribute('aria-label') || element.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 100), checked: element.getAttribute('aria-checked'), pressed: element.getAttribute('aria-pressed'), childCount: element.children.length, display: getComputedStyle(element).display }))));
  const waitForRuleSettingReady = () => page.waitForFunction(() => {
    const candidate = document.querySelector('.settings-toggle-section .settings-switch-row');
    return candidate instanceof HTMLButtonElement && !candidate.disabled;
  }, null, { timeout: 15_000 });
  const setRuleListPreference = async enabled => {
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    const setting = dialog.getByRole('switch', { name: /Special rules as a list/ });
    await setting.waitFor({ state: 'visible' });
    await waitForRuleSettingReady();
    const current = (await setting.getAttribute('aria-checked')) === 'true';
    if (current !== enabled) await setting.click();
    await waitPaint(page);
    if ((await setting.getAttribute('aria-checked')) !== String(enabled)) throw new Error(`Settings switch “Special rules as a list” did not select ${enabled}.`);
  };
  const openSettingsDialog = async () => {
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    if (!(await dialog.isVisible().catch(() => false))) {
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await dialog.waitFor({ state: 'visible' });
    }
    await waitForRuleSettingReady();
    return dialog;
  };
  const closeSettingsDialog = async () => {
    const dialog = page.getByRole('dialog', { name: 'Settings' });
    if (await dialog.isVisible().catch(() => false)) {
      await page.getByRole('button', { name: 'Close settings', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
    }
  };
  const selectedThemeName = async dialog => dialog.locator('.settings-theme-option[aria-pressed="true"] strong').first().innerText().catch(() => null);
  const availableThemeNames = async dialog => dialog.locator('.settings-theme-option strong').allInnerTexts();
  const selectThemePreference = async (dialog, name) => {
    const choice = dialog.getByRole('button', { name, exact: true });
    if (!(await choice.count())) return false;
    if ((await choice.getAttribute('aria-pressed')) !== 'true') await choice.click();
    await page.waitForFunction(themeName => [...document.querySelectorAll('.settings-theme-option')].some(button =>
      button.querySelector('strong')?.textContent?.trim() === themeName && button.getAttribute('aria-pressed') === 'true'), name);
    await waitPaint(page);
    return true;
  };
  const setThemePreference = async name => {
    const dialog = await openSettingsDialog();
    const selected = await selectThemePreference(dialog, name);
    await closeSettingsDialog();
    return selected;
  };
  const openRuleMenuCapture = async (label, mode = 'fight') => {
    await dismissTransientPopups();
    await resizeOnly(`${label}-setup`, 1280, 900, mode);
    const triggers = page.locator('.calculator-rule-trigger');
    if (await triggers.count()) {
      const trigger = triggers.first();
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      const menu = page.locator('.calculator-rule-menu');
      if (await menu.count()) await menu.first().waitFor({ state: 'visible', timeout: 1_000 }).catch(() => {});
    }
    await waitPaint(page);
    const signature = await getRulePresentationSignature();
    const lethalValues = await page.locator('.calculator-rule-menu .calculator-lethal-threshold-combobox > input').evaluateAll(inputs => inputs.map(input => ({ id: input.id, value: input.value })));
    const measurement = await capture(label, 1280, 900, mode);
    await dismissTransientPopups();
    return { signature, measurement, lethalValues };
  };
  const assertRuleButtonContract = async (mode, width, height) => {
    const roleSelectors = mode === 'shoot'
      ? { shooter: '.calculator-shoot-section .calculator-shooter-profile-panel', target: '.calculator-shoot-section .calculator-target-profile-panel' }
      : { fighter: '.calculator-fight-section .calculator-fight-profile-panel--fighter', retaliator: '.calculator-fight-section .calculator-fight-profile-panel--retaliator' };
    const expected = RULE_BUTTON_ROLE_COUNTS[mode];
    const roles = {};
    for (const [role, selector] of Object.entries(roleSelectors)) {
      const panel = page.locator(selector);
      if (await panel.count() !== 1) throw new Error(`${mode} buttons presentation expected exactly one ${role} role panel at ${width}x${height}.`);
      // Lethal is a composite control tile, not a rule-state button. Count it
      // once alongside ordinary direct rule buttons, as the role contract does.
      const buttonCount = await panel.locator('.calculator-rule-button-groups .calculator-rule-state-button, .calculator-rule-button-groups .calculator-rule-control-tile').count();
      roles[role] = { expected: expected[role], actual: buttonCount };
      if (buttonCount !== expected[role]) throw new Error(`${mode} ${role} available rule-button count mismatch at ${width}x${height}: expected ${expected[role]}, found ${buttonCount}.`);
    }
    const addRuleTriggerCount = await page.locator('.calculator-workspace .calculator-rule-trigger').count();
    if (addRuleTriggerCount !== 0) throw new Error(`${mode} buttons presentation exposed ${addRuleTriggerCount} Add a rule trigger(s) at ${width}x${height}.`);
    const targetLethalCount = mode === 'shoot'
      ? await page.locator('.calculator-shoot-section .calculator-target-profile-panel .calculator-lethal-threshold-combobox').count()
      : null;
    if (targetLethalCount !== null && targetLethalCount !== 0) throw new Error(`Shoot Target unexpectedly exposes ${targetLethalCount} Lethal controls at ${width}x${height}.`);
    return { mode, width, height, roles, addRuleTriggerCount, targetLethalControlCount: targetLethalCount };
  };
  const assertWideButtonRows = async mode => {
    const specs = mode === 'shoot'
      ? [
        { role: 'shooter', selector: '.calculator-shoot-section .calculator-shooter-profile-panel' },
        { role: 'target', selector: '.calculator-shoot-section .calculator-target-profile-panel' },
      ]
      : [
        { role: 'fighter', selector: '.calculator-fight-section .calculator-fight-profile-panel--fighter' },
        { role: 'retaliator', selector: '.calculator-fight-section .calculator-fight-profile-panel--retaliator' },
      ];
    const measurements = await page.evaluate(items => items.map(({ role, selector }) => {
      const panel = document.querySelector(selector);
      const anchor = panel?.querySelector('.calculator-profile-search-row');
      const reroll = panel?.querySelector('.calculator-reroll-field .calculator-reroll-trigger:not(.calculator-rule-trigger)');
      const rules = panel?.querySelector('.calculator-rules');
      const rect = element => {
        if (!element) return null;
        const box = element.getBoundingClientRect();
        return { left: Math.round(box.left * 100) / 100, right: Math.round(box.right * 100) / 100, top: Math.round(box.top * 100) / 100, bottom: Math.round(box.bottom * 100) / 100, width: Math.round(box.width * 100) / 100 };
      };
      const a = rect(anchor), r = rect(reroll), rulesRect = rect(rules);
      const edgeError = a && r ? Math.max(Math.abs(a.left - r.left), Math.abs(a.right - r.right)) : null;
      const rulesEdgeError = a && rulesRect ? Math.max(Math.abs(a.left - rulesRect.left), Math.abs(a.right - rulesRect.right)) : null;
      return { role, anchor: a, reroll: r, rules: rulesRect, edgeError, rulesEdgeError, fullWidthReroll: edgeError !== null && edgeError <= 2, fullWidthRules: rulesEdgeError !== null && rulesEdgeError <= 2, rulesBelowRerolls: Boolean(r && rulesRect && rulesRect.top >= r.bottom - 1) };
    }), specs);
    const failures = measurements.filter(item => !item.fullWidthReroll || !item.fullWidthRules || !item.rulesBelowRerolls);
    if (failures.length) throw new Error(`${mode} wide Buttons layout must place full-profile rerolls first and full-width rules below them: ${JSON.stringify(failures)}.`);
    return measurements;
  };
  const measureCommonRulePacking = async mode => page.evaluate(currentMode => {
    const specs = currentMode === 'shoot'
      ? [{ role: 'shooter', selector: '.calculator-shoot-section .calculator-shooter-profile-panel' }]
      : [
        { role: 'fighter', selector: '.calculator-fight-section .calculator-fight-profile-panel--fighter' },
        { role: 'retaliator', selector: '.calculator-fight-section .calculator-fight-profile-panel--retaliator' },
      ];
    return specs.map(({ role, selector }) => {
      const panel = document.querySelector(selector);
      const group = panel?.querySelector('.calculator-rule-button-groups [role="group"][aria-label="Common rules"]');
      if (!group) return { role, missing: true, rows: [], avoidableWraps: [] };
      const groupRect = group.getBoundingClientRect();
      const gap = Number.parseFloat(getComputedStyle(group).columnGap) || 0;
      const controls = [...group.querySelectorAll('.calculator-rule-state-button, .calculator-rule-control-tile')].map(element => {
        const box = element.getBoundingClientRect();
        return { id: element.id.replace(/^.*-rule-/, ''), label: element.innerText.replace(/\s+/g, ' ').trim(), left: box.left, right: box.right, top: box.top, width: box.width };
      });
      const rows = [];
      for (const control of controls) {
        let row = rows.at(-1);
        if (!row || Math.abs(row.top - control.top) > 1) {
          row = { top: Math.round(control.top * 100) / 100, items: [] };
          rows.push(row);
        }
        row.items.push(control);
      }
      const avoidableWraps = [];
      for (let index = 1; index < controls.length; index += 1) {
        const previous = controls[index - 1], next = controls[index];
        if (Math.abs(previous.top - next.top) <= 1) continue;
        if (next.width + gap <= groupRect.right - previous.right + 1) avoidableWraps.push({ after: previous.id, before: next.id, available: groupRect.right - previous.right, needed: next.width + gap });
      }
      return { role, rows: rows.map(row => ({ top: row.top, ids: row.items.map(item => item.id), labels: row.items.map(item => item.label) })), avoidableWraps };
    });
  }, mode);
  const assertNoCalculationOrInputChange = (before, after, context) => {
    const beforeInput = before.latestRequest?.inputIdentity ?? null;
    const afterInput = after.latestRequest?.inputIdentity ?? null;
    if (after.requestCount !== before.requestCount || after.presentationStableValuesIdentity !== before.presentationStableValuesIdentity || afterInput !== beforeInput || after.calcState !== before.calcState) {
      throw new Error(`${context} changed calculator values/calculation state: ${JSON.stringify({ before, after })}.`);
    }
    return { requestCount: after.requestCount, workerInputIdentity: afterInput, inputValuesIdentity: after.inputValuesIdentity, calculationState: after.calcState, unchanged: true };
  };
  const toggleRuleAndCheckPosition = async ({ mode, role, panelSelector, ruleName }) => {
    await resizeOnly(`rule-presentation-toggle-setup-${mode}`, 1280, 900, mode);
    const panel = page.locator(panelSelector);
    const button = panel.getByRole('button', { name: ruleName, exact: true });
    const buttonHandle = await button.elementHandle();
    if (!buttonHandle) throw new Error(`${mode} ${role} ${ruleName} button is missing in Buttons presentation.`);
    const before = await page.evaluate(readProbe);
    const calcStateCount = await page.evaluate(() => window.__calculatorUiAudit?.calcStates.length ?? 0);
    const beforePressed = await button.getAttribute('aria-pressed');
    const beforeRect = await button.boundingBox();
    if (beforePressed !== 'false' || !beforeRect) throw new Error(`${mode} ${role} ${ruleName} must start as an unselected rendered button.`);
    await button.click();
    await page.waitForFunction(({ previousRequestCount, previousStateCount, expectedMode }) => {
      const audit = window.__calculatorUiAudit;
      const newRequest = (audit?.workerRequests ?? []).slice(previousRequestCount).some(request => request.mode === expectedMode);
      const completedAfterSelection = (audit?.calcStates ?? []).slice(previousStateCount).some(item => item.state === 'complete');
      return newRequest && completedAfterSelection && document.querySelector('[data-calculation-state]')?.getAttribute('data-calculation-state') === 'complete';
    }, { previousRequestCount: before.requestCount, previousStateCount: calcStateCount, expectedMode: mode }, { timeout: 30_000 });
    await waitPaint(page);
    const after = await page.evaluate(readProbe);
    const afterPressed = await buttonHandle.getAttribute('aria-pressed');
    const afterState = await buttonHandle.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { connected: element.isConnected, id: element.id, left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    });
    const samePosition = afterState.connected && Math.abs(afterState.left - beforeRect.x) <= 0.5 && Math.abs(afterState.top - beforeRect.y) <= 0.5 && Math.abs(afterState.width - beforeRect.width) <= 0.5 && Math.abs(afterState.height - beforeRect.height) <= 0.5;
    if (afterPressed !== 'true' || !samePosition) throw new Error(`${mode} ${role} selected-state toggle changed the rule button DOM position: ${JSON.stringify({ beforeRect, afterState, afterPressed })}.`);
    if (after.requestCount <= before.requestCount || after.latestRequest?.mode !== mode || after.latestRequest?.inputIdentity === before.latestRequest?.inputIdentity) {
      throw new Error(`${mode} ${role} rule selection did not flow through the existing worker input-identity probe: ${JSON.stringify({ before, after })}.`);
    }
    return { mode, role, ruleName, beforeRequestCount: before.requestCount, selectedRequestCount: after.requestCount, beforeInputIdentity: before.latestRequest?.inputIdentity ?? null, selectedInputIdentity: after.latestRequest?.inputIdentity ?? null, sameDomNode: afterState.connected, stableRect: samePosition, selected: afterPressed === 'true' };
  };
  const verifyPreferenceRetention = async ({ mode, panelSelector, ruleName, role }) => {
    const before = await page.evaluate(readProbe);
    if (before.latestRequest?.mode !== mode || !before.latestRequest?.inputIdentity) throw new Error(`${mode} selected rule has no current worker input-identity snapshot.`);
    const transitions = [];
    const lethalBefore = await page.locator(`${panelSelector} .calculator-lethal-threshold-combobox > input`).inputValue();
    await openSettingsDialog();
    await setRuleListPreference(true);
    await closeSettingsDialog();
    let after = await page.evaluate(readProbe);
    transitions.push({ preference: 'list', ...assertNoCalculationOrInputChange(before, after, `${mode} switch to list presentation`) });
    const listSummary = (await page.locator(`${panelSelector} .calculator-rule-summary`).innerText()).replace(/\s+/g, ' ').trim();
    if (!listSummary.includes(ruleName)) throw new Error(`${mode} ${role} selected rule did not persist into List presentation: ${JSON.stringify({ ruleName, listSummary })}.`);
    const listCapture = await openRuleMenuCapture(`rule-presentation-selected-list-${mode}`, mode);
    const listLethal = listCapture.lethalValues.find(item => item.id.startsWith(mode === 'shoot' ? 'shoot-attack-1-shooter' : 'fight-1-fighter'));
    if (!listLethal || listLethal.value !== lethalBefore) throw new Error(`${mode} Lethal threshold changed when opening List: ${JSON.stringify({ lethalBefore, listLethal })}`);
    after = await page.evaluate(readProbe);
    assertNoCalculationOrInputChange(before, after, `${mode} list-menu capture`);
    await openSettingsDialog();
    await setRuleListPreference(false);
    await closeSettingsDialog();
    after = await page.evaluate(readProbe);
    transitions.push({ preference: 'buttons', ...assertNoCalculationOrInputChange(before, after, `${mode} switch back to Buttons presentation`) });
    const lethalAfter = await page.locator(`${panelSelector} .calculator-lethal-threshold-combobox > input`).inputValue();
    if (lethalAfter !== lethalBefore) throw new Error(`${mode} Lethal threshold changed after restoring Buttons: ${JSON.stringify({ lethalBefore, lethalAfter })}`);
    const selectedButton = page.locator(`${panelSelector} .calculator-rule-state-button`).filter({ hasText: ruleName });
    if (await selectedButton.getAttribute('aria-pressed') !== 'true') throw new Error(`${mode} ${role} selected rule did not persist when returning to Buttons presentation.`);
    return { mode, role, ruleName, listSummary, listStructureSignature: listCapture.signature, transitions };
  };
  const probeRulePresentations = async () => {
    await setMode('fight');
    await resizeOnly('rule-presentation-settings-setup', 1280, 900, 'fight');
    await dismissTransientPopups();
    const initialDialog = await openSettingsDialog();
    const setting = initialDialog.getByRole('switch', { name: /Special rules as a list/ });
    const originalList = (await setting.getAttribute('aria-checked')) === 'true';
    const themeNames = await availableThemeNames(initialDialog);
    const originalTheme = await selectedThemeName(initialDialog);
    const item = {
      switchLabel: 'Special rules as a list', originalListChecked: originalList, originalTheme,
      availableThemes: themeNames, expectedRoleButtonCounts: RULE_BUTTON_ROLE_COUNTS,
      captures: [], packingAssertions: [], selectionToggleProbes: [], preferenceRetentionProbes: [],
      wideButtonRowAssertions: [], rawButtonOverlayObservations: [], buttonModeActionReachability: [], restoration: null,
      gating: options.rulePresentations ? 'required-distinct-presentations-and-button-matrix' : 'capture-only',
    };
    report.rulePresentationProbes.push(item);
    let listCapture;
    let buttonsSignature;
    try {
      await setRuleListPreference(true);
      await capture('settings-rule-list-selected', 1280, 900, 'fight');
      await closeSettingsDialog();
      listCapture = await openRuleMenuCapture('rule-presentation-list');
      await openSettingsDialog();
      await setRuleListPreference(false);
      await capture('settings-rule-buttons-selected', 1280, 900, 'fight');
      await closeSettingsDialog();
      buttonsSignature = await getRulePresentationSignature();
      item.distinctRenderedStructure = listCapture.signature !== buttonsSignature;
      item.list = { signature: listCapture.signature, measurementLabel: listCapture.measurement.label };
      item.buttons = { signature: buttonsSignature, measurementLabel: 'rule-presentation-buttons-dark-matrix' };
      if (options.rulePresentations && !item.distinctRenderedStructure) {
        throw new Error('Rule-presentation probe expected the “Special rules as a list” switch to produce distinct rendered list/button structures.');
      }

      const darkTheme = themeNames.find(name => name.trim().toLowerCase() === 'dark');
      if (options.rulePresentations && darkTheme) await setThemePreference(darkTheme.trim());
      const darkThemeName = options.rulePresentations ? darkTheme?.trim() ?? originalTheme : originalTheme;
      if (options.rulePresentations) {
        for (const mode of ['shoot', 'fight']) {
          await setMode(mode);
          for (const [width, height] of RULE_BUTTON_PRESENTATION_SIZES) {
            await dismissTransientPopups();
            const measurement = await capture(`rule-presentation-buttons-${darkThemeName?.toLowerCase() ?? 'current'}-${mode}`, width, height, mode, 'button-presentation-reachability');
            const overlays = measurement.issues.filter(issue => ['fixed-control-obstruction', 'last-item-obstructed'].includes(issue.kind) && /calculator-rule-state-button|calculator-rule-control-tile/.test(issue.subject));
            if (overlays.length) item.rawButtonOverlayObservations.push({ mode, width, height, screenshotLabel: measurement.label, deferredOnlyAtFocusedReachabilitySizes: RULE_BUTTON_ACTION_PROBE_SIZES.some(([probeWidth, probeHeight]) => probeWidth === width && probeHeight === height), issues: overlays });
            const contract = await assertRuleButtonContract(mode, width, height);
            const view = { theme: darkThemeName, ...contract, measurementLabel: measurement.label, actualInputContainerWidth: actualContainerWidth(measurement), wideButtonRows: null, commonRulePacking: null };
            if (width > 1420 && view.actualInputContainerWidth >= FIT_CONTRACT_THRESHOLD) {
              view.wideButtonRows = await assertWideButtonRows(mode);
              item.wideButtonRowAssertions.push({ mode, width, height, actualInputContainerWidth: view.actualInputContainerWidth, roles: view.wideButtonRows });
            }
            if (width === 1280 && height === 900) {
              view.commonRulePacking = await measureCommonRulePacking(mode);
              if (view.commonRulePacking.some(group => group.missing || group.avoidableWraps.length)) {
                throw new Error(`${mode} Common rules contain a missing group or avoidable wrap at 1280x900: ${JSON.stringify(view.commonRulePacking)}.`);
              }
              if (mode === 'shoot') {
                const shootCommon = view.commonRulePacking.find(group => group.role === 'shooter');
                const commonRow = shootCommon?.rows.find(row => row.ids.includes('guidance'));
                // Saturate is intentionally unsupported; previously saved
                // selections remain visible via the recovery control, not as
                // an available direct-rule button.
                if (!commonRow || !['guidance', 'puritySeals'].every(id => commonRow.ids.includes(id)) || shootCommon?.rows.some(row => row.ids.includes('saturate'))) {
                  throw new Error(`Shoot Common rules must keep Guidance and Purity Seals together without exposing unsupported Saturate at 1280x900: ${JSON.stringify(view.commonRulePacking)}.`);
                }
              }
              item.packingAssertions.push({ mode, width, height, roles: view.commonRulePacking, shootSupportedCommonButtonsShareRow: mode === 'shoot' });
            }
            item.captures.push(view);
          }
        }

        for (const probe of [
          { mode: 'shoot', role: 'shooter', panelSelector: '.calculator-shoot-section .calculator-shooter-profile-panel', ruleName: 'Guidance' },
          { mode: 'fight', role: 'fighter', panelSelector: '.calculator-fight-section .calculator-fight-profile-panel--fighter', ruleName: 'Fight First' },
        ]) {
          await setMode(probe.mode);
          item.selectionToggleProbes.push(await toggleRuleAndCheckPosition(probe));
          item.preferenceRetentionProbes.push(await verifyPreferenceRetention(probe));
        }

        const lightTheme = themeNames.find(name => name.trim().toLowerCase() === 'light');
        if (lightTheme) {
          await setThemePreference(lightTheme.trim());
          for (const mode of ['shoot', 'fight']) {
            await setMode(mode);
            await dismissTransientPopups();
            const measurement = await capture(`rule-presentation-buttons-light-${mode}`, 1280, 900, mode, 'button-presentation-reachability');
            const overlays = measurement.issues.filter(issue => ['fixed-control-obstruction', 'last-item-obstructed'].includes(issue.kind) && /calculator-rule-state-button|calculator-rule-control-tile/.test(issue.subject));
            if (overlays.length) item.rawButtonOverlayObservations.push({ mode, width: 1280, height: 900, screenshotLabel: measurement.label, deferredOnlyAtFocusedReachabilitySizes: false, issues: overlays });
            const contract = await assertRuleButtonContract(mode, 1280, 900);
            item.captures.push({ theme: lightTheme.trim(), ...contract, measurementLabel: measurement.label, actualInputContainerWidth: actualContainerWidth(measurement), lightThemeFixture: true });
          }
        }
      } else {
        await setMode('fight');
        const measurement = await capture('rule-presentation-buttons', 1280, 900, 'fight');
        const contract = await assertRuleButtonContract('fight', 1280, 900);
        item.captures.push({ theme: originalTheme, ...contract, measurementLabel: measurement.label, actualInputContainerWidth: actualContainerWidth(measurement) });
        item.buttons.measurementLabel = measurement.label;
      }

      if (options.rulePresentations) {
        for (const mode of ['shoot', 'fight']) {
          await setMode(mode);
          for (const [width, height] of RULE_BUTTON_ACTION_PROBE_SIZES) {
            const probe = await probeActionReachability(`buttons-mode-centered-action-controls-${mode}`, width, height, mode);
            item.buttonModeActionReachability.push({ mode, width, height, actionReachabilityProbeIndex: report.actionReachabilityProbes.indexOf(probe), controlCount: probe.controlCount, reachableCount: probe.reachableCount, unreachableCount: probe.unreachableCount, hitTestClearCount: probe.controls.filter(control => control.hitTestClear).length, rawProbeStoredAt: 'report.actionReachabilityProbes' });
          }
        }
      }
      item.ruleSelectionPersistsAcrossPresentationPreferences = options.rulePresentations
        ? item.preferenceRetentionProbes.length === 2 && item.preferenceRetentionProbes.every(probe => probe.transitions.length === 2 && probe.transitions.every(transition => transition.unchanged))
        : null;
    } finally {
      const restoreDialog = await openSettingsDialog();
      await setRuleListPreference(originalList);
      if (originalTheme) await selectThemePreference(restoreDialog, originalTheme);
      await closeSettingsDialog();
      item.restoration = { rulePresentationListChecked: originalList, theme: originalTheme, restored: true };
    }
    if (options.rulePresentations && !item.ruleSelectionPersistsAcrossPresentationPreferences) {
      throw new Error('Selected Shoot/Fight rules did not remain calculation- and input-stable while switching presentation preferences.');
    }
  };
  const readLethalThreshold = async combobox => {
    const value = await combobox.inputValue();
    const match = /^(\d+)\+$/.exec(value.trim());
    if (!match) throw new Error(`Lethal threshold field must expose an n+ value; found ${JSON.stringify(value)}.`);
    const threshold = Number(match[1]);
    if (![3, 4, 5, 6].includes(threshold)) throw new Error(`Unexpected Lethal threshold value: ${JSON.stringify(value)}.`);
    return threshold;
  };
  const readControlledValueListbox = async combobox => {
    const controlledId = await combobox.getAttribute('aria-controls');
    if (!controlledId) throw new Error('Lethal threshold combobox is missing its aria-controls listbox reference.');
    const listbox = page.locator(`[id="${controlledId}"][role="listbox"]`);
    if (await listbox.count() !== 1) throw new Error(`Lethal threshold aria-controls="${controlledId}" must resolve to exactly one listbox.`);
    const isInRuleMenu = await listbox.evaluate(element => Boolean(element.closest('.calculator-rule-menu')));
    if (!isInRuleMenu) throw new Error('Lethal numeric options listbox is not scoped within its owning Special rules popup.');
    return listbox;
  };
  const assertLethalDropdownLayout = async (mode, combobox, listbox) => {
    const [comboboxRect, listboxRect, viewport] = await Promise.all([
      combobox.boundingBox(), listbox.boundingBox(), page.evaluate(() => ({ width: innerWidth, height: innerHeight })),
    ]);
    if (!comboboxRect || !listboxRect) throw new Error(`${mode} Lethal row-2 combobox/dropdown has no rendered layout box.`);
    const insideViewport = rect => rect.x >= -1 && rect.y >= -1 && rect.x + rect.width <= viewport.width + 1 && rect.y + rect.height <= viewport.height + 1;
    if (!insideViewport(comboboxRect) || !insideViewport(listboxRect)) {
      throw new Error(`${mode} Lethal row-2 numeric dropdown is outside the viewport: ${JSON.stringify({ comboboxRect, listboxRect, viewport })}.`);
    }
    return { combobox: comboboxRect, numericOptionsDropdown: listboxRect, viewport, withinViewport: true };
  };
  const waitForLethalCalculation = async (mode, previousRequestCount, previousStateCount) => {
    await page.waitForFunction(({ mode: expectedMode, previousRequestCount: previousCount, previousStateCount: stateCount }) => {
      const requests = window.__calculatorUiAudit?.workerRequests ?? [];
      const newModeRequests = requests.slice(previousCount).filter(request => request.mode === expectedMode);
      const states = window.__calculatorUiAudit?.calcStates ?? [];
      const completedAfterSelection = states.slice(stateCount).some(item => item.state === 'complete');
      const latest = requests.at(-1);
      const requestModeConsistent = newModeRequests.length === 0 || latest?.mode === expectedMode;
      return requestModeConsistent && completedAfterSelection && document.querySelector('[data-calculation-state]')?.getAttribute('data-calculation-state') === 'complete';
    }, { mode, previousRequestCount, previousStateCount }, { timeout: 30_000 });
    await waitPaint(page);
  };
  const probeLethalRule = async () => {
    const originalMode = (await page.locator('.calculator-mode-toggle .calculator-pill-toggle').getAttribute('aria-label'))?.toLowerCase();
    const modes = [
      { mode: 'shoot', role: 'Shooter', panelSelector: '.calculator-shoot-section .calculator-shooter-profile-panel' },
      { mode: 'fight', role: 'Fighter', panelSelector: '.calculator-fight-section .calculator-fight-profile-panel--fighter' },
    ];
    const probe = { contract: 'actual aria-labeled Lethal threshold numeric combobox inside each role’s Special rules popup', originalMode, modes: [] };
    report.lethalRuleProbe = probe;
    const capturePopup = async (mode, role, panel, specialMenu, combobox, state, threshold) => {
      await waitPaint(page);
      const menuRect = await specialMenu.boundingBox();
      const inputRect = await combobox.boundingBox();
      const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
      if (!menuRect || !inputRect) throw new Error(`${mode} ${role} Lethal popup/combobox has no rendered layout box for ${state}.`);
      const insideViewport = rect => rect.x >= -1 && rect.y >= -1 && rect.x + rect.width <= viewport.width + 1 && rect.y + rect.height <= viewport.height + 1;
      const menuFits = insideViewport(menuRect), inputFits = insideViewport(inputRect);
      if (!menuFits || !inputFits) throw new Error(`${mode} ${role} Lethal popup layout is outside the viewport for ${state}: ${JSON.stringify({ menuRect, inputRect, viewport })}.`);
      const file = `screenshots/lethal-threshold-${mode}-${state}-1280x900.png`;
      await page.screenshot({ path: join(outputDir, file), animations: 'disabled' });
      report.screenshots.push(file);
      return {
        mode, role, state, threshold,
        summary: (await panel.locator('.calculator-rule-summary').innerText()).replace(/\s+/g, ' ').trim(),
        popupLayout: { viewport, specialRulesPopup: menuRect, lethalCombobox: inputRect, withinViewport: true },
        screenshot: file,
      };
    };
    const selectThreshold = async ({ mode, panel, specialMenu, combobox, threshold }) => {
      const calculationBaseline = await page.evaluate(() => ({
        requestCount: window.__calculatorUiAudit?.workerRequests.length ?? 0,
        stateCount: window.__calculatorUiAudit?.calcStates.length ?? 0,
      }));
      const previousRequestCount = calculationBaseline.requestCount;
      await combobox.click();
      const valueListbox = await readControlledValueListbox(combobox);
      await valueListbox.waitFor({ state: 'visible' });
      const expectedOptions = ['3+', '4+', '5+', '6+'];
      const actualOptions = await valueListbox.getByRole('option').allTextContents();
      if (JSON.stringify(actualOptions.map(text => text.trim())) !== JSON.stringify(expectedOptions)) {
        throw new Error(`${mode} Lethal numeric combobox must expose exactly ${expectedOptions.join(', ')} through its controlled listbox; found ${JSON.stringify(actualOptions)}.`);
      }
      const row2DropdownLayout = await assertLethalDropdownLayout(mode, combobox, valueListbox);
      await valueListbox.getByRole('option', { name: `${threshold}+`, exact: true }).click();
      await page.waitForFunction(({ id, value }) => document.getElementById(id)?.value === value, { id: await combobox.getAttribute('id'), value: `${threshold}+` }, { timeout: 5_000 });
      await waitForLethalCalculation(mode, previousRequestCount, calculationBaseline.stateCount);
      const actualThreshold = await readLethalThreshold(combobox);
      if (actualThreshold !== threshold) throw new Error(`${mode} Lethal threshold selection did not persist: expected ${threshold}+, found ${actualThreshold}+.`);
      const summary = (await panel.locator('.calculator-rule-summary').innerText()).replace(/\s+/g, ' ').trim();
      if (threshold >= 3 && threshold <= 5 && !summary.includes(`Lethal ${threshold}+`)) {
        throw new Error(`${mode} role rule summary must reflect Lethal ${threshold}+ after calculation; found ${JSON.stringify(summary)}.`);
      }
      const legacyLethalOptions = await specialMenu.getByRole('option', { name: /^Lethal [345]\+$/, exact: true }).count();
      const placeholderOptionCount = await specialMenu.getByRole('option', { name: 'Lethal [6+]', exact: true }).count();
      if (legacyLethalOptions !== 0) throw new Error(`${mode} Special rules popup still exposes ${legacyLethalOptions} separate legacy Lethal 3+/4+/5+ rule buttons.`);
      if (placeholderOptionCount !== 0) throw new Error(`${mode} Special rules popup must use the accessible Lethal threshold combobox, not a synthetic “Lethal [6+]” option.`);
      const completedProbe = await page.evaluate(readProbe);
      const workerRequestCountDelta = completedProbe.requestCount - previousRequestCount;
      return {
        threshold, requestCount: completedProbe.requestCount, workerRequestCountDelta,
        completionPath: workerRequestCountDelta > 0 ? 'worker' : 'completed-result-cache',
        calculationState: await page.locator('[data-calculation-state]').getAttribute('data-calculation-state'),
        summary, legacySeparateRuleOptions: legacyLethalOptions, placeholderOptionCount, row2DropdownLayout,
      };
    };
    for (const item of modes) {
      await setMode(item.mode);
      await resizeOnly(`lethal-rule-${item.mode}-setup`, 1280, 900, item.mode);
      await dismissTransientPopups();
      const panel = page.locator(item.panelSelector).first();
      await panel.waitFor({ state: 'visible' });
      const trigger = panel.locator('.calculator-rule-trigger').first();
      await trigger.scrollIntoViewIfNeeded();
      const modeProbe = { mode: item.mode, role: item.role, panelSelector: item.panelSelector, thresholds: [], captures: [], restoration: null };
      probe.modes.push(modeProbe);
      let originalThreshold;
      let specialMenu;
      let combobox;
      try {
        await trigger.click();
        specialMenu = panel.locator('.calculator-rule-menu');
        await specialMenu.waitFor({ state: 'visible' });
        combobox = specialMenu.getByRole('combobox', { name: 'Lethal threshold', exact: true });
        if (await combobox.count() !== 1) throw new Error(`${item.mode} ${item.role} Special rules popup must contain exactly one accessible Lethal threshold combobox; found ${await combobox.count()}.`);
        originalThreshold = await readLethalThreshold(combobox);
        if (originalThreshold !== 6) throw new Error(`${item.mode} default Lethal threshold must be 6+; found ${originalThreshold}+.`);
        await combobox.click();
        const defaultOptions = await readControlledValueListbox(combobox);
        await defaultOptions.waitFor({ state: 'visible' });
        const expectedOptions = ['3+', '4+', '5+', '6+'];
        const actualOptions = await defaultOptions.getByRole('option').allTextContents();
        if (JSON.stringify(actualOptions.map(text => text.trim())) !== JSON.stringify(expectedOptions)) {
          throw new Error(`${item.mode} Lethal numeric combobox must expose exactly ${expectedOptions.join(', ')} through its controlled listbox; found ${JSON.stringify(actualOptions)}.`);
        }
        const defaultRow2DropdownLayout = await assertLethalDropdownLayout(item.mode, combobox, defaultOptions);
        const defaultSelected = await defaultOptions.getByRole('option', { name: '6+', exact: true }).getAttribute('aria-selected');
        if (defaultSelected !== 'true') throw new Error(`${item.mode} default Lethal threshold 6+ option must be aria-selected; found ${JSON.stringify(defaultSelected)}.`);
        await page.keyboard.press('Escape');
        await defaultOptions.waitFor({ state: 'hidden' });
        const defaults = await capturePopup(item.mode, item.role, panel, specialMenu, combobox, 'default', originalThreshold);
        modeProbe.captures.push(defaults);
        const staticLabel = (await panel.locator('.calculator-lethal-stat > span').innerText()).trim();
        const accessibleName = await combobox.getAttribute('aria-label');
        if (staticLabel !== 'Lethal' || accessibleName !== 'Lethal threshold') {
          throw new Error(`${item.mode} Lethal control must preserve its real static label/accessibility contract (Lethal / Lethal threshold); found ${JSON.stringify({ staticLabel, accessibleName })}.`);
        }
        modeProbe.default = { threshold: originalThreshold, accessibleName, staticLabel, selectedOption: '6+', row2DropdownLayout: defaultRow2DropdownLayout };
        for (const threshold of [3, 4, 5, 6]) {
          const selection = await selectThreshold({ mode: item.mode, panel, specialMenu, combobox, threshold });
          modeProbe.thresholds.push(selection);
          modeProbe.captures.push(await capturePopup(item.mode, item.role, panel, specialMenu, combobox, `selected-${threshold}-plus`, threshold));
        }
      } finally {
        try {
          if (originalThreshold !== undefined) {
            if (!specialMenu || !(await specialMenu.isVisible().catch(() => false))) {
              await dismissTransientPopups();
              await trigger.click();
              specialMenu = panel.locator('.calculator-rule-menu');
              await specialMenu.waitFor({ state: 'visible' });
              combobox = specialMenu.getByRole('combobox', { name: 'Lethal threshold', exact: true });
            }
            const currentThreshold = await readLethalThreshold(combobox);
            if (currentThreshold !== originalThreshold) {
              modeProbe.restoration = await selectThreshold({ mode: item.mode, panel, specialMenu, combobox, threshold: originalThreshold });
              modeProbe.restoration.restored = true;
            } else modeProbe.restoration = { threshold: currentThreshold, restored: true, calculationState: await page.locator('[data-calculation-state]').getAttribute('data-calculation-state') };
          }
        } finally {
          await dismissTransientPopups();
        }
      }
    }
    if (originalMode === 'shoot' || originalMode === 'fight') await setMode(originalMode);
  };
  const probeActionReachability = async (label, width, height, mode) => {
    await dismissTransientPopups();
    await page.setViewportSize({ width, height });
    await waitPaint(page);
    const controls = await page.evaluate(async () => {
      const nextFrame = () => new Promise(resolvePromise => requestAnimationFrame(() => resolvePromise()));
      const isVisible = element => {
        const style = getComputedStyle(element), box = element.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0;
      };
      const rect = element => {
        const box = element.getBoundingClientRect();
        return { left: Math.round(box.left * 100) / 100, top: Math.round(box.top * 100) / 100, right: Math.round(box.right * 100) / 100, bottom: Math.round(box.bottom * 100) / 100, width: Math.round(box.width * 100) / 100, height: Math.round(box.height * 100) / 100 };
      };
      const nameOf = element => (element.getAttribute('aria-label') || element.id || element.getAttribute('title') || element.innerText || element.tagName.toLowerCase()).replace(/\s+/g, ' ').trim().slice(0, 160);
      const actionSelector = '.calculator-workspace button:not(:disabled), .calculator-workspace input:not(:disabled), .calculator-workspace select:not(:disabled), .calculator-workspace textarea:not(:disabled), .calculator-workspace [role="tab"], .calculator-workspace [role="option"], .calculator-workspace [tabindex="0"]';
      const actions = [...document.querySelectorAll(actionSelector)].filter(element => isVisible(element) && element.getAttribute('aria-disabled') !== 'true');
      const floats = [...document.querySelectorAll('.app-settings-button, .guided-help-toggle:not(.guided-help-toggle--covered), .settings-load-status, .settings-load-error')].filter(isVisible);
      const results = [];
      for (const element of actions) {
        element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        await nextFrame();
        await nextFrame();
        const style = getComputedStyle(element);
        const disabledChild = element.querySelector(':disabled');
        // Some disabled numeric controls keep a tabindex=0 wrapper so keyboard
        // users can focus it and receive its explanatory tooltip. They are
        // intentionally not mouse targets (and elementFromPoint reports the
        // wrapper's parent), so verify their keyboard path rather than treating
        // that expected hit target as an obstruction.
        const keyboardOnly = element.getAttribute('tabindex') === '0' &&
          (style.pointerEvents === 'none' || Boolean(disabledChild));
        let keyboardFocusReached = null;
        if (keyboardOnly) {
          element.focus({ preventScroll: true });
          await nextFrame();
          await nextFrame();
          keyboardFocusReached = document.activeElement === element;
        }
        const box = element.getBoundingClientRect();
        const x = box.left + box.width / 2, y = box.top + box.height / 2;
        const safe = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
        const clipAncestors = [];
        for (let ancestor = element.parentElement; ancestor && ancestor !== document.documentElement; ancestor = ancestor.parentElement) {
          const style = getComputedStyle(ancestor);
          if (style.display === 'contents') continue;
          const clipX = ['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowX);
          const clipY = ['hidden', 'clip', 'auto', 'scroll'].includes(style.overflowY);
          if (!clipX && !clipY) continue;
          const bounds = ancestor.getBoundingClientRect();
          if (bounds.width <= 0 || bounds.height <= 0) continue;
          const left = bounds.left + ancestor.clientLeft, top = bounds.top + ancestor.clientTop;
          const padding = {
            top: Number.parseFloat(style.scrollPaddingTop) || 0,
            right: Number.parseFloat(style.scrollPaddingRight) || 0,
            bottom: Number.parseFloat(style.scrollPaddingBottom) || 0,
            left: Number.parseFloat(style.scrollPaddingLeft) || 0,
          };
          if (clipX) { safe.left = Math.max(safe.left, left + padding.left); safe.right = Math.min(safe.right, left + ancestor.clientWidth - padding.right); }
          if (clipY) { safe.top = Math.max(safe.top, top + padding.top); safe.bottom = Math.min(safe.bottom, top + ancestor.clientHeight - padding.bottom); }
          clipAncestors.push({ name: [...ancestor.classList].filter(name => !name.includes('--')).sort().join('.') || ancestor.tagName.toLowerCase(), scrollTop: Math.round(ancestor.scrollTop * 100) / 100, scrollPadding: padding });
        }
        const centerWithinScrollPaddingSafeArea = x >= safe.left - 1 && x <= safe.right + 1 && y >= safe.top - 1 && y <= safe.bottom + 1;
        const hit = document.elementFromPoint(x, y);
        const hitTestClear = Boolean(hit && (hit === element || element.contains(hit)));
        const blockingFloat = floats.find(floating => floating !== element && !floating.contains(element) && !element.contains(floating) && hit && (hit === floating || floating.contains(hit)));
        const blockingFloatName = blockingFloat ? (blockingFloat.getAttribute('aria-label') || [...blockingFloat.classList].filter(name => !name.includes('--')).sort().join('.') || blockingFloat.tagName.toLowerCase()) : null;
        results.push({
          label: nameOf(element), selector: [...element.classList].filter(name => !name.includes('--')).sort().join('.') || element.tagName.toLowerCase(),
          rect: rect(element), center: { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 },
          safeArea: Object.fromEntries(Object.entries(safe).map(([key, value]) => [key, Math.round(value * 100) / 100])),
          clipAncestors, centerWithinScrollPaddingSafeArea, hitTestClear,
          blockingFloatPresent: Boolean(blockingFloat), blockingFloat: blockingFloatName,
          hitTarget: hit ? (hit.getAttribute('aria-label') || [...hit.classList].filter(name => !name.includes('--')).sort().join('.') || hit.tagName.toLowerCase()) : null,
          keyboardOnly,
          keyboardOnlyReason: keyboardOnly ? { pointerEventsNone: style.pointerEvents === 'none', hasDisabledChild: Boolean(disabledChild) } : null,
          keyboardFocusReached,
          activeElement: keyboardOnly && document.activeElement ? {
            tag: document.activeElement.tagName.toLowerCase(),
            label: nameOf(document.activeElement),
            selector: [...document.activeElement.classList].filter(name => !name.includes('--')).sort().join('.') || document.activeElement.tagName.toLowerCase(),
          } : null,
          reachable: centerWithinScrollPaddingSafeArea && !blockingFloat &&
            (keyboardOnly ? keyboardFocusReached === true : hitTestClear),
        });
      }
      return results;
    });
    if (controls.length === 0) throw new Error(`Centered action reachability probe found no visible calculator controls at ${width}x${height} (${mode}); refusing a vacuous pass.`);
    const failures = controls.filter(control => !control.reachable);
    const keyboardOnlyControls = controls.filter(control => control.keyboardOnly);
    const probe = {
      label, mode, width, height,
      method: 'center each control; mouse hit-test ordinary controls and keyboard-focus tabindex=0 disabled wrappers with preventScroll; verify scroll-padding-safe geometry and no blocking float',
      controlCount: controls.length, reachableCount: controls.length - failures.length, unreachableCount: failures.length,
      keyboardOnlyCount: keyboardOnlyControls.length,
      keyboardOnlyReachableCount: keyboardOnlyControls.filter(control => control.reachable).length,
      controls,
    };
    report.actionReachabilityProbes.push(probe);
    for (const failure of failures) addIssues([{
      kind: 'post-scroll-action-unreachable', subject: failure.selector,
      context: failure.blockingFloat ?? (failure.keyboardOnly ? (failure.keyboardFocusReached ? 'keyboard-only-safe-area' : 'keyboard-focus-failed') : failure.hitTarget ?? 'scroll-padding-safe-area'),
      severity: 1,
      details: {
        label: failure.label, rect: failure.rect, safeArea: failure.safeArea,
        centerWithinScrollPaddingSafeArea: failure.centerWithinScrollPaddingSafeArea,
        hitTestClear: failure.hitTestClear, hitTarget: failure.hitTarget, blockingFloat: failure.blockingFloat,
        keyboardOnly: failure.keyboardOnly, keyboardOnlyReason: failure.keyboardOnlyReason,
        keyboardFocusReached: failure.keyboardFocusReached, activeElement: failure.activeElement,
        clipAncestors: failure.clipAncestors,
      },
    }], { mode, label, width, height });
    return probe;
  };
  const scrollAllToEnd = async () => {
    await page.evaluate(() => {
      for (const selector of ['.calculator-main', '.calculator-attacks-zone', '.calculator-results-zone', '.calculator-tab-list']) {
        for (const element of document.querySelectorAll(selector)) {
          if (['auto', 'scroll'].includes(getComputedStyle(element).overflowY)) element.scrollTop = element.scrollHeight;
        }
      }
    });
    await waitPaint(page);
  };
  const scrollAllToStart = async () => {
    await page.evaluate(() => {
      for (const selector of ['.calculator-main', '.calculator-attacks-zone', '.calculator-results-zone', '.calculator-tab-list']) {
        for (const element of document.querySelectorAll(selector)) {
          if (['auto', 'scroll'].includes(getComputedStyle(element).overflowY)) element.scrollTop = 0;
        }
      }
    });
    await waitPaint(page);
  };
  for (const mode of ['shoot', 'fight']) {
    await setMode(mode);
    for (const [width, height] of REFERENCE_SIZES) await capture(`default-${mode}`, width, height, mode);
    for (const [width, height] of REFERENCE_SCALE_SIZES) {
      await recordMeasurement(`reference-scale-${mode}`, width, height, mode, false, true);
    }
    for (const height of options.sweepHeights) {
      const series = { mode, height, from: options.sweepFrom, to: options.sweepTo, step: options.sweepStep, sampleCount: 0, samples: [] };
      for (let width = options.sweepFrom; width <= options.sweepTo; width += options.sweepStep) {
        const measurement = await recordMeasurement(`sweep-${mode}-${height}`, width, height, mode, false, false, false);
        const sample = {
          width, height, pageOverflowX: measurement.pageOverflowX, pageOverflowY: measurement.pageOverflowY,
          boxes: Object.fromEntries(['.calculator-main', '.calculator-form-stack', '.calculator-results-zone', '.calculator-result-summary', '.calculator-card-heading', '.calculator-profile-columns']
            .map(selector => { const box = measurement.geometry[selector]; return [selector, box ? { left: box.left, right: box.right, width: box.width, scrollWidth: box.scrollWidth, clientWidth: box.clientWidth } : null]; })),
          containers: Object.fromEntries(Object.entries(measurement.geometry).filter(([, box]) => box?.container && box.container !== 'none').map(([selector, box]) => [box.container, { selector, contentWidth: box.containerContentWidth, contentWidthMethod: box.containerContentWidthMethod, display: box.display }])),
          scrollReachability: measurement.scrollReachability,
          issueCount: measurement.issues.length,
        };
        series.samples.push(sample);
        series.sampleCount += 1;
      }
      const containerNames = [...new Set(series.samples.flatMap(sample => Object.keys(sample.containers)))];
      series.containerThresholdCoverage = Object.fromEntries(containerNames.map(name => [name, [...new Set([FIT_CONTRACT_THRESHOLD, ...NAMED_CONTAINER_THRESHOLDS])].map(threshold => {
        const candidates = series.samples.map(sample => ({ actualContentWidth: sample.containers[name]?.contentWidth, viewportWidth: sample.width, height: sample.height }))
          .filter(sample => Number.isFinite(sample.actualContentWidth));
        const below = candidates.filter(sample => sample.actualContentWidth <= threshold).sort((a, b) => b.actualContentWidth - a.actualContentWidth)[0] ?? null;
        const above = candidates.filter(sample => sample.actualContentWidth >= threshold).sort((a, b) => a.actualContentWidth - b.actualContentWidth)[0] ?? null;
        return { threshold, below, at: below?.actualContentWidth === threshold ? below : null, above };
      })]));
      series.containerThresholdNeighbors = [];
      series.containerThresholdNeighborMeasurementCount = 0;
      const getContainerMeasurement = (measurement, name, width) => {
        const box = Object.values(measurement.geometry).find(candidate => candidate?.container === name && candidate.display !== 'contents');
        return box ? { viewportWidth: width, height, actualContentWidth: box.containerContentWidth, contentWidthMethod: box.containerContentWidthMethod } : null;
      };
      for (const name of containerNames) {
        const thresholds = report.matrix.containerQueryThresholds[name] ?? CONTAINER_QUERY_THRESHOLDS[name] ?? [];
        const candidates = series.samples.map(sample => ({
          viewportWidth: sample.width, height: sample.height, actualContentWidth: sample.containers[name]?.contentWidth, display: sample.containers[name]?.display,
        })).filter(sample => Number.isFinite(sample.actualContentWidth) && sample.display !== 'contents').sort((a, b) => a.viewportWidth - b.viewportWidth);
        for (const threshold of thresholds) {
          let bracket = null;
          for (let index = 1; index < candidates.length; index += 1) {
            const below = candidates[index - 1], above = candidates[index];
            if (below && above && below.actualContentWidth < threshold && above.actualContentWidth >= threshold) {
              bracket = { below, above };
              break;
            }
          }
          const measurement = { container: name, threshold, status: bracket ? 'measured' : 'no-sweep-bracket', below: null, at: null, above: null, searchSamples: 0 };
          if (bracket) {
            let below = bracket.below, above = bracket.above;
            while (above.viewportWidth - below.viewportWidth > 1) {
              const width = Math.floor((below.viewportWidth + above.viewportWidth) / 2);
              const sample = await recordMeasurement(`container-neighbor-${mode}-${name}-${threshold}`, width, height, mode, false, false, false);
              series.containerThresholdNeighborMeasurementCount += 1;
              measurement.searchSamples += 1;
              const current = getContainerMeasurement(sample, name, width);
              if (!current) {
                measurement.status = 'container-not-measurable-in-bracket';
                break;
              }
              if (current.actualContentWidth < threshold) below = current;
              else above = current;
            }
            const observed = [below, above];
            measurement.below = observed.filter(sample => sample.actualContentWidth < threshold).sort((a, b) => b.actualContentWidth - a.actualContentWidth)[0] ?? null;
            measurement.at = observed.find(sample => sample.actualContentWidth === threshold) ?? null;
            measurement.above = observed.filter(sample => sample.actualContentWidth > threshold).sort((a, b) => a.actualContentWidth - b.actualContentWidth)[0] ?? null;
          }
          series.containerThresholdNeighbors.push(measurement);
        }
      }
      report.sweeps.push(series);
      await resizeOnly(`sweep-reset-${mode}`, 1280, 900, mode);
    }

    for (const path of STRUCTURAL_RESIZE_PATHS) {
      await resizeOnly(`structural-resize-reset-${mode}`, 1280, 900, mode);
      const sequence = { mode, id: path.id, height: 900, widths: path.widths, transitions: [] };
      let fromWidth = 1280;
      for (const width of path.widths) {
        const measurement = await resizeOnly(`structural-resize-${mode}-${path.id}`, width, 900, mode);
        const state = await page.evaluate(readProbe);
        sequence.transitions.push({
          fromWidth, toWidth: width,
          geometry: Object.fromEntries(['.calculator-layout', '.calculator-main', '.calculator-attacks-zone', '.calculator-results-zone']
            .map(selector => { const box = measurement.geometry[selector]; return [selector, box ? { left: box.left, right: box.right, width: box.width, display: box.display, columns: box.columns, scrollWidth: box.scrollWidth, clientWidth: box.clientWidth } : null]; })),
          stateIdentity: state.stateIdentity, controlCount: state.controlCount, requestCount: state.requestCount,
        });
        fromWidth = width;
      }
      report.structuralResizeSequences.push(sequence);
    }

    // Stable UI-driven two-section, repeated-use, and expanded-results fixture.
    await page.getByRole('button', { name: 'Duplicate', exact: true }).first().click();
    await page.getByRole('button', { name: 'Duplicate', exact: true }).first().click();
    const repeatUses = page.locator(`#${mode === 'shoot' ? 'shoot-attack' : 'fight'}-3-use-count`);
    await repeatUses.fill('2');
    await repeatUses.press('Tab');
    await page.locator('.calculator-section-enabled').nth(1).click();
    await waitReady(page);
    await probeFitContainer(mode);
    const details = page.locator('.calculator-intermediate-results').first();
    if (await details.count()) await details.evaluate(element => { element.open = true; });
    for (const [width, height] of STRESS_SIZES) {
      await capture(`expanded-multiple-${mode}`, width, height, mode);
      await scrollAllToEnd();
      await capture(`expanded-bottom-${mode}`, width, height, mode);
      await scrollAllToStart();
    }
    await resizeOnly(`fixture-reset-${mode}`, 1280, 900, mode);
    const deleteButton = page.locator('.calculator-delete-section').last();
    await deleteButton.click();
    const confirm = page.getByRole('button', { name: 'Confirm', exact: true });
    if (await confirm.count()) await confirm.click();
    await waitReady(page);
  }

  // Stress many-tab containment and the existing compact Tabs/Dice panels.
  for (let i = 1; i < 12; i += 1) await page.getByRole('button', { name: 'Add calculator tab', exact: true }).click();
  await waitReady(page);
  await page.getByRole('tab', { selected: true }).click({ button: 'right' });
  await capture('tab-context-menu', 1280, 900, 'fight');
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
  await page.getByRole('textbox', { name: 'Tab name', exact: true }).fill('A deliberately long calculator title to audit wrapping and close-button access');
  await capture('tab-rename-editing', 1280, 900, 'fight');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  for (const [width, height] of TAB_STRESS_SIZES) {
    await capture('many-tabs-long-name', width, height, 'fight');
    if (width <= 900) {
      await page.getByRole('button', { name: 'Tabs', exact: true }).click();
      await capture('tabs-open', width, height, 'fight');
      if (width === 480) {
        await page.locator('.calculator-tab-list').evaluate(element => { element.scrollTop = element.scrollHeight; });
        await waitPaint(page);
        await capture('tabs-open-bottom', width, height, 'fight');
        await page.locator('.calculator-tab-list').evaluate(element => { element.scrollTop = 0; });
      }
      await page.getByRole('button', { name: 'Tabs', exact: true }).click();
      await page.getByRole('button', { name: 'Dice Probability', exact: true }).click();
      await capture('dice-open', width, height, 'fight');
      await page.getByRole('button', { name: 'Dice Probability', exact: true }).click();
    }
  }

  // Popups are exercised near both ordinary and constrained edges. Popup vs
  // underlying form overlap is intentionally allowed; popup clipping and fixed
  // control hit-testing remain measured.
  for (const [width, height] of RULE_MENU_SIZES) {
    await dismissTransientPopups();
    await resizeOnly(`rule-menu-setup-${width}`, width, height, 'fight');
    await page.locator('.calculator-rule-trigger').first().click();
    await page.locator('.calculator-rule-menu').waitFor({ state: 'visible' });
    await capture('rules-open', width, height, 'fight');
    await dismissTransientPopups();
  }
  await dismissTransientPopups();
  await resizeOnly('rule-menu-setup-bottom', 480, 360, 'fight');
  const lastRuleTrigger = page.locator('.calculator-rule-trigger').last();
  await lastRuleTrigger.scrollIntoViewIfNeeded();
  await lastRuleTrigger.click();
  await page.locator('.calculator-rule-menu').waitFor({ state: 'visible' });
  await capture('rules-open-bottom', 480, 360, 'fight');
  await dismissTransientPopups();

  if (options.supplemental) {
    // Numeric and profile menus, reroll menu, and empty profile search exercise
    // existing UI in the browser preview; no saved profile is fabricated.
    for (const [edge, width, height, position] of [['top', 1280, 900, 'first'], ['bottom', 480, 360, 'last']]) {
      await dismissTransientPopups();
      await resizeOnly(`numeric-menu-setup-${edge}`, width, height, 'fight');
      const valueInputs = page.locator('.calculator-value-combobox > input:enabled');
      const valueInput = position === 'first' ? valueInputs.first() : valueInputs.last();
      await valueInput.scrollIntoViewIfNeeded();
      await valueInput.click();
      await page.locator('.calculator-value-menu').waitFor({ state: 'visible' });
      await capture(`numeric-menu-${edge}`, width, height, 'fight');
      await dismissTransientPopups();
    }
    await dismissTransientPopups();
    await resizeOnly('profile-menu-setup-top', 1280, 900, 'fight');
    const profileInputs = page.locator('.calculator-profile-combobox > input');
    const topProfile = profileInputs.first();
    await topProfile.click();
    await page.locator('.calculator-profile-menu').waitFor({ state: 'visible' });
    await capture('profile-menu-top', 1280, 900, 'fight');
    await dismissTransientPopups();
    const bottomProfile = profileInputs.last();
    await dismissTransientPopups();
    await resizeOnly('profile-menu-setup-bottom', 480, 360, 'fight');
    await bottomProfile.scrollIntoViewIfNeeded();
    await bottomProfile.click();
    await page.locator('.calculator-profile-menu').waitFor({ state: 'visible' });
    await capture('profile-menu-bottom', 480, 360, 'fight');
    await dismissTransientPopups();
    await resizeOnly('profile-search-setup', 1280, 900, 'fight');
    const profileInput = page.locator('.calculator-profile-combobox > input').first();
    await profileInput.fill('No matching audit profile');
    await capture('profile-search-empty', 1280, 900, 'fight');
    await dismissTransientPopups();
    const rerolls = page.locator('.calculator-reroll-trigger:not(.calculator-rule-trigger)');
    if (await rerolls.count()) {
      for (const [edge, width, height, position] of [['top', 1280, 900, 'first'], ['bottom', 480, 360, 'last']]) {
        await dismissTransientPopups();
        await resizeOnly(`reroll-menu-setup-${edge}`, width, height, 'fight');
        const reroll = position === 'first' ? rerolls.first() : rerolls.last();
        await reroll.scrollIntoViewIfNeeded();
        await reroll.click();
        await page.locator('.calculator-reroll-menu').waitFor({ state: 'visible' });
        await capture(`reroll-menu-${edge}`, width, height, 'fight');
        await dismissTransientPopups();
        await page.locator('.calculator-reroll-menu').waitFor({ state: 'hidden' });
      }
    }
    await resizeOnly('keyboard-focus-setup', 1280, 900, 'fight');
    await page.mouse.move(1, 1);
    await page.keyboard.press('Tab');
    await page.locator(':focus-visible').first().waitFor({ state: 'visible' });
    await capture('keyboard-focus', 1280, 900, 'fight');
    const tooltipTarget = page.locator('.calculator-rule-trigger').first();
    await tooltipTarget.hover();
    await page.getByRole('tooltip').waitFor({ state: 'visible' });
    await capture('hover-tooltip', 1280, 900, 'fight');

    await dismissTransientPopups();
    await resizeOnly('settings-setup-desktop', 1280, 900, 'fight');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('dialog', { name: 'Settings' }).waitFor({ state: 'visible' });
    await capture('settings-dark-desktop', 1280, 900, 'fight');
    await capture('settings-dark-phone', 390, 844, 'fight');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await dismissTransientPopups();
    await resizeOnly('theme-light-setup', 1280, 900, 'fight');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
    await settingsDialog.waitFor({ state: 'visible' });
    const originalTheme = await selectedThemeName(settingsDialog);
    const lightButton = settingsDialog.getByRole('button', { name: 'Light', exact: true });
    await lightButton.waitFor({ state: 'visible' });
    await lightButton.click();
    await page.waitForFunction(() => [...document.querySelectorAll('.settings-theme-option')].some(button => button.querySelector('strong')?.textContent?.trim() === 'Light' && button.getAttribute('aria-pressed') === 'true'));
    if (await lightButton.getAttribute('aria-pressed') !== 'true') throw new Error('Supplemental Light-theme check failed: Light is not selected in Settings.');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await capture('theme-light-desktop', 1280, 900, 'fight');
    await capture('theme-light-phone', 390, 844, 'fight');
    if (originalTheme) await setThemePreference(originalTheme);
    await resizeOnly('help-setup-phone', 390, 844, 'fight');
    await page.getByRole('button', { name: 'Help', exact: true }).click();
    await page.getByRole('dialog').waitFor({ state: 'visible' });
    await capture('help-open-phone', 390, 844, 'fight');
    await page.keyboard.press('Escape');
    await page.locator('.guided-help-dialog').waitFor({ state: 'hidden' });

    // Probe each actionable calculator control after explicitly centering it.
    // These are supplemental reachability measurements, not a reason to hide
    // or waive any obstruction found in the ordinary viewport sweep.
    for (const mode of ['shoot', 'fight']) {
      await setMode(mode);
      for (const [width, height] of [[480, 360], [390, 844], [320, 568]]) {
        await probeActionReachability(`centered-action-controls-${mode}`, width, height, mode);
      }
    }

    const touchContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    try {
      await touchContext.addInitScript(installAuditProbe);
      const touchPage = await touchContext.newPage();
      touchPage.setDefaultTimeout(15_000);
      touchPage.on('pageerror', error => boundedPush(report.pageErrors, error.message));
      await touchPage.goto(pageUrl.href, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await touchPage.emulateMedia({ reducedMotion: 'reduce' });
      await waitReady(touchPage);
      const currentMode = (await touchPage.locator('.calculator-mode-toggle .calculator-pill-toggle').getAttribute('aria-label'))?.toLowerCase();
      if (currentMode !== 'fight') {
        await touchPage.getByRole('button', { name: currentMode === 'shoot' ? 'Shoot' : 'Fight', exact: true }).click();
        await waitReady(touchPage);
      }
      const touchEnvironment = await touchPage.evaluate(() => ({
        width: innerWidth, height: innerHeight, devicePixelRatio,
        maxTouchPoints: navigator.maxTouchPoints, hasTouchEvent: 'ontouchstart' in window,
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      }));
      report.supplementalEnvironment = { touchDpr2ReducedMotion: touchEnvironment };
      if (touchEnvironment.devicePixelRatio !== 2 || touchEnvironment.maxTouchPoints < 1 || !touchEnvironment.hasTouchEvent || !touchEnvironment.reducedMotion) {
        throw new Error(`Supplemental touch/reduced-motion environment was not applied as requested: ${JSON.stringify(touchEnvironment)}`);
      }
      await waitPaint(touchPage);
      const touchMeasurement = await touchPage.evaluate(measurePage, { mode: 'fight', label: 'touch-dpr2-reduced-motion' });
      report.measurements.push({
        label: 'touch-dpr2-reduced-motion', mode: 'fight', modeLabels: touchMeasurement.modeLabels, width: touchEnvironment.width, height: touchEnvironment.height,
        pageOverflowX: touchMeasurement.pageOverflowX, pageOverflowY: touchMeasurement.pageOverflowY,
        geometry: touchMeasurement.geometry, scaleMetrics: touchMeasurement.scaleMetrics, primaryRows: touchMeasurement.primaryRows,
        scrollReachability: touchMeasurement.scrollReachability, issueCount: touchMeasurement.issues.length,
      });
      if (touchMeasurement.scrollReachability.length) report.scrollReachability.push({ label: 'touch-dpr2-reduced-motion', mode: 'fight', width: touchEnvironment.width, height: touchEnvironment.height, containers: touchMeasurement.scrollReachability });
      addIssues(touchMeasurement.issues, { mode: 'fight', label: 'touch-dpr2-reduced-motion', width: touchEnvironment.width, height: touchEnvironment.height });
      const touchScreenshot = 'screenshots/touch-dpr2-reduced-motion-390x844.png';
      await touchPage.screenshot({ path: join(outputDir, touchScreenshot), animations: 'disabled' });
      report.screenshots.push(touchScreenshot);
    } finally {
      await touchContext.close();
    }
  }

  if (options.supplemental || options.rulePresentations) await probeRulePresentations();
  if (options.lethalRuleProbe) await probeLethalRule();
  report.referenceScaleComparisons = compareReferenceScaleMetrics(report.measurements);

  await page.evaluate(() => {
    const audit = window.__calculatorUiAudit;
    return { workerRequests: audit?.workerRequests ?? [], calculationStates: audit?.calcStates ?? [], userEvents: audit?.userEvents ?? [] };
  }).then(probes => {
    report.requestStateProbes.workerRequests = probes.workerRequests.slice(0, MAX_PROBE_EVENTS);
    report.requestStateProbes.calculationStates = probes.calculationStates.slice(0, MAX_PROBE_EVENTS);
    report.requestStateProbes.userEvents = probes.userEvents.slice(0, MAX_PROBE_EVENTS);
  });
  report.requestStateProbes.requestCount = report.requestStateProbes.workerRequests.length;
  report.requestStateProbes.finalState = await page.evaluate(readProbe);
  report.environment.finalViewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio }));

} catch (error) {
  runError = error instanceof Error ? error : new Error(String(error));
  report.failure = runError.stack ?? runError.message;
} finally {
  await browser?.close().catch(() => {});
  await terminateOwnedServer(serverChild).catch(() => {});
  report.finishedAt = new Date().toISOString();
  report.sweepSampleCount = report.sweeps.reduce((total, series) => total + series.sampleCount, 0);
  report.containerThresholdNeighborSampleCount = report.sweeps.reduce((total, series) => total + (series.containerThresholdNeighborMeasurementCount ?? 0), 0);
  for (const message of report.pageErrors) addIssues([{ kind: 'page-error', subject: String(message).slice(0, 180), context: '', severity: 1, details: { message } }], { mode: 'unknown', label: 'runtime', width: 0, height: 0 });
  const issueList = [...issueGroups.values()].sort((a, b) => a.signature.localeCompare(b.signature));
  let comparison;
  try { comparison = buildComparison(issueList, options.baselineIssues); }
  catch (error) { runError ??= error instanceof Error ? error : new Error(String(error)); report.failure ??= runError.stack ?? runError.message; comparison = { status: 'baseline-error', error: String(error), unexpected: [], severityRegressions: [] }; }
  const issueReport = {
    version: 1, phase: options.phase, generatedAt: report.finishedAt,
    baselineComparison: comparison,
    issues: issueList,
    knownAuditDefects: AUDIT_DEFECTS.map(defect => ({ ...defect, observedSignatures: issueList.filter(item => {
      const text = `${item.kind} ${item.subject} ${item.context}`.toLowerCase();
      if (defect.id === 'F1') return /result-summary|health-columns|distribution-table|ancestor-clipping/.test(text);
      if (defect.id === 'F2') return /fixed-control-obstruction|last-item-obstructed/.test(text);
      if (defect.id === 'F3') return /card-heading|target-options-row|primary-stat|section-actions|internal-horizontal-overflow/.test(text);
      return /tab/.test(text) && /clipping|overflow|overlap/.test(text);
    }).map(item => item.signature) })),
    probeRegressions: { requestsDuringResize: report.requestStateProbes.requestOnResize, identityChangesDuringResize: report.requestStateProbes.stateIdentityChangedOnResize },
    note: 'No production hooks were added. Pixel-diff review remains a human task; intentional ellipsis and popup-over-content overlap are not automatically treated as defects.',
  };
  report.issueSummary = { issueGroups: issueList.length, observations: issueList.reduce((sum, item) => sum + item.count, 0), unexpected: comparison.unexpected?.length ?? 0, severityRegressions: comparison.severityRegressions?.length ?? 0, comparisonStatus: comparison.status };
  report.outputFiles = report.screenshots;
  try {
    if (outputCreated && existsSync(outputDir)) {
      writeFileSync(join(outputDir, 'issue-report.json'), JSON.stringify(issueReport, null, 2));
      writeFileSync(join(outputDir, 'report.json'), JSON.stringify(report, null, 2));
      const outputManifest = [];
      const walk = directory => {
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
          const path = join(directory, entry.name);
          if (entry.isDirectory()) walk(path);
          else if (entry.name !== 'manifest.json') outputManifest.push({ path: relative(outputDir, path).replaceAll('\\', '/'), bytes: statSync(path).size, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') });
        }
      };
      walk(outputDir);
      writeFileSync(join(outputDir, 'manifest.json'), JSON.stringify({ version: 1, phase: options.phase, generatedAt: report.finishedAt, outputDirectory: outputDir, source: report.source, sourceManifest: report.sourceManifest ?? [], files: outputManifest }, null, 2));
    }
  } catch (error) {
    runError ??= error instanceof Error ? error : new Error(String(error));
    console.error(`Could not finish evidence report: ${runError.message}`);
  }
  console.log(JSON.stringify({
    phase: options.phase, outputDirectory: outputDir, screenshots: report.screenshots.length,
    sweepSamples: report.sweepSampleCount, containerThresholdNeighborSamples: report.containerThresholdNeighborSampleCount,
    containerFitProbes: report.containerFitProbes.map(item => ({ mode: item.mode, threshold: item.threshold, below: item.below, above: item.above, fitAt1903: item.fitAt1903 })),
    focusedInputResizeProbes: report.focusedInputResizeProbes.length, referenceScaleComparisons: report.referenceScaleComparisons.length,
    cssomContainerQueries: report.cssomContainerQueries?.queries.length ?? 0, fitQueryDetectedInCssom: report.cssomContainerQueries?.knownContracts?.[0]?.detectedInCssom ?? false,
    rulePresentationProbes: report.rulePresentationProbes.length, structuralResizeSequences: report.structuralResizeSequences.length,
    lethalRuleProbe: report.lethalRuleProbe?.modes.map(item => ({ mode: item.mode, role: item.role, thresholds: item.thresholds.length, captures: item.captures.length, restored: item.restoration?.restored ?? false })) ?? [],
    issueGroups: issueList.length, issueSummary: report.issueSummary, failure: report.failure,
  }, null, 2));
}

if (runError) {
  console.error(runError.stack ?? runError.message);
  process.exitCode = 1;
} else if (options.baselineIssues.length > 0 && report.issueSummary && (report.issueSummary.unexpected > 0 || report.issueSummary.severityRegressions > 0)) {
  process.exitCode = 1;
}
