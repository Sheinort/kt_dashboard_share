import { decodeCalculatorWire } from '../../src/workers/calculator-wire.ts';
import { spawn } from 'node:child_process';
import { resolve,dirname,join } from 'node:path';
import { existsSync,renameSync,readFileSync,writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { compare,runLines,assertMass } from './engine-verification-utils.mjs';
import { loadPlaywright } from '../playwright-runtime.mjs';
const {chromium}=loadPlaywright();
const fixtures=JSON.parse(readFileSync('docs/performance/fixtures/rewrite-corpus.json','utf8'));
const checks=fixtures.filter(c=>['shoot-default','fight-default'].includes(c.id));
if(checks.length!==2) throw new Error('Default fixture names missing');
const expected=await runLines('crates/calculator-engine/target/release/calculator-json.exe',[],checks);
const stress=JSON.parse(readFileSync('docs/performance/engine-review-stress.json','utf8')).results[0].request;
const results=[];
const executables=process.argv.includes('--test-build')
  ? ['artifacts/engine-rewrite-test-build/kill-team-match-history.exe','artifacts/engine-rewrite-test-build/kill-team-calculator.exe']
  : process.argv.includes('--optimized-build')
  ? ['artifacts/engine-optimized-test-build/kill-team-match-history.exe','artifacts/engine-optimized-test-build/kill-team-calculator.exe']
  : ['src-tauri/target/release/kill-team-match-history.exe','calculator-target/release/kill-team-calculator.exe'];
for(const [index,relative] of executables.entries()) {
  if(process.argv.includes('--dashboard-only') && index!==0) continue;
  const exe=resolve(relative),directory=dirname(exe);const runtime=join(directory,'reference-calculator'),backup=join(directory,'reference-calculator.rewrite-qa-backup');
  const sha256=createHash('sha256').update(readFileSync(exe)).digest('hex');
  let moved=false,browser,child,stressCompletionMs;
  try {
    if(existsSync(runtime)) {if(existsSync(backup)) throw new Error(`Existing QA backup: ${backup}`);renameSync(runtime,backup);moved=true;}
    const port=9445+index;
    child=spawn(exe,['--engine-test-profile'],{windowsHide:true,env:{...process.env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:`--remote-debugging-port=${port}`,WEBVIEW2_USER_DATA_FOLDER:resolve(`.tmp/native-engine-qa-${index}`)},stdio:'ignore'});
    let closed=false;child.on('exit',()=>closed=true);
    let endpoint;
    for(let i=0;i<100;i++) {if(closed) throw new Error('Release app exited before WebView readiness');try {const r=await fetch(`http://127.0.0.1:${port}/json/version`,{signal:AbortSignal.timeout(300)});if(r.ok) {endpoint=(await r.json()).webSocketDebuggerUrl;break;}}catch {}await new Promise(r=>setTimeout(r,100));}
    if(!endpoint) throw new Error('WebView2 CDP not available');
    browser=await chromium.connectOverCDP(endpoint);let page;
    for(let i=0;i<100;i++) {page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('tauri.localhost'));if(page) break;await new Promise(r=>setTimeout(r,100));}
    if(!page) throw new Error('Packaged page missing');
    page.on('pageerror',e=>console.error('Packaged page error:',e.message));
    try {await page.waitForFunction(()=>window.__TAURI_INTERNALS__ && document.querySelector('#root')?.textContent?.includes('Calculator'),null,{timeout:15000});}
    catch(e) {console.error('Packaged page:',page.url(),await page.locator('body').innerText());throw e;}
    for(let i=0;i<checks.length;i++) {
      const result=await page.evaluate(async request=>JSON.parse(await window.__TAURI_INTERNALS__.invoke('calculate_engine',{token:crypto.randomUUID(),request:JSON.stringify(request)})),checks[i].request);
      compare(expected[i],decodeCalculatorWire(result));
    }
    if(index===0 && !process.argv.includes('--test-build')) {
      const started=performance.now();
      const wire=await page.evaluate(async request=>JSON.parse(await window.__TAURI_INTERNALS__.invoke('calculate_engine',{token:crypto.randomUUID(),request:JSON.stringify(request)})),stress);
      stressCompletionMs=performance.now()-started;
      const full=decodeCalculatorWire(wire);
      compare(JSON.parse(readFileSync('docs/performance/engine-stress-complete-result.json','utf8')),full);assertMass(full);
      if(stressCompletionMs>65000) throw new Error('Production stress missed native deadline policy');
    }
    const cancellation=await page.evaluate(async request=>{
      const invoke=window.__TAURI_INTERNALS__.invoke;const token=crypto.randomUUID();const started=performance.now();const work=invoke('calculate_engine',{token,request:JSON.stringify(request)}).then(()=>({completed:true}),error=>({error:String(error)}));await new Promise(r=>setTimeout(r,10));await invoke('cancel_calculation',{token});return {...await work,elapsed:performance.now()-started};
    },stress);
    if(!cancellation.error?.includes('cancelled') || cancellation.elapsed>2000) throw new Error(`Actual native cancellation failed: ${JSON.stringify(cancellation)}`);
    const early=await page.evaluate(async request=>{const invoke=window.__TAURI_INTERNALS__.invoke,token=crypto.randomUUID();await invoke('cancel_calculation',{token});try {await invoke('calculate_engine',{token,request:JSON.stringify(request)});return 'accepted';}catch(e){return String(e);}},checks[0].request);
    if(!early.includes('cancelled')) throw new Error(`Early native cancellation failed: ${early}`);
    compare(expected[0],decodeCalculatorWire(await page.evaluate(async request=>JSON.parse(await window.__TAURI_INTERNALS__.invoke('calculate_engine',{token:crypto.randomUUID(),request:JSON.stringify(request)})),checks[0].request)));
    await page.evaluate(async request=>{void window.__TAURI_INTERNALS__.invoke('calculate_engine',{token:crypto.randomUUID(),request:JSON.stringify(request)}).catch(()=>{});await new Promise(r=>setTimeout(r,10));void window.__TAURI_INTERNALS__.invoke('plugin:window|close',{label:location.pathname.includes('calculator')?'calculator':'main'}).catch(()=>{});},stress);
    for(let i=0;i<60 && !closed;i++) await new Promise(r=>setTimeout(r,100));if(!closed) throw new Error('App did not shut down while work was active');
    if(createHash('sha256').update(readFileSync(exe)).digest('hex')!==sha256) throw new Error('Executable changed during verification');
    results.push({executable:relative,sha256,defaultModes:true,stressCompletionMs,earlyCancel:true,activeCancelMs:cancellation.elapsed,recovery:true,closeDuringCalculation:true,withoutDotnetResources:true,isolatedProfile:true});console.log(results.at(-1));
  } finally {if(browser) await browser.close().catch(()=>{});if(child && child.exitCode===null) child.kill();if(moved) renameSync(backup,runtime);}
}
writeFileSync('docs/performance/engine-optimized-native-runtime-results.json',JSON.stringify({date:new Date().toISOString(),results},null,2));
