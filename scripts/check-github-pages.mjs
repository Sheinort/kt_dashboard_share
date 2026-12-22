#!/usr/bin/env node
// Smoke-check a built Pages folder under a repository-like URL prefix.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { once } from 'node:events';
import { chromiumLaunchOptions, loadPlaywright } from './playwright-runtime.mjs';

const root = resolve(process.argv[2] ?? 'github-pages-site');
const prefix = '/example-repository/';
const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.wasm':'application/wasm', '.svg':'image/svg+xml', '.json':'application/json' };
const { chromium } = loadPlaywright();
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (!pathname.startsWith(prefix)) { res.writeHead(404).end(); return; }
    const relative = decodeURIComponent(pathname.slice(prefix.length)) || 'index.html';
    const path = resolve(join(root, relative));
    if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': mime[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404).end(); }
});
let browser;
try {
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}${prefix}`;
  browser = await chromium.launch(chromiumLaunchOptions({ headless: true }));
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  const dashboard = await context.newPage();
  await dashboard.goto(base, { waitUntil: 'domcontentloaded' });
  await dashboard.getByText(/Open the desktop app to use local storage/).waitFor();
  if (!(await dashboard.getByRole('button', { name: 'Add match' }).isDisabled())) throw new Error('Browser preview unexpectedly enables match persistence.');
  const popupPromise = context.waitForEvent('page');
  await dashboard.getByRole('button', { name: 'Calculator', exact: true }).click();
  const calculator = await popupPromise;
  await calculator.waitForURL(url => url.pathname === `${prefix}calculator.html`);
  await calculator.waitForFunction(() => document.querySelector('[data-calculation-state]')?.dataset.calculationState === 'complete', null, { timeout: 90000 });
  const attack = calculator.getByRole('combobox', { name: 'Attack dice', exact: true }).first();
  await attack.fill('5'); await attack.press('Tab');
  await calculator.waitForFunction(() => document.querySelector('[data-calculation-state]')?.dataset.calculationState === 'complete', null, { timeout: 90000 });
  if (await attack.inputValue() !== '5') throw new Error('Calculator input did not update.');
  await calculator.locator('.calculator-mode-toggle .calculator-pill-toggle').click();
  await calculator.waitForFunction(() => document.querySelector('[data-calculation-state]')?.dataset.calculationState === 'complete', null, { timeout: 90000 });
  await calculator.getByRole('heading', { name: 'Fighter', exact: true }).first().waitFor();
  const direct = await context.newPage();
  await direct.goto(`${base}calculator.html`, { waitUntil: 'domcontentloaded' });
  await direct.waitForFunction(() => document.querySelector('[data-calculation-state]')?.dataset.calculationState === 'complete', null, { timeout: 90000 });
  if (errors.length) throw new Error(`Page errors: ${errors.join('; ')}`);
  console.log(JSON.stringify({ passed: true, prefix, dashboardPreview: true, calculatorPopup: true, directCalculator: true, wasmCalculation: true, fightMode: true, errors }, null, 2));
} finally {
  if (browser) await browser.close();
  await new Promise(resolveClose => server.close(resolveClose));
}
