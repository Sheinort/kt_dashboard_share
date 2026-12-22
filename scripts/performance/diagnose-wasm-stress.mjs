import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
if (isMainThread) {
  const worker = new Worker(new URL(import.meta.url));
  const monitor = setInterval(() => console.log({ rssMB: Math.round(process.memoryUsage().rss / 1e6) }), 10000);
  const timeout = setTimeout(() => { worker.terminate(); }, 120000);
  worker.on('message', message => console.log(message));
  worker.on('error', error => console.error(error));
  worker.on('exit', code => { clearInterval(monitor); clearTimeout(timeout); console.log({ exit: code }); });
} else {
  const { instance } = await WebAssembly.instantiate(readFileSync('src/generated/calculator-engine.wasm'), {});
  const x = instance.exports;
  const request = JSON.parse(readFileSync('docs/performance/engine-review-stress.json', 'utf8')).results[0].request;
  const b = new TextEncoder().encode(JSON.stringify(request));
  const p = x.engine_alloc(b.length); new Uint8Array(x.memory.buffer, p, b.length).set(b);
  const start = performance.now();
  const packed = x.engine_calculate_full(p, b.length), out = Number(packed & 0xffffffffn), len = Number(packed >> 32n);
  parentPort.postMessage({ elapsedMs: performance.now() - start, outputBytes: len, memoryBytes: x.memory.buffer.byteLength, error: JSON.parse(new TextDecoder().decode(new Uint8Array(x.memory.buffer, out, len))).error });
}
