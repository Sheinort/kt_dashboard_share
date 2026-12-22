import { spawnSync } from 'node:child_process';
import { mkdirSync, copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
// Tauri's standalone build sets CARGO_TARGET_DIR for its executable. Keep the
// WASM build/output in one explicit directory so that never copies stale bytes.
const result=spawnSync('cargo',['build','--locked','--release','--target','wasm32-unknown-unknown','--manifest-path','crates/calculator-wasm/Cargo.toml'],{stdio:'inherit',env:{...process.env,CARGO_TARGET_DIR:resolve('crates/calculator-wasm/target')}});
if(result.error) throw result.error;if(result.status) process.exit(result.status);
mkdirSync('src/generated',{recursive:true});
copyFileSync('crates/calculator-wasm/target/wasm32-unknown-unknown/release/calculator_wasm.wasm','src/generated/calculator-engine.wasm');
console.log('Built shared Rust calculator core for the browser worker.');
