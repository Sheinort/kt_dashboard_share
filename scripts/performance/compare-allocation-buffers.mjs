import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const runners=['.tmp/engine-C01-allocation-baseline/target/release/calculator-json.exe','crates/calculator-engine/target/release/calculator-json.exe'];
const fixtures=JSON.parse(readFileSync('docs/performance/engine-review-benchmarks.json','utf8')).results.filter(x=>['fight-default','fight-6d-hp25','fight-3-identical-protected'].includes(x.name));
const results=[];
for(const c of fixtures){
  const runs=runners.map(runner=>spawnSync(runner,['--metrics'],{input:JSON.stringify(c.request)+'\n',encoding:'utf8',timeout:30000,maxBuffer:50*1024*1024}));
  if(runs.some(r=>r.error||r.status)) throw new Error(`${c.name}: profiler failed`);
  if(runs[0].stdout!==runs[1].stdout) throw new Error(`${c.name}: full output changed`);
  const [heapBuffers,fixedBuffers]=runs.map(r=>JSON.parse(r.stderr.trim()));
  results.push({name:c.name,completeOutputIdentical:true,heapBuffers,fixedBuffers});
  console.log(c.name,heapBuffers.nativeAllocations,'=>',fixedBuffers.nativeAllocations,'allocations');
}
writeFileSync('docs/performance/engine-C01-allocation-comparison.json',JSON.stringify({date:new Date().toISOString(),methodology:'Sequential untimed native runner profiling; reconstructed comparison restores only heap move lists and per-strike protection option clones. Singleton fast path and all other algorithms/preparation are enabled in both. Includes request parse/core/full serialization allocations; peak tracked live requested bytes, excluding allocator overhead/process RSS. Production app has no profiling allocator.',runners:runners.map(path=>({path,sha256:createHash('sha256').update(readFileSync(path)).digest('hex')})),results},null,2));
