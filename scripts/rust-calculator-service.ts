import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import type { ReferenceRequest } from '../src/domain/calculator/reference-adapter';

/** Test-only process wrapper for the standalone JSON runner. Production uses
 * in-process Tauri or the WASM worker, never this process. */
export function runRustCalculator(request: ReferenceRequest): Promise<unknown> {
  return new Promise((resolveResult, reject) => {
    const child = spawn(resolve('crates/calculator-engine/target/release/calculator-json.exe'), [], { stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '', error = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Rust test runner timed out.')); }, 10000);
    child.stdout.on('data', data => { output += data; }); child.stderr.on('data', data => { error += data; });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code) { reject(new Error(error || 'Rust test runner failed.')); return; }
      try { const result: unknown = JSON.parse(output); if (result && typeof result === 'object' && 'error' in result) reject(new Error(String(result.error))); else resolveResult(result); } catch (error) { reject(error); }
    });
    child.stdin.end(JSON.stringify(request) + '\n');
  });
}
