import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { chromiumLaunchOptions, loadPlaywright } from '../playwright-runtime.mjs';

// Run via computer_use: this launches a real browser and owns its server/browser cleanup.
const { chromium } = loadPlaywright();
const phase = process.argv[2] || 'after';
const production = phase === 'production';
const out = 'artifacts/calculator-large-screen';
mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', ...(production ? ['preview'] : []), '--port', '1437', '--strictPort'], { stdio: 'pipe' });
let browser;
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch('http://127.0.0.1:1437/calculator.html')).ok) break; } catch {}
    if (i === 100) throw new Error('Vite unavailable');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launch(chromiumLaunchOptions({ headless: false }));
  const page = await browser.newPage({ viewport: { width: 1420, height: 900 }, deviceScaleFactor: 1 });
  await page.addInitScript(() => {
    const OriginalWorker = window.Worker;
    window.__calculationRequests = 0;
    window.Worker = class extends OriginalWorker {
      postMessage(message, ...args) {
        if (message?.tab) window.__calculationRequests++;
        return super.postMessage(message, ...args);
      }
    };
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:1437/calculator.html');
  await page.locator('[data-calculation-state="complete"]').waitFor({ timeout: 60000 });
  const setGrowth = enabled => page.evaluate(enabled => {
    for (const style of document.querySelectorAll('style[data-vite-dev-id]')) {
      if (style.dataset.viteDevId.endsWith('/calculator-large-screen.css')) style.sheet.disabled = !enabled;
    }
  }, enabled);
  if (phase === 'baseline') await setGrowth(false);
  const report = [];
  const measure = () => page.evaluate(() => {
    const selectors = ['.calculator-layout', '.calculator-tabs', '.calculator-dice-host', '.calculator-main', '.calculator-attacks-zone', '.calculator-form-stack', '.calculator-results-zone', '.calculator-tab', '.calculator-profile-combobox > input', '.calculator-compact-stat .calculator-value-combobox > input', '.calculator-reroll-trigger', '.calculator-rule-trigger', '.calculator-result-bar', '.calculator-health-bar', '.calculator-dice-line input'];
    return Object.fromEntries(selectors.map(selector => {
      const el = document.querySelector(selector);
      if (!el) return [selector, null];
      const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
      return [selector, { x: r.x, y: r.y, width: r.width, height: r.height, font: s.fontSize, lineHeight: s.lineHeight, padding: s.padding, grid: s.gridTemplateColumns }];
    }));
  });
  for (const mode of ['shoot', 'fight']) {
    if (mode === 'fight') {
      await page.getByRole('button', { name: 'Shoot', exact: true }).click();
      await page.locator('[data-calculation-state="complete"]').waitFor({ timeout: 60000 });
    }
    const requestCount = await page.evaluate(() => window.__calculationRequests);
    for (const [width, height] of [[1420,900],[1280,900],[1243,900],[1242,900],[1241,900],[901,900],[900,900],[899,900],[761,900],[760,900],[759,900],[800,700],[480,360],[1421,900],[1600,900],[1920,1080],[2560,1440],[1600,600]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(120);
      const metrics = await measure();
      assert.equal(await page.evaluate(() => window.__calculationRequests), requestCount, 'Resize caused calculation');
      if (!production && phase !== 'baseline' && width <= 1420) {
        await setGrowth(false);
        assert.deepEqual(await measure(), metrics, `Leaked styles at ${width}`);
        await setGrowth(true);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      assert.equal(overflow, false, `${mode} ${width}: page overflow`);
      report.push({ mode, width, height, dpr: 1, metrics });
      if ([1420,1600,1920,2560,480].includes(width)) await page.screenshot({ path: `${out}/${phase}-${mode}-${width}x${height}.png` });
    }
  }
  writeFileSync(`${out}/${phase}.json`, JSON.stringify(report, null, 2));
  if (phase !== 'baseline') {
    const before = JSON.parse(readFileSync(`${out}/${production ? 'after' : 'baseline'}.json`, 'utf8'));
    // CSS minification rounds coefficients; allow <0.001px computed-style noise.
    const rounded = value => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'string' ? item.replace(/-?\d+\.\d+/g, number => Number(number).toFixed(3)) : item));
    if (production) assert.deepEqual(rounded(report), rounded(before), 'Production and development layout differ');
    for (const row of report.filter(row => row.width <= 1420)) {
      const previous = before.find(b => b.mode === row.mode && b.width === row.width && b.height === row.height);
      assert.deepEqual(row.metrics, previous.metrics, `Base-or-smaller changed: ${row.mode} ${row.width}`);
    }
    for (const mode of production ? [] : ['shoot', 'fight']) {
      const old = before.find(r => r.mode === mode && r.width === 2560).metrics;
      const now = report.find(r => r.mode === mode && r.width === 2560).metrics;
      assert.ok(now['.calculator-tabs'].width > old['.calculator-tabs'].width);
      assert.ok(now['.calculator-results-zone'].width < old['.calculator-results-zone'].width);
      assert.ok(now['.calculator-form-stack'].width > old['.calculator-form-stack'].width);
      assert.ok(now['.calculator-health-bar'].height > old['.calculator-health-bar'].height);
    }
  }
  if (phase !== 'baseline') {
    await page.setViewportSize({ width: 2560, height: 1440 });
    // Demand states: many tabs, a long title, multiple attacks and expanded results.
    for (let i = 0; i < 8; i++) await page.getByRole('button', { name: 'Add calculator tab', exact: true }).click();
    const active = page.getByRole('tab', { selected: true });
    await active.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
    await page.getByRole('textbox', { name: 'Tab name', exact: true }).fill('A deliberately long calculator title to check truncation and close access');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await page.locator('[data-calculation-state="complete"]').waitFor({ timeout: 60000 });
    await page.locator('.calculator-intermediate-results > summary').click();
    for (const [width, height] of [[2560,1440],[1920,1080],[1600,600],[1420,900],[2560,1440]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(200);
      assert.equal(await page.getByRole('combobox', { name: 'Attack use count' }).count(), 2);
      assert.equal(await page.getByRole('tab').count(), 9);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.screenshot({ path: `${out}/stress-${width}x${height}.png` });
    }
    // Dropdown placement must follow the larger trigger and stay within viewport.
    await page.locator('.calculator-rule-trigger').first().click();
    const menu = page.locator('.calculator-rule-menu');
    await menu.waitFor();
    const bounds = await menu.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 2560 && bounds.y + bounds.height <= 1440);
    await page.screenshot({ path: `${out}/stress-rules-2560.png` });
    await page.keyboard.press('Escape');
    // Opt-in touch layout is not affected, even on a large desktop.
    await page.locator('.calculator-workspace').evaluate(el => el.classList.add('calculator-workspace--mobile-layout'));
    const touchBefore = await measure();
    if (!production) {
      await setGrowth(false);
      assert.deepEqual(await measure(), touchBefore, 'Touch layout changed');
    }
  }
  assert.deepEqual(errors, []);
  console.log(`${phase}: ${report.length} viewport/mode checks passed; screenshots and metrics: ${out}`);
} finally {
  await browser?.close();
  server.kill();
  await new Promise(resolve => { if (server.exitCode !== null) resolve(); else server.once('exit', resolve); });
}
