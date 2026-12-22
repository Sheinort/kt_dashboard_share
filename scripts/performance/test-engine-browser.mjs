import { readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { corpus, runLines, compare } from './engine-verification-utils.mjs';
import { chromiumLaunchOptions, loadPlaywright } from '../playwright-runtime.mjs';
const { chromium }=loadPlaywright();
const report=JSON.parse(readFileSync('dist/bundle-report.json','utf8'));
const builtOnly=process.argv.includes('--built-only');
const dev=builtOnly?undefined:spawn(process.execPath,['node_modules/vite/bin/vite.js','--port','1433','--force'],{stdio:'pipe'});
const preview=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--port','1432','--strictPort'],{stdio:'pipe'});
let browser;const results=[];
dev?.stdout.on('data',d=>process.stdout.write(d));dev?.stderr.on('data',d=>process.stderr.write(d));preview.stdout.on('data',d=>process.stdout.write(d));preview.stderr.on('data',d=>process.stderr.write(d));
async function wait(url) {const port=Number(new URL(url).port);for(let i=0;i<100;i++) {const ready=await new Promise(resolve=>{const socket=connect({host:'127.0.0.1',port});socket.setTimeout(300);socket.on('connect',()=>{socket.destroy();resolve(true);});socket.on('error',()=>resolve(false));socket.on('timeout',()=>{socket.destroy();resolve(false);});});if(ready) return;await new Promise(r=>setTimeout(r,100));}throw new Error(`Server did not start: ${url}`);}
async function workerRequest(page,url,input) {
  return page.evaluate(({url,input})=>new Promise((resolve,reject)=>{const worker=new Worker(url,{type:'module'});const timer=setTimeout(()=>{worker.terminate();reject(new Error('Worker timed out'));},15000);worker.onerror=e=>{clearTimeout(timer);worker.terminate();reject(new Error(e.message));};worker.onmessage=e=>{if(e.data.type==='ready') {worker.postMessage(input);return;}clearTimeout(timer);worker.terminate();resolve(e.data);};}),{url,input});
}
try {
  await Promise.all([...(builtOnly?[]:[wait('http://127.0.0.1:1433/calculator.html')]),wait('http://127.0.0.1:1432/calculator.html')]);
  console.log('Browser-test servers ready.');
  browser=await chromium.launch(chromiumLaunchOptions({headless:true}));
  // Frozen pre-rewrite inputs also exercise loading historical workspace data.
  const defaults=await import('../../docs/performance/baseline-source-2026-10-08/src/domain/calculator/defaults.ts');
  const inputs=['shoot','fight'].map(mode=>{const tab=defaults.createDefaultCalculatorTab(`browser-${mode}`);tab.mode=mode;return {requestId:mode,tab};});
  const guidanceMiss=defaults.createDefaultCalculatorTab('browser-guidance-miss');guidanceMiss.mode='shoot';
  Object.assign(guidanceMiss.shoot.attacks[0].attacker,{attack:1,hit:6,normalDamage:1,criticalDamage:3,piercing:2,rules:[{id:'guidance'}]});
  guidanceMiss.shoot.attacks[0].target.save=6;guidanceMiss.shoot.attacks[0].target.rules=[];
  const guidanceCrit=structuredClone(guidanceMiss);guidanceCrit.id='browser-guidance-crit';guidanceCrit.shoot.attacks[0].attacker.hit=4;guidanceCrit.shoot.attacks[0].attacker.accurate=1;
  inputs.push({requestId:'guidance-miss',tab:guidanceMiss},{requestId:'guidance-crit',tab:guidanceCrit});
  let forbidden=0;const devOutputs=[];
  if(!builtOnly) {
  const devPage=await browser.newPage();const pending=new Set();devPage.on('request',r=>pending.add(r.url()));devPage.on('requestfinished',r=>pending.delete(r.url()));devPage.on('requestfailed',r=>{pending.delete(r.url());console.error('Request failed:',r.url(),r.failure());});devPage.on('pageerror',error=>console.error('Development page:',error.message));
  try {await devPage.goto('http://127.0.0.1:1433/calculator.html',{waitUntil:'domcontentloaded',timeout:20000});}catch(error){console.error('Pending dev requests:',[...pending]);throw error;}
  devPage.on('request',request=>{if(request.url().includes('/api/reference-calculator')) forbidden++;});
  for(const input of inputs) {const r=await workerRequest(devPage,'/src/workers/calculator.worker.ts',input);if(!r.ok || r.engine!=='rust') throw new Error(JSON.stringify(r));if(input.requestId==='guidance-miss'&&Math.abs(r.display.expectedDamage-10/9)>1e-10)throw new Error(`Guidance miss conversion: ${r.display.expectedDamage} != ${10/9}`);if(input.requestId==='guidance-crit'&&Math.abs(r.display.expectedDamage-2.5)>1e-10)throw new Error(`Guidance hit upgrade: ${r.display.expectedDamage} != 2.5`);devOutputs.push(r);}
  results.push({check:'development worker modes',passed:true});
  const heavy=defaults.createDefaultCalculatorTab('browser-stress-cancel');heavy.mode='fight';
  heavy.fight.fighterHealth=heavy.fight.retaliatorHealth=25;
  heavy.fight.fights=Array.from({length:3},(_,i)=>{
    const section=defaults.createDefaultFightSection(`heavy-${i}`);
    for(const profile of [section.fighter,section.retaliator]){profile.attack=6;profile.rules=[{id:'halveFirstReceivedDamage'},{id:'ignoreFirstNormalDamage'},{id:'ignoreAnyDamage'},{id:'reduceDamage',mode:'all',parameters:{threshold:3,roll:4}}];}
    return section;
  });
  const clientLifecycle=await devPage.evaluate(async({heavy,newest})=>{
    const {CalculatorWorkerClient}=await import('/src/workers/calculator-client.ts');
    const client=new CalculatorWorkerClient();
    try {
      const old=client.calculate(heavy).then(()=>({completed:true}),error=>({name:error.name,message:error.message}));
      await new Promise(r=>setTimeout(r,500));const started=performance.now();
      const response=await client.calculate(newest);const obsolete=await old;
      const recoveryMs=performance.now()-started;
      const dispose=client.calculate(heavy).then(()=>false,error=>error.name==='AbortError');
      await new Promise(r=>setTimeout(r,100));client.dispose();
      return {obsolete,newestOk:response.ok,recoveryMs,disposed:await dispose};
    }finally{client.dispose();}
  },{heavy,newest:inputs[0].tab});
  if(clientLifecycle.obsolete.name!=='AbortError'||!clientLifecycle.newestOk||!clientLifecycle.disposed)throw new Error(`Client stress lifecycle failed: ${JSON.stringify(clientLifecycle)}`);
  results.push({check:'production client newest-input stress cancellation and disposal',passed:true,...clientLifecycle});
  console.log('Development workers passed.');
  }
  const builtPage=await browser.newPage();await builtPage.goto('http://127.0.0.1:1432/calculator.html');builtPage.on('request',request=>{if(request.url().includes('/api/reference-calculator')) forbidden++;});
  const workerUrl='/'+report.workers.find(w=>w.fileName.includes('calculator.worker')).fileName;
  for(const [i,input] of inputs.entries()) {const result=await workerRequest(builtPage,workerUrl,input);if(!result.ok || result.engine!=='rust') throw new Error(JSON.stringify(result));if(input.requestId==='guidance-miss'&&Math.abs(result.display.expectedDamage-10/9)>1e-10)throw new Error(`Built Guidance miss conversion: ${result.display.expectedDamage} != ${10/9}`);if(input.requestId==='guidance-crit'&&Math.abs(result.display.expectedDamage-2.5)>1e-10)throw new Error(`Built Guidance hit upgrade: ${result.display.expectedDamage} != 2.5`);if(!builtOnly) compare(devOutputs[i],result);}
  results.push({check:builtOnly?'built preview worker modes':'built preview worker matches development',passed:true});
  results.push({check:'Guidance miss conversion and hit upgrade',passed:true});
  console.log('Built workers passed; comparing full corpus.');
  const cases=corpus();const native=await runLines('crates/calculator-engine/target/release/calculator-json.exe',[],cases);
  const wasmUrl='/'+report.wasm[0].fileName;
  const wasm=await builtPage.evaluate(async({wasmUrl,cases})=>{
    const workerSource=`onmessage=async(e)=>{try {const {instance}=await WebAssembly.instantiate(await(await fetch(e.data.url)).arrayBuffer(),{});const x=instance.exports;const results=[];for(const request of e.data.cases){const bytes=new TextEncoder().encode(JSON.stringify(request));const pointer=x.engine_alloc(bytes.length);new Uint8Array(x.memory.buffer,pointer,bytes.length).set(bytes);const packed=x.engine_calculate_full(pointer,bytes.length);const out=Number(packed&0xffffffffn),len=Number(packed>>32n);results.push(JSON.parse(new TextDecoder().decode(new Uint8Array(x.memory.buffer,out,len))));x.engine_free(pointer,bytes.length);x.engine_free(out,len);}postMessage({results});}catch(error){postMessage({error:String(error)});}}`;
    const url=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'}));const worker=new Worker(url);
    return await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{worker.terminate();reject(new Error('WASM differential timeout'));},180000);worker.onmessage=e=>{clearTimeout(timer);worker.terminate();URL.revokeObjectURL(url);if(e.data.error) reject(new Error(e.data.error));else resolve(e.data.results);};worker.onerror=e=>reject(new Error(e.message));worker.postMessage({url:new URL(wasmUrl,location.href).href,cases});});
  },{wasmUrl,cases:cases.map(c=>c.request)});
  for(let i=0;i<cases.length;i++) {try {if(native[i].error) {if(!wasm[i].error) throw new Error('WASM accepted invalid input');}else compare(native[i],wasm[i]);}catch(error){throw new Error(`${cases[i].id}: ${error.message}`);}}
  results.push({check:'native/WASM full corpus parity',cases:cases.length,passed:true});
  await builtPage.evaluate(async({workerUrl,input})=>{
    const costly=structuredClone(input);costly.tab.mode='fight';costly.tab.fight.fighterHealth=25;costly.tab.fight.retaliatorHealth=25;for(const fight of costly.tab.fight.fights) {fight.fighter.attackDice=6;fight.retaliator.attackDice=6;}
    const worker=new Worker(workerUrl,{type:'module'});let late=false;await new Promise((resolve,reject)=>{worker.onerror=e=>reject(new Error(e.message));worker.onmessage=e=>{if(e.data.type==='ready') {worker.postMessage(costly);setTimeout(()=>{worker.terminate();resolve();},1);}else {late=true;}};});await new Promise(r=>setTimeout(r,30));if(late) throw new Error('Late result after terminated worker');
  },{workerUrl,input:inputs[1]});
  if(!(await workerRequest(builtPage,workerUrl,inputs[0])).ok) throw new Error('Worker recovery failed');
  results.push({check:'terminate and restart worker',passed:true});
  await builtPage.route('**/*.wasm',route=>route.fulfill({status:404,body:'missing'}));
  const missing=await workerRequest(builtPage,workerUrl,inputs[0]);if(missing.ok || !missing.error.includes('could not load')) throw new Error(`Missing WASM error: ${JSON.stringify(missing)}`);
  results.push({check:'missing WASM controlled error',passed:true});
  if(forbidden) throw new Error(`C# endpoint calls: ${forbidden}`);results.push({check:'zero C# endpoint calls',passed:true});
  writeFileSync('docs/performance/engine-optimized-browser-results.json',JSON.stringify({date:new Date().toISOString(),results},null,2));console.log(JSON.stringify(results,null,2));
} finally {if(browser) await browser.close();dev?.kill();preview.kill();}
