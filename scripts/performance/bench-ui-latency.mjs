import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { chromiumLaunchOptions, loadPlaywright } from '../playwright-runtime.mjs';
const {chromium}=loadPlaywright();
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--port','1434','--strictPort'],{stdio:'ignore'});
let browser;
const percentile=(s,p)=>[...s].sort((a,b)=>a-b)[Math.ceil(s.length*p)-1];
try {
  for(let i=0;i<100;i++){try{if((await fetch('http://127.0.0.1:1434/calculator.html')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch(chromiumLaunchOptions({headless:true,args:['--enable-precise-memory-info']}));
  const results=[];
  for(const mode of ['shoot','fight']) {
    const page=await browser.newPage();const start=performance.now();
    await page.goto('http://127.0.0.1:1434/calculator.html?perf=1');
    await page.getByLabel('Calculation complete',{exact:true}).waitFor();
    const coldShootReadyMs=performance.now()-start;
    if(mode==='fight'){await page.getByRole('button',{name:'Shoot',exact:true}).click();await page.getByLabel('Calculation complete',{exact:true}).waitFor();}
    const session=await page.context().newCDPSession(page);await session.send('HeapProfiler.collectGarbage');
    const heapBefore=await page.evaluate(()=>performance.memory?.usedJSHeapSize);
    const samples=[];
    const field=page.getByRole('combobox',{name:mode==='shoot'?'Health':'Fighter Health',exact:true});
    for(let i=0;i<30;i++) {
      await page.evaluate(()=>{performance.clearMarks();performance.clearMeasures();});
      await field.fill(String(1+i%25));await field.press('Enter');
      await page.waitForFunction(()=>performance.getEntriesByName('calculator-input-commit').length>0 && !!document.querySelector('[aria-label="Calculation complete"]'));
      samples.push(await page.evaluate(async()=>{
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const commit=performance.getEntriesByName('calculator-input-commit').at(-1);
        const posts=performance.getEntriesByName('calculator-request-post');
        const parsed=performance.getEntriesByName('calculator-response-parsed').at(-1);
        return {commitToPaintMs:performance.now()-commit.startTime,cacheHit:posts.length===0,responseParsedMs:parsed?parsed.startTime-commit.startTime:null};
      }));
    }
    await session.send('HeapProfiler.collectGarbage');const heapAfter=await page.evaluate(()=>performance.memory?.usedJSHeapSize);
    results.push({mode,coldShootReadyMs,samples,p50Ms:percentile(samples.map(s=>s.commitToPaintMs),.5),p95Ms:percentile(samples.map(s=>s.commitToPaintMs),.95),heapBefore,heapAfter});
    await page.close();console.log(mode,results.at(-1).p50Ms,results.at(-1).p95Ms);
  }
  writeFileSync('docs/performance/engine-ui-latency.json',JSON.stringify({date:new Date().toISOString(),methodology:'Built Chrome headless calculator, production worker/decoder/contracts/rendering, tracing enabled; 30 sequential committed health edits per mode (1–25 then 1–5); two animation frames after complete result. Cache state recorded per sample. Page JS heap after forced GC excludes worker/native heap and is not an estimate of cache bytes or WASM peak memory. Not desktop display latency.',results},null,2));
}finally{if(browser)await browser.close();server.kill();}
