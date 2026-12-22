import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { compare, assertMass } from './engine-verification-utils.mjs';
import { decodeCalculatorWire } from '../../src/workers/calculator-wire.ts';
import { chromiumLaunchOptions, loadPlaywright } from '../playwright-runtime.mjs';
const { chromium } = loadPlaywright();
const bytes = readFileSync('src/generated/calculator-engine.wasm');
const request = JSON.parse(readFileSync('docs/performance/engine-review-stress.json', 'utf8')).results[0].request;
const server = createServer((req, res) => res.end(req.url === '/engine.wasm' ? bytes : '<!doctype html>'));
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch(chromiumLaunchOptions({ headless: true }));
try {
  const page = await browser.newPage(); await page.goto(`http://127.0.0.1:${server.address().port}`);
  const result = await page.evaluate(async ({ request, decoder }) => {
    const code = `const decode=${decoder};onmessage=async e=>{try{const {instance}=await WebAssembly.instantiate(await(await fetch(e.data.url)).arrayBuffer(),{});const x=instance.exports;const b=new TextEncoder().encode(JSON.stringify(e.data.request));const p=x.engine_alloc(b.length);new Uint8Array(x.memory.buffer,p,b.length).set(b);const start=performance.now();const packed=x.engine_calculate(p,b.length),out=Number(packed&0xffffffffn),len=Number(packed>>32n);const wire=JSON.parse(new TextDecoder().decode(new Uint8Array(x.memory.buffer,out,len)));const coreAndWireMs=performance.now()-start;const decodeStart=performance.now();const full=decode(wire);const decodeMs=performance.now()-decodeStart;x.engine_free(p,b.length);x.engine_free(out,len);postMessage({full,coreAndWireMs,decodeMs,wireBytes:len,wasmMemoryBytes:x.memory.buffer.byteLength});}catch(error){postMessage({error:String(error)});}}`;
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })); const worker = new Worker(url);
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { worker.terminate(); reject(new Error('Stress exceeded 300s')); }, 300000);
      worker.onmessage = e => { clearTimeout(timer); worker.terminate(); URL.revokeObjectURL(url); resolve(e.data); };
      worker.onerror = e => { clearTimeout(timer); worker.terminate(); reject(new Error(e.message)); };
      worker.postMessage({ request, url: new URL('/engine.wasm', location.href).href });
    });
  }, { request, decoder: decodeCalculatorWire.toString() });
  if (result.error) throw new Error(result.error);
  compare(JSON.parse(readFileSync('docs/performance/engine-stress-complete-result.json', 'utf8')), result.full);
  assertMass(result.full);
  delete result.full;
  writeFileSync('docs/performance/engine-wasm-stress.json', JSON.stringify({ date: new Date().toISOString(), completed: true, fullNativeParity: true, ...result }, null, 2));
  console.log(result);
} finally { await browser.close(); await new Promise(r => server.close(r)); }
