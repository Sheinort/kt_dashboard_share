import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { isDeepStrictEqual } from 'node:util';
import { decodeCalculatorWire } from '../../src/workers/calculator-wire.ts';
const cases = JSON.parse(readFileSync('docs/performance/engine-review-benchmarks.json', 'utf8')).results.filter(c => ['shoot', 'fight'].includes(c.request.mode));
const percentile = (samples, fraction) => [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * fraction) - 1];
const results = [];
for (const c of cases) {
  const measurements = [];
  let full;
  for (const wire of [false, true]) {
    const samples = [], decodeSamples = [], cloneSamples = [];
    let bytes;
    for (let i = 0; i < 5; i++) {
      const started = performance.now();
      const run = spawnSync('crates/calculator-engine/target/release/calculator-json.exe', wire ? ['--wire'] : [], { input: JSON.stringify(c.request) + '\n', encoding: 'utf8', timeout: 60000, maxBuffer: 50 * 1024 * 1024 });
      if (run.error || run.status) throw run.error ?? new Error(run.stderr);
      samples.push(performance.now() - started);
      bytes = Buffer.byteLength(run.stdout);
      const decodeStarted = performance.now();
      const result = decodeCalculatorWire(JSON.parse(run.stdout));
      decodeSamples.push(performance.now() - decodeStarted);
      if (wire && !isDeepStrictEqual(result, full)) throw new Error(c.name);
      if (!wire) full = result;
      const cloneStarted = performance.now(); structuredClone(result); cloneSamples.push(performance.now() - cloneStarted);
    }
    measurements.push({ wire, bytes, samplesMs: samples, p50Ms: percentile(samples, .5), p95Ms: percentile(samples, .95), decodeSamplesMs: decodeSamples, cloneSamplesMs: cloneSamples });
  }
  results.push({ name: c.name, measurements }); console.log(c.name, measurements.map(m => `${m.bytes}B / ${m.p50Ms.toFixed(2)}ms`).join(' → '));
}
writeFileSync('docs/performance/engine-D01-transport-benchmarks.json', JSON.stringify({ date: new Date().toISOString(), methodology: 'Five sequential fresh native JSON processes per full/wire variant; startup/calculation/encoding/stdout included. Separate Node JSON parse/decode and complete decoded structuredClone samples; these are not WebView IPC or rendering timings. Five-sample nearest-rank p95 is the maximum and has limited tail confidence.', results }, null, 2));
