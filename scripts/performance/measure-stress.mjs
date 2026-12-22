import { readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
const request = JSON.parse(readFileSync('docs/performance/engine-review-stress.json', 'utf8')).results[0].request;
const started = performance.now();
const child = spawn('crates/calculator-engine/target/release/calculator-json.exe', ['--metrics'], { stdio: ['pipe', 'pipe', 'pipe'] });
let output = '', metrics = '';
child.stdout.on('data', data => output += data);
child.stderr.on('data', data => metrics += data);
const timer = setTimeout(() => child.kill(), 120000);
child.stdin.end(JSON.stringify(request) + '\n');
child.on('close', code => {
  clearTimeout(timer);
  const result = { date: new Date().toISOString(), elapsedMs: performance.now() - started, completed: code === 0 && !!output, outputBytes: Buffer.byteLength(output), metrics: metrics ? JSON.parse(metrics) : null, exitCode: code };
  if (result.completed) { const value = JSON.parse(output); if (value.error) throw new Error(value.error); writeFileSync('docs/performance/engine-stress-complete-result.json', output); }
  writeFileSync('docs/performance/engine-stress-measurement.json', JSON.stringify(result, null, 2));
  console.log(result);
});
