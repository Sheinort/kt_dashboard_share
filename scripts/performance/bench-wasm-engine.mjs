import { decodeCalculatorWire } from '../../src/workers/calculator-wire.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { chromiumLaunchOptions, loadPlaywright } from '../playwright-runtime.mjs';
const {chromium}=loadPlaywright();
const bytes=readFileSync('src/generated/calculator-engine.wasm');
const cases=JSON.parse(readFileSync('docs/performance/engine-review-benchmarks.json','utf8')).results.filter(c=>['shoot','fight'].includes(c.request.mode));
if(!process.argv.includes('--skip-stress')) cases.push({...JSON.parse(readFileSync('docs/performance/engine-review-stress.json','utf8')).results[0],stress:true});
const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/engine.wasm'?'application/wasm':'text/html');res.end(req.url==='/engine.wasm'?bytes:'<!doctype html><title>Engine benchmark</title>');});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try {
  browser=await chromium.launch(chromiumLaunchOptions({headless:true}));
  const page=await browser.newPage();await page.goto(`http://127.0.0.1:${server.address().port}`);
  const results=[];
  for(const c of cases) {
    const result=await page.evaluate(async c=>{
      const code=`const decode=${c.decoder};onmessage=async e=>{try {const t=performance.now();const {instance}=await WebAssembly.instantiate(await(await fetch(e.data.url)).arrayBuffer(),{});const coldLoadMs=performance.now()-t;const x=instance.exports, samplesMs=[];let outputBytes=0,error;for(let i=0;i<e.data.count;i++){const start=performance.now();const b=new TextEncoder().encode(JSON.stringify(e.data.request));const p=x.engine_alloc(b.length);new Uint8Array(x.memory.buffer,p,b.length).set(b);const packed=x.engine_calculate(p,b.length),out=Number(packed&0xffffffffn),len=Number(packed>>32n);const result=decode(JSON.parse(new TextDecoder().decode(new Uint8Array(x.memory.buffer,out,len))));x.engine_free(p,b.length);x.engine_free(out,len);samplesMs.push(performance.now()-start);outputBytes=len;if(result.error){error=result.error;break;}}postMessage({coldLoadMs,samplesMs,outputBytes,...(error?{error}:{})});}catch(error){postMessage({error:String(error)});}};`;
      const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));const worker=new Worker(url);
      return await new Promise(resolve=>{const start=performance.now();const end=r=>{clearTimeout(timer);worker.terminate();URL.revokeObjectURL(url);resolve(r);};const timer=setTimeout(()=>end({error:'Worker exceeded deadline',elapsedMs:performance.now()-start}),c.stress?360000:60000);worker.onmessage=e=>end(e.data);worker.onerror=e=>end({error:e.message});worker.postMessage({url:new URL('/engine.wasm',location.href).href,request:c.request,count:c.stress?1:5});});
    },{...c,decoder:decodeCalculatorWire.toString()});
    results.push({name:c.name,...result,...(result.samplesMs?{medianMs:[...result.samplesMs].sort((a,b)=>a-b)[Math.floor(result.samplesMs.length/2)]}:{})});
    console.log(c.name,results.at(-1).medianMs ?? result.error);
  }
  writeFileSync('docs/performance/engine-optimized-wasm-benchmarks.json',JSON.stringify({date:new Date().toISOString(),wasmSha256:createHash('sha256').update(bytes).digest('hex'),methodology:'Headless Chrome worker; fresh WASM instance per case; five sequential samples including request encoding, core calculation, lossless wire encoding and complete output decode; cold loading reported separately; no UI/production transport/cache; stress worker ceiling 360 seconds; --skip-stress omits the separately verified stress case',results},null,2));
} finally {if(browser) await browser.close();await new Promise(r=>server.close(r));}
