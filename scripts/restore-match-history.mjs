import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hash = value => createHash('sha256').update(value).digest('hex');
const fail = message => { throw new Error(message); };
const qi = name => `"${name.replaceAll('"', '""')}"`;
function requireCheck(condition, message) { if (!condition) fail(message); }
function readRows(db, table) {
  const keys = db.prepare(`PRAGMA table_info(${qi(table)})`).all().filter(row => row.pk > 0).sort((a,b) => a.pk-b.pk).map(row => qi(row.name));
  return db.prepare(`SELECT * FROM ${qi(table)}${keys.length ? ` ORDER BY ${keys.join(',')}` : ''}`).all().map(row => ({...row}));
}
function loadPayload(root) {
  const report = JSON.parse(fs.readFileSync(path.join(root,'data/match-history/export-report.json'),'utf8'));
  requireCheck(report.format === 'kill-team-history-dataset-v1' && report.notesRemaining === 0, 'Unrecognized or unsanitized export report.');
  const buffers = {};
  for (const name of ['match-history.sql','match-history.json']) {
    const bytes = fs.readFileSync(path.join(root,'data/match-history',name));
    requireCheck(bytes.length === report.files[name]?.bytes && hash(bytes) === report.files[name]?.sha256, `Checksum/size mismatch: ${name}. Do not restore edited/corrupt data.`);
    buffers[name] = bytes;
  }
  const structured = JSON.parse(buffers['match-history.json'].toString('utf8'));
  requireCheck(structured.format === 'kill-team-match-history-sanitized-v1', 'Unsupported structured history format.');
  return { report, structured, sql:buffers['match-history.sql'].toString('utf8'), root };
}
function validateDatabase(db, payload) {
  requireCheck(isDeepStrictEqual(db.prepare('PRAGMA integrity_check').all().map(row => row.integrity_check), ['ok']), 'SQLite integrity check failed.');
  requireCheck(db.prepare('PRAGMA foreign_key_check').all().length === 0, 'Foreign-key violations in restored history.');
  const schema = db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name").all().map(row => ({...row}));
  requireCheck(hash(JSON.stringify(schema)) === payload.report.schemaSha256, 'Schema/triggers differ from the reviewed export.');
  requireCheck(Object.keys(payload.structured.tables).sort().join(',') === 'lookup_aliases,lookup_values,match_sources,matches,seed_batches', 'Unexpected history table set.');
  for (const [table, rows] of Object.entries(payload.structured.tables)) {
    requireCheck(isDeepStrictEqual(readRows(db,table),rows), `SQL/JSON data mismatch in ${table}.`);
  }
  for (const [table, count] of Object.entries(payload.report.tableCounts)) {
    requireCheck(db.prepare(`SELECT count(*) AS n FROM ${qi(table)}`).get().n === count, `Unexpected row count in ${table}.`);
  }
  for (const table of ['calculator_workspace','calculator_pins','calculator_recent','calculator_weapons','calculator_targets','calculator_workspace_recovery']) {
    requireCheck(db.prepare(`SELECT count(*) AS n FROM ${qi(table)}`).get().n === 0, 'Unexpected calculator data in a match-history-only export.');
  }
  const matchCount = db.prepare('SELECT count(*) AS n FROM matches').get().n;
  const notesRemaining = db.prepare("SELECT count(*) AS n FROM matches WHERE notes <> ''").get().n;
  requireCheck(matchCount === payload.report.matchCount && notesRemaining === 0, 'Match count or note-removal check failed.');
  const ledger = readRows(db,'_sqlx_migrations');
  requireCheck(ledger.length === payload.report.migrationChecksumsVerified, 'Unexpected migration ledger length.');
  const migrationRoot = path.join(payload.root,'src-tauri/migrations');
  const migrationFiles = fs.readdirSync(migrationRoot).filter(file => /^\d+_.*\.sql$/.test(file));
  for (const row of ledger) {
    const file = migrationFiles.find(name => Number(name.split('_')[0]) === row.version);
    requireCheck(file && row.success === 1, 'Missing or unsuccessful applied migration.');
    const checksum = createHash('sha384').update(fs.readFileSync(path.join(migrationRoot,file))).digest('hex');
    requireCheck(checksum === Buffer.from(row.checksum).toString('hex'), `Applied migration checksum mismatch: ${row.version}. Do not edit old migrations.`);
  }
  return { matchCount, notesRemaining, integrity:'ok', foreignKeyViolations:0, migrationChecksumsVerified:ledger.length };
}
export function verifyHistory(root = packageRoot) {
  const payload = loadPayload(root), db = new DatabaseSync(':memory:');
  try { db.exec(payload.sql); return { mode:'in-memory-verification', ...validateDatabase(db,payload) }; }
  finally { db.close(); }
}
const fold = value => process.platform === 'win32' ? value.toLowerCase() : value;
function within(parent, child) {
  const relative = path.relative(fold(parent),fold(child));
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}
export function restoreHistory(outputDirectory, root = packageRoot) {
  requireCheck(typeof outputDirectory === 'string' && outputDirectory.trim().length > 0, 'Supply --output-dir NEW-DIRECTORY.');
  const requested = path.resolve(outputDirectory);
  const parent = fs.realpathSync(path.dirname(requested));
  const output = path.join(parent,path.basename(requested));
  requireCheck(fold(output) === fold(requested), 'Symlink/junction output parents are not supported. Choose a direct filesystem path.');
  const realRoot = fs.realpathSync(root);
  requireCheck(!within(realRoot,output) && !within(output,realRoot), 'Choose a fresh output directory outside this project folder.');
  for (const protectedRoot of [process.env.APPDATA,process.env.LOCALAPPDATA].filter(Boolean)) {
    if (fs.existsSync(protectedRoot)) requireCheck(!within(fs.realpathSync(protectedRoot),output), 'Never restore directly into application data. Use an external staging directory.');
  }
  requireCheck(!fs.existsSync(output), 'Output directory already exists. Nothing was overwritten. Choose a new directory.');
  const payload = loadPayload(realRoot);
  // Verify in memory before creating any persistent output.
  verifyHistory(realRoot);
  fs.mkdirSync(output);
  const file = path.join(output,'kill-team.db');
  let db;
  try {
    fs.closeSync(fs.openSync(file,'wx'));
    db = new DatabaseSync(file);
    db.exec(payload.sql);
    const checks = validateDatabase(db,payload);
    db.close(); db = undefined;
    const result = { mode:'fresh-database-restore',database:file,...checks };
    fs.writeFileSync(path.join(output,'RESTORE-VERIFIED.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
    return result;
  } catch (error) {
    try { db?.close(); } catch {}
    fs.writeFileSync(path.join(output,'RESTORE-FAILED.txt'),'Do not use this partial output. No existing database was changed. Investigate and retry with a new directory.\n',{flag:'wx'});
    throw error;
  }
}
function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log('Node 24+: node scripts/restore-match-history.mjs --verify-only\nNode 24+: node scripts/restore-match-history.mjs --output-dir NEW-DIRECTORY\nCreates a fresh external kill-team.db only. Never overwrites or automatically installs into application data.');
    return;
  }
  if (args.length === 1 && args[0] === '--verify-only') { console.log(JSON.stringify(verifyHistory(),null,2)); return; }
  if (args.length === 2 && args[0] === '--output-dir') { console.log(JSON.stringify(restoreHistory(args[1]),null,2)); return; }
  fail('Use --help, --verify-only, or --output-dir NEW-DIRECTORY. No automatic application-data restore is supported.');
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error instanceof Error ? error.message : 'Restore failed.'); process.exitCode = 1; }
}
