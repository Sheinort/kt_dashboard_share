import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
for(const path of ['crates/calculator-engine/target/release/calculator-json.exe','src/generated/calculator-engine.wasm','artifacts/engine-rewrite-test-build/kill-team-match-history.exe','artifacts/engine-optimized-test-build/kill-team-match-history.exe']) if(!existsSync(path))throw new Error(`Build prerequisite missing: ${path}`);
// Intentionally serial: never compare engine timings under competing builds/tests.
for(const args of [
 ['scripts/performance/bench-rust-engine.mjs'],
 ['scripts/performance/bench-native-ipc.mjs'],
 ['scripts/performance/bench-wire-transport.mjs'],
 ['scripts/performance/bench-wasm-engine.mjs','--skip-stress'],
 ['scripts/performance/bench-ui-latency.mjs'],
]) await new Promise((resolve,reject)=>{const child=spawn(process.execPath,args,{stdio:'inherit'});child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(new Error(`${args[0]} exited ${code}`)));});
