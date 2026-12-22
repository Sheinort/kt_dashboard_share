import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { verifyHistory, restoreHistory } from './restore-match-history.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function fixture(run) {
  // Windows OS temp is inside LOCALAPPDATA and is intentionally blocked by the restore guard.
  // Use a fresh sibling instead; never weaken application-data protection for a test.
  const temporary=fs.mkdtempSync(path.join(path.dirname(root),'.kill-team-sanitized-restore-test-'));
  const copy=path.join(temporary,'repo'); fs.mkdirSync(copy);
  fs.cpSync(path.join(root,'data/match-history'),path.join(copy,'data/match-history'),{recursive:true});
  fs.mkdirSync(path.join(copy,'src-tauri'),{recursive:true});
  fs.cpSync(path.join(root,'src-tauri/migrations'),path.join(copy,'src-tauri/migrations'),{recursive:true});
  try { return run({temporary,copy}); }
  finally { fs.rmSync(temporary,{recursive:true,force:true}); }
}
test('sanitized SQL and JSON agree, all notes are blank, ledger/schema are valid',()=> {
  const result=verifyHistory();
  assert.equal(result.notesRemaining,0); assert.equal(result.integrity,'ok');
  assert.equal(result.matchCount,JSON.parse(fs.readFileSync(path.join(root,'data/match-history/export-report.json'))).matchCount);
});
test('fresh restore succeeds outside the repo and a second call cannot overwrite it',()=>fixture(({temporary,copy})=> {
  const output=path.join(temporary,'restored');
  const result=restoreHistory(output,copy);
  assert.equal(result.notesRemaining,0); assert(fs.existsSync(result.database));
  const before=hash(fs.readFileSync(result.database));
  assert.throws(()=>restoreHistory(output,copy),/already exists/);
  assert.equal(hash(fs.readFileSync(result.database)),before);
}));
test('existing directory and unrelated user files remain untouched',()=>fixture(({temporary,copy})=> {
  const output=path.join(temporary,'existing'); fs.mkdirSync(output); fs.writeFileSync(path.join(output,'keep.txt'),'preserve');
  assert.throws(()=>restoreHistory(output,copy),/already exists/);
  assert.deepEqual(fs.readdirSync(output),['keep.txt']); assert.equal(fs.readFileSync(path.join(output,'keep.txt'),'utf8'),'preserve');
}));
test('outputs inside the project source are refused before creation',()=>fixture(({copy})=> {
  const output=path.join(copy,'output'); assert.throws(()=>restoreHistory(output,copy),/outside this project/); assert(!fs.existsSync(output));
}));
test('application-data output is refused even when the requested subdirectory is new',()=>fixture(({temporary,copy})=> {
  const previous=process.env.APPDATA; const appdata=path.join(temporary,'appdata'); fs.mkdirSync(appdata); process.env.APPDATA=appdata;
  try { const output=path.join(appdata,'new'); assert.throws(()=>restoreHistory(output,copy),/application data/); assert(!fs.existsSync(output)); }
  finally { if(previous===undefined) delete process.env.APPDATA; else process.env.APPDATA=previous; }
}));
test('SQL corruption fails verification without creating output',()=>fixture(({temporary,copy})=> {
  fs.appendFileSync(path.join(copy,'data/match-history/match-history.sql'),'-- corrupt\n');
  const output=path.join(temporary,'output'); assert.throws(()=>restoreHistory(output,copy),/Checksum/); assert(!fs.existsSync(output));
}));
test('JSON corruption fails checksum verification',()=>fixture(({copy})=> {
  fs.appendFileSync(path.join(copy,'data/match-history/match-history.json'),' '); assert.throws(()=>verifyHistory(copy),/Checksum/);
}));
test('edited SQL with updated hash still cannot introduce notes or change match fields',()=>fixture(({copy})=> {
  const sql=path.join(copy,'data/match-history/match-history.sql'); fs.appendFileSync(sql,"\nUPDATE matches SET notes='REJECTED_NOTE';\n");
  const reportFile=path.join(copy,'data/match-history/export-report.json'); const report=JSON.parse(fs.readFileSync(reportFile));
  const bytes=fs.readFileSync(sql); report.files['match-history.sql']={bytes:bytes.length,sha256:hash(bytes)}; fs.writeFileSync(reportFile,JSON.stringify(report));
  assert.throws(()=>verifyHistory(copy),/mismatch|note-removal/);
}));
test('changed applied migration is rejected',()=>fixture(({copy})=> {
  fs.appendFileSync(path.join(copy,'src-tauri/migrations/0001_app_metadata.sql'),'\n-- changed\n');
  assert.throws(()=>verifyHistory(copy),/migration checksum mismatch/);
}));
test('CLI help succeeds without an output path and invalid arguments fail',()=> {
  const script=path.join(root,'scripts/restore-match-history.mjs');
  const help=spawnSync(process.execPath,[script,'--help'],{encoding:'utf8'}); assert.equal(help.status,0); assert.match(help.stdout,/never overwrites/i);
  assert.equal(spawnSync(process.execPath,[script,'--invalid'],{encoding:'utf8'}).status,1);
});
