import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

// Retained Rust/native-WASM verification helpers, not an independent C# oracle.
export function corpus() {
  return JSON.parse(readFileSync("docs/performance/fixtures/rewrite-corpus.json", "utf8"));
}
export function runLines(command,args,cases) {return new Promise((resolveRun,reject)=>{
  const process=spawn(command,args,{stdio:['pipe','pipe','pipe']});let out='',err='';process.stdout.on('data',d=>out+=d);process.stderr.on('data',d=>err+=d);process.on('error',reject);const timer=setTimeout(()=>{process.kill();reject(new Error(`${command} exceeded 180s: ${err}`));},180000);
  process.on('close',code=>{clearTimeout(timer);if(code) reject(new Error(`${command} failed ${code}: ${err}`));else {try {resolveRun(out.trim().split(/\r?\n/).map(JSON.parse));}catch(e){reject(e);}}});process.stdin.end(cases.map(c=>JSON.stringify(c.request)).join('\n')+'\n');
});}
export function compare(a,b,path='$') {
  if(typeof a==='number' && typeof b==='number') {if(Math.abs(a-b)>1e-10+1e-10*Math.max(Math.abs(a),Math.abs(b))) throw new Error(`${path}: ${a} != ${b}`);return;}
  if(a===null || b===null || typeof a!=='object' || typeof b!=='object') {if(a!==b) throw new Error(`${path}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);return;}
  const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();if(JSON.stringify(ak)!==JSON.stringify(bk)) throw new Error(`${path}: support/keys differ ${ak} vs ${bk}`);
  for(const key of ak) compare(a[key],b[key],`${path}.${key}`);
}
export function assertMass(value,path='$') {
  if(!value || typeof value!=='object') return;
  if(Array.isArray(value)) {
    if(value.length && value.every(v=>v && typeof v==='object' && typeof v.probability==='number')) {const mass=value.reduce((n,v)=>n+v.probability,0);if(Math.abs(mass-1)>1e-9) throw new Error(`${path}: probability mass ${mass}`);}
    for(const [i,item] of value.entries()) assertMass(item,`${path}.${i}`);
  } else for(const [key,item] of Object.entries(value)) {
    if(/HealthDistribution$/.test(key) && item && !Array.isArray(item)) {const mass=Object.values(item).reduce((n,p)=>n+p,0);if(Math.abs(mass-1)>1e-9) throw new Error(`${path}.${key}: probability mass ${mass}`);}
    assertMass(item,`${path}.${key}`);
  }
}
