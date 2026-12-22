import { mkdirSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const directory='artifacts/engine-optimized-test-build';mkdirSync(directory,{recursive:true});
const files=[['src-tauri/target/release/kill-team-match-history.exe','kill-team-match-history.exe'],['calculator-target/release/kill-team-calculator.exe','kill-team-calculator.exe'],['src/generated/calculator-engine.wasm','calculator-engine.wasm']];
const artifacts=[];
for(const [source,name] of files){const target=`${directory}/${name}`;copyFileSync(source,target);artifacts.push({file:target,sha256:createHash('sha256').update(readFileSync(target)).digest('hex')});}
writeFileSync(`${directory}/sha256.json`,JSON.stringify({date:new Date().toISOString(),artifacts},null,2));
writeFileSync(`${directory}/README.md`,'# Optimized engine test builds\n\nFixed copies of the dashboard and standalone calculator releases, plus the shared browser WASM. The faithful rewrite builds remain separately preserved in `../engine-rewrite-test-build/`.\n\nLaunch `kill-team-calculator.exe` for the standalone calculator or `kill-team-match-history.exe` for the dashboard. Normal launch uses existing application data; the verification harness uses `--engine-test-profile` and separate WebView data to avoid changing it. No .NET runtime or calculator resource folder is needed. SHA-256 identities are in `sha256.json`.\n\nSee `../../docs/performance/engine-final-verification.md` for verified behavior, remaining performance limits, measurements and testing checklist.\n');
console.log(artifacts);
