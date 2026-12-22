import { readFileSync,writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
const cases=JSON.parse(readFileSync('docs/performance/engine-review-benchmarks.json','utf8')).results.filter(c=>['shoot','fight'].includes(c.request.mode));
cases.push({...JSON.parse(readFileSync('docs/performance/engine-review-stress.json','utf8')).results[0],stress:true});
const results=[];
const outputIndex=process.argv.indexOf('--output');
const outputPath=outputIndex<0?'docs/performance/engine-optimized-native-benchmarks.json':process.argv[outputIndex+1];
for(const c of cases) {
  const samples=[];let bytes=0,error,metrics;
  for(let i=0;i<(c.stress?1:5);i++) {const start=performance.now();const run=spawnSync('crates/calculator-engine/target/release/calculator-json.exe',[],{input:JSON.stringify(c.request)+'\n',timeout:60000,maxBuffer:50*1024*1024,encoding:'utf8'});samples.push(performance.now()-start);bytes=Buffer.byteLength(run.stdout||'');if(run.error || run.status) {error=String(run.error||run.stderr);break;}const result=JSON.parse(run.stdout||'{}');if(result.error) {error=result.error;break;}}
  const metricRun=error?undefined:spawnSync('crates/calculator-engine/target/release/calculator-json.exe',['--metrics'],{input:JSON.stringify(c.request)+'\n',timeout:60000,maxBuffer:50*1024*1024,encoding:'utf8'});
  if(metricRun?.status===0) metrics=JSON.parse(metricRun.stderr.trim());
  results.push({name:c.name,samplesMs:samples,processMedianMs:[...samples].sort((a,b)=>a-b)[Math.floor(samples.length/2)],outputBytes:bytes,metrics,...(error?{error}:{})});
  console.log(c.name,results.at(-1).processMedianMs.toFixed(2)+'ms',error||'');
}
writeFileSync(outputPath,JSON.stringify({date:new Date().toISOString(),runnerSha256:createHash('sha256').update(readFileSync('crates/calculator-engine/target/release/calculator-json.exe')).digest('hex'),methodology:'Release JSON runner; five sequential fresh process samples; startup, calculation, full output serialization/stdout included; no IPC/UI; 60s process ceiling; metrics from a separate untimed run; retained bytes are an estimate of roll buffers and keys, not total heap',results},null,2));
