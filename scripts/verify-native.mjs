import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (args.some(arg => !['--headed', '--dry-run', '--help'].includes(arg))) throw new Error('Usage: node scripts/verify-native.mjs --headed | --dry-run | --help');
if (args.includes('--help')) {
  console.log('Visible Windows release smoke checks with reversible QA-profile isolation.\nUsage: node scripts/verify-native.mjs --dry-run | --headed\n--headed launches real windows; use computer_use when acting through an AI harness. No build is performed. Existing QA applications must be closed. Logs/journal are written to a new docs/verification directory; disposable QA data is retained separately.');
  process.exit(0);
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (args.includes('--dry-run')) {
  console.log(JSON.stringify({ visibleWindows: true, variants: ['dashboard', 'standalone'], qaIdentifiers: ['com.georg.killteam-match-history.rewrite-test', 'com.georg.killteam-calculator.rewrite-test'], changesProductionData: false, mutatesFilesInDryRun: false, nativeSmoke: 'not-run' }, null, 2));
  process.exit(0);
}
if (!args.includes('--headed')) throw new Error('This smoke check launches visible native windows; run with --headed through computer_use.');
if (process.platform !== 'win32' || !process.env.APPDATA) throw new Error('Native project verification requires Windows and APPDATA.');
const run = randomUUID();
const evidenceRoot = path.join(root, 'docs', 'verification');
fs.mkdirSync(evidenceRoot, { recursive: true });
const output = path.join(evidenceRoot, `native-smoke-${run}`);
fs.mkdirSync(output, { recursive: false });
const namespaces = ['com.georg.killteam-match-history.rewrite-test', 'com.georg.killteam-calculator.rewrite-test'];
const profiles = namespaces.map(namespace => {
  const original = path.join(process.env.APPDATA, namespace);
  return { namespace, original, backup: `${original}.project-backup-${run}`, existed: fs.existsSync(original), touched: false, restored: false };
});
function fingerprint(directory) {
  const records = [];
  function visit(relative = '') {
    const absolute = path.join(directory, relative);
    const stat = fs.lstatSync(absolute);
    if (stat.isSymbolicLink()) throw Error(`Unexpected QA profile link: ${absolute}`);
    if (stat.isDirectory()) for (const name of fs.readdirSync(absolute).sort()) visit(path.join(relative, name));
    else if (stat.isFile()) records.push({ path: relative.split(path.sep).join('/'), bytes: stat.size, sha256: createHash('sha256').update(fs.readFileSync(absolute)).digest('hex') });
  }
  if (fs.existsSync(directory)) visit();
  return records;
}
const journal = { startedAt: new Date().toISOString(), run, profiles, variants: [], restorationErrors: [] };
const save = () => fs.writeFileSync(path.join(output, 'profile-safety-journal.json'), JSON.stringify(journal, null, 2));
let failure = false;
save();
try {
  // Refuse to replace a running QA instance's namespace. No processes are killed.
  const query = spawnSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'kill-team-*.exe' -and $_.CommandLine -like '*--engine-test-profile*' } | Select-Object -ExpandProperty ProcessId"], { encoding: 'utf8', windowsHide: true });
  if (query.status !== 0 || query.stdout.trim()) throw Error(`Existing QA process or process-query error; close it first. ${query.stdout} ${query.stderr}`);
  for (const profile of profiles) {
    profile.before = fingerprint(profile.original);
    save();
    if (profile.existed) {
      if (fs.existsSync(profile.backup)) throw new Error(`Refusing to overwrite QA backup: ${profile.backup}`);
      fs.renameSync(profile.original, profile.backup);
      profile.movedAside = true;
      profile.touched = true;
      save();
    }
    fs.mkdirSync(profile.original, { recursive: false });
    profile.touched = true;
    save();
  }
  save();
  for (const variant of ['dashboard', 'standalone']) {
    const destination = path.join(output, variant);
    const result = spawnSync(process.execPath, ['scripts/check-calculator-native-smoke.mjs', '--variant', variant, '--output-dir', destination], { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    fs.writeFileSync(path.join(output, `${variant}.log`), `${result.stdout ?? ''}\n${result.stderr ?? ''}`);
    const reportPath = path.join(destination, 'native-smoke-report.json');
    const report = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, 'utf8')) : null;
    const processesStopped = Array.isArray(report?.processes) && report.processes.length > 0 && report.processes.every(process => process.processStopped === true);
    journal.variants.push({ variant, exitCode: result.status, error: result.error?.message, processesStopped, failure: report?.failure, checks: report?.checks });
    save();
    if (result.status !== 0) failure = true;
    if (!processesStopped) throw Error(`Owned native process cleanup not verified for ${variant}; inspect report before touching QA profiles.`);
  }
} catch (error) {
  failure = true;
  journal.failure = String(error);
} finally {
  const query = spawnSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'kill-team-*.exe' -and $_.CommandLine -like '*--engine-test-profile*' } | Select-Object -ExpandProperty ProcessId"], { encoding: 'utf8', windowsHide: true });
  if (query.status !== 0 || query.stdout.trim()) {
    failure = true;
    journal.restorationErrors.push(`QA process still running or query failed. Original profile backups retained: ${query.stdout} ${query.stderr}`);
  } else {
    for (const profile of profiles) {
      try {
        if (profile.touched) {
          // Retain this run's disposable QA data as isolated evidence rather
          // than destroying it or ever writing into the original profile.
          if (fs.existsSync(profile.original)) {
            // Keep the rename on the APPDATA volume: the source checkout may
            // be on another drive, where rename would fail with EXDEV.
            profile.retainedQaData = `${profile.original}.project-run-${run}`;
            if (fs.existsSync(profile.retainedQaData)) throw new Error(`Refusing to overwrite retained QA evidence: ${profile.retainedQaData}`);
            fs.renameSync(profile.original, profile.retainedQaData);
          }
          if (profile.movedAside) fs.renameSync(profile.backup, profile.original);
          profile.after = fingerprint(profile.original);
          profile.restored = JSON.stringify(profile.before) === JSON.stringify(profile.after);
          if (!profile.restored) throw Error(`Restored QA fingerprint mismatch: ${profile.namespace}`);
        }
      } catch (error) { failure = true; journal.restorationErrors.push(String(error)); }
    }
  }
  journal.finishedAt = new Date().toISOString();
  save();
}
console.log(JSON.stringify({ output, variants: journal.variants, profiles: profiles.map(({ namespace, restored }) => ({ namespace, restored })), restorationErrors: journal.restorationErrors, failure: journal.failure }, null, 2));
process.exitCode = failure ? 1 : 0;
