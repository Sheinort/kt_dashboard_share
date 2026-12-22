import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { chromiumLaunchOptions, loadPlaywright } from '../playwright-runtime.mjs';
const { chromium } = loadPlaywright();
const dev = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', '1433', '--strictPort'], { stdio: 'pipe' });
const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '1432', '--strictPort'], { stdio: 'pipe' });
let browser;
async function ready(url) {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Server unavailable: ${url}`);
}
function compare(a, b, path = '') {
  if (typeof a === 'number') { assert.ok(Math.abs(a - b) < 1e-8, `${path}: ${a} / ${b}`); return; }
  if (a && typeof a === 'object') {
    for (const key of Object.keys(a)) if (!['sourceIndex', 'useNumber'].includes(key)) compare(a[key], b[key], `${path}.${key}`);
  } else assert.equal(a, b, path);
}
try {
  await Promise.all([ready('http://127.0.0.1:1433/calculator.html'), ready('http://127.0.0.1:1432/calculator.html')]);
  browser = await chromium.launch(chromiumLaunchOptions({ headless: true }));
  const devPage = await browser.newPage(); await devPage.goto('http://127.0.0.1:1433/calculator.html');
  const fixtures = await devPage.evaluate(async () => {
    const { createDefaultCalculatorTab } = await import('/src/domain/calculator/defaults.ts');
    const { toReferenceRequest } = await import('/src/domain/calculator/reference-adapter.ts');
    const cases = [];
    for (const ids of [['halveFirstReceivedDamage'], ['ignoreFirstNormalDamage'], ['ignoreAnyDamage'], ['halveFirstReceivedDamage', 'ignoreFirstNormalDamage']]) {
      const tab = createDefaultCalculatorTab(ids.join('-')); tab.shoot.targetHealth = 25;
      const attack = tab.shoot.attacks[0]; attack.useCount = 3;
      Object.assign(attack.attacker, { attack: 1, hit: 6, accurate: 1, piercing: 2, normalDamage: 4, criticalDamage: 4 });
      attack.target.rules.push(...ids.map(id => ({ id })));
      cases.push({ tab, request: toReferenceRequest(tab) });
    }
    for (const refresh of [true, false]) {
      const tab = structuredClone(cases[0].tab); tab.id = `refresh-${refresh}`;
      tab.shoot.attacks[0].useCount = 1;
      tab.shoot.attacks.push(...[1, 2].map(index => ({ ...structuredClone(tab.shoot.attacks[0]), id: `row-${index}`, target: { ...structuredClone(tab.shoot.attacks[0].target), rules: refresh ? [{ id: 'halveFirstReceivedDamage' }] : [] } })));
      cases.push({ tab, request: toReferenceRequest(tab) });
    }
    const fight = createDefaultCalculatorTab('fight'); fight.mode = 'fight'; fight.fight.fighterHealth = fight.fight.retaliatorHealth = 25;
    const section = fight.fight.fights[0]; section.useCount = 3;
    for (const side of ['fighter', 'retaliator']) {
      Object.assign(section[side], { attack: 1, hit: 2, normalDamage: 4, criticalDamage: 4 });
      section[side].rules.push({ id: 'halveFirstReceivedDamage' }, { id: 'ignoreAnyDamage' });
    }
    cases.push({ tab: fight, request: toReferenceRequest(fight) });
    const max = createDefaultCalculatorTab('max'); max.shoot.targetHealth = 25;
    const attack = max.shoot.attacks[0]; attack.useCount = 10;
    attack.target.rules.push({ id: 'halveFirstReceivedDamage' }, { id: 'ignoreAnyDamage' }, { id: 'ignoreFirstNormalDamage' });
    max.shoot.attacks.push(...[1, 2, 3, 4].map(index => ({ ...structuredClone(attack), id: `max-${index}` })));
    cases.push({ tab: max, request: toReferenceRequest(max) });
    return cases;
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:1432/calculator.html');
  const report = JSON.parse(readFileSync('dist/bundle-report.json', 'utf8'));
  const workerUrl = '/' + report.workers.find(w => w.fileName.includes('calculator.worker')).fileName;
  for (const fixture of fixtures) {
    const native = spawnSync('crates/calculator-engine/target/release/calculator-json.exe', [], { input: JSON.stringify(fixture.request) + '\n', encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024 });
    assert.equal(native.status, 0, native.error?.message || native.stderr);
    const nativeResult = JSON.parse(native.stdout);
    const start = Date.now();
    const result = await page.evaluate(({ workerUrl, tab }) => new Promise((resolve, reject) => {
      const worker = new Worker(workerUrl, { type: 'module' });
      const timer = setTimeout(() => { worker.terminate(); reject(new Error('Worker timeout')); }, 30000);
      worker.onerror = event => { clearTimeout(timer); worker.terminate(); reject(new Error(event.message)); };
      worker.onmessage = event => {
        if (event.data.type === 'ready') { worker.postMessage({ requestId: tab.id, tab }); return; }
        clearTimeout(timer); worker.terminate(); resolve(event.data);
      };
    }), { workerUrl, tab: fixture.tab });
    assert.equal(result.ok, true, JSON.stringify(result)); compare(nativeResult.display, result.display);
    if (fixture.expected !== undefined) assert.ok(Math.abs(result.display.expectedDamage - fixture.expected) < 1e-8);
    console.log(`${fixture.tab.id}: native/WASM agreement, ${result.display.sections.length} uses, ${Date.now() - start} ms`);
  }
  const count = page.getByRole('combobox', { name: 'Attack use count' });
  await count.fill('3'); await count.press('Enter'); await assert.equal(await count.inputValue(), '×3');
  await page.locator('.calculator-intermediate-results > summary').click();
  await page.getByRole('heading', { name: / - 3$/ }).waitFor();
  await page.locator('#shoot-attack-1-target-rules').click();
  await page.locator('#shoot-attack-1-target-rule-halveFirstReceivedDamage').click();
  await page.locator('#shoot-attack-1-target-rules').click();
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  assert.match(await page.locator('#shoot-attack-2-target-rules').innerText(), /↻/);
  for (const width of [1280, 591, 360]) {
    await page.setViewportSize({ width, height: 900 });
    const metrics = await page.locator('.calculator-section-actions').first().evaluate(block => {
      const input = block.querySelector('input'); const reset = block.querySelector('.calculator-reset-section');
      const a = input.getBoundingClientRect(); const b = reset.getBoundingClientRect();
      const style = getComputedStyle(input); const other = getComputedStyle(reset);
      return { height: a.height, buttonHeight: b.height, gap: b.left - a.right, font: style.fontSize, buttonFont: other.fontSize, radius: style.borderRadius, right: block.getBoundingClientRect().right };
    });
    assert.equal(metrics.height, metrics.buttonHeight); assert.equal(metrics.font, metrics.buttonFont);
    assert.equal(metrics.radius, '0px'); assert.ok(metrics.gap >= -1.1 && metrics.gap <= 0.1); assert.ok(metrics.right <= width);
    console.log(`Layout ${width}px: ${JSON.stringify(metrics)}`);
  }
  await page.setViewportSize({ width: 591, height: 900 });
  if (process.env.ATTACK_USES_SCREENSHOT) await page.screenshot({ path: process.env.ATTACK_USES_SCREENSHOT, fullPage: true });
  // Deleting the only enabled row must leave the disabled survivor usable.
  await page.locator('label:has(#shoot-attack-1-enabled)').click();
  await page.getByRole('button', { name: 'Delete', exact: true }).nth(1).click();
  await page.locator('[data-calculation-state="complete"]').waitFor();
  assert.equal(await page.getByRole('combobox', { name: 'Attack use count' }).count(), 1);
  assert.equal(await page.getByRole('combobox', { name: 'Attack use count' }).isDisabled(), false);
  assert.equal(await page.getByText(/At least one shooting attack must be enabled/).count(), 0);
  await page.getByRole('button', { name: 'Shoot', exact: true }).click();
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await page.locator('label:has(#fight-1-enabled)').click();
  await page.getByRole('button', { name: 'Delete', exact: true }).nth(1).click();
  await page.locator('[data-calculation-state="complete"]').waitFor();
  assert.equal(await page.getByRole('combobox', { name: 'Attack use count' }).count(), 1);
  assert.equal(await page.getByRole('combobox', { name: 'Attack use count' }).isDisabled(), false);
  assert.equal(await page.getByText(/At least one fight must be enabled/).count(), 0);
  console.log('Disable-first/delete-second succeeds in both Shoot and Fight.');
  assert.deepEqual(errors, []);
  console.log('Browser UI and attack-use regressions passed.');
} finally { await browser?.close(); dev.kill(); preview.kill(); }
