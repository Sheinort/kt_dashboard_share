import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { isDeepStrictEqual } from 'node:util';
import { corpus, runLines } from './engine-verification-utils.mjs';
import { decodeCalculatorWire } from '../../src/workers/calculator-wire.ts';
const cases = corpus();
const runner = 'crates/calculator-engine/target/release/calculator-json.exe';
const full = await runLines(runner, [], cases);
const wire = await runLines(runner, ['--wire'], cases);
const results = [];
for (let i = 0; i < cases.length; i++) {
  const start = performance.now();
  const decoded = decodeCalculatorWire(wire[i]);
  const decodeMs = performance.now() - start;
  if (!isDeepStrictEqual(full[i], decoded)) throw new Error(`Lossless mismatch: ${cases[i].id}`);
  results.push({ id: cases[i].id, fullBytes: Buffer.byteLength(JSON.stringify(full[i])), wireBytes: Buffer.byteLength(JSON.stringify(wire[i])), decodeMs });
}
writeFileSync('docs/performance/engine-D01-wire-verification.json', JSON.stringify({ date: new Date().toISOString(), cases: cases.length, passed: results.length, methodology: 'Exact deep equality; sequential full/wire release runs; one JS decode sample per case, not a latency benchmark.', results }, null, 2));
console.log(`${results.length}/${cases.length} exact wire round trips passed.`);
