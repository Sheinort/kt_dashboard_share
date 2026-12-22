import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { readFileSync,writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeCalculatorWire } from '../../src/workers/calculator-wire.ts';
import { loadPlaywright } from '../playwright-runtime.mjs';
const {chromium}=loadPlaywright();
const cases=JSON.parse(readFileSync('docs/performance/engine-review-benchmarks.json','utf8')).results.filter(c=>['shoot','fight'].includes(c.request.mode));
const results=[];
for(const [index,phase] of ['rewrite','optimized'].entries()) {
  const exe=resolve(`artifacts/engine-${phase}-test-build/kill-team-match-history.exe`);
  const sha256=createHash('sha256').update(readFileSync(exe)).digest('hex');
  const port=9455+index,startup=performance.now();let browser;
  const child=spawn(exe,['--engine-test-profile'],{windowsHide:true,stdio:'ignore',env:{...process.env,WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:`--remote-debugging-port=${port}`,WEBVIEW2_USER_DATA_FOLDER:resolve(`.tmp/native-ipc-${phase}`)}});
  try {
    let endpoint;
    for(let i=0;i<150;i++){try{const response=await fetch(`http://127.0.0.1:${port}/json/version`,{signal:AbortSignal.timeout(300)});if(response.ok){endpoint=(await response.json()).webSocketDebuggerUrl;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
    if(!endpoint)throw new Error('WebView unavailable');browser=await chromium.connectOverCDP(endpoint);
    const context=browser.contexts()[0];let page;
    for(let i=0;i<100;i++){page=context.pages().find(p=>p.url().includes('tauri.localhost')&&!p.url().includes('calculator.html'));if(page)break;await new Promise(r=>setTimeout(r,100));}
    if(!page)throw new Error('Dashboard page unavailable');await page.waitForFunction(()=>!!window.__TAURI_INTERNALS__?.invoke);
    const coldWebViewReadyMs=performance.now()-startup;
    for(const c of cases) {
      const samples=[];let outputBytes;
      for(let i=0;i<6;i++) {
        const run=await page.evaluate(async request=>{const started=performance.now();const output=await window.__TAURI_INTERNALS__.invoke('calculate_engine',{token:crypto.randomUUID(),request:JSON.stringify(request)});return {elapsedMs:performance.now()-started,output};},c.request);
        const value=decodeCalculatorWire(JSON.parse(run.output));if(value.error)throw new Error(value.error);
        outputBytes=Buffer.byteLength(run.output);if(i>0)samples.push(run.elapsedMs);
      }
      const sorted=[...samples].sort((a,b)=>a-b);results.push({phase,sha256,name:c.name,coldWebViewReadyMs,samplesMs:samples,p50Ms:sorted[2],p95Ms:sorted[4],outputBytes});console.log(phase,c.name,sorted[2].toFixed(2)+'ms');
    }
    if(createHash('sha256').update(readFileSync(exe)).digest('hex')!==sha256)throw new Error('Build changed');
  }finally{if(browser)await browser.close().catch(()=>{});child.kill();}
}
writeFileSync('docs/performance/engine-native-ipc-comparison.json',JSON.stringify({date:new Date().toISOString(),methodology:'Fixed faithful rewrite and optimized dashboard releases, isolated WebView profiles. One warmup plus five serial direct command calls per case, token/request serialization + native solving/serialization + actual Tauri IPC to JS included. Return value copied to Node and full/wire decode occur outside timer; these are not UI render timings or completed-result cache hits. Five-sample p95 is maximum. Cold process-to-WebView readiness is separate from first calculation.',results},null,2));
