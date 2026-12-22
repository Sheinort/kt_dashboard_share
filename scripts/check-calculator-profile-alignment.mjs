import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer, preview } from 'vite';
import { chromiumLaunchOptions, loadPlaywright } from './playwright-runtime.mjs';

// Headless only: never launches or focuses a visible desktop window.
const { chromium } = loadPlaywright();
const args = process.argv.slice(2);
const production = args.includes('--preview');
const output = resolve(args.find(arg => !arg.startsWith('--')) ?? `artifacts/calculator-ui-runs/profile-alignment-${Date.now()}`);
await mkdir(output, { recursive: false });
const config = { host: '127.0.0.1', port: 0, open: false };
const server = production
  ? await preview({ preview: config, logLevel: 'error' })
  : await createServer({ server: config, logLevel: 'error' });
let browser;
const samples = [];
const failures = [];
try {
  if (!production) await server.listen();
  const address = server.httpServer.address();
  browser = await chromium.launch(chromiumLaunchOptions({ headless: true }));
  const page = await browser.newPage({ viewport: { width: 1420, height: 900 } });
  await page.goto(`http://127.0.0.1:${address.port}/calculator.html`);
  await page.locator('.calculator-shoot-columns').first().waitFor();
  for (const mode of ['shoot', 'fight']) {
    if (mode === 'fight') {
      await page.locator('.calculator-mode-toggle .calculator-pill-toggle').click();
      await page.locator('.calculator-fight-columns').first().waitFor();
    }
    for (const width of [1420, 1421, 1902, 1903, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const sample = await page.evaluate(({ mode, width }) => {
        const columns = document.querySelector(`.calculator-${mode}-columns`);
        const panels = [...columns.children].filter(node => node.classList.contains('calculator-profile-panel'));
        const box = node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; };
        const profiles = panels.map(node => ({
          panel: box(node), title: box(node.querySelector('.calculator-profile-title')),
          search: box(node.querySelector('.calculator-profile-search-row')),
          searchInput: box(node.querySelector('.calculator-profile-search-row input')),
          reroll: box(node.querySelector('.calculator-reroll-trigger')),
          rules: box(node.querySelector('.calculator-rule-trigger')),
          tracks: getComputedStyle(node).gridTemplateColumns,
        }));
        const dividerStyle = getComputedStyle(panels[1], '::before');
        return { mode, width, columns: box(columns), profiles, divider: profiles[1].panel.left + parseFloat(dividerStyle.left) };
      }, { mode, width });
      samples.push(sample);
      const close = (a, b, label) => { if (Math.abs(a - b) > 1) failures.push(`${mode} ${width}: ${label}: ${a} vs ${b}`); };
      const [left, right] = sample.profiles;
      close(left.panel.width, right.panel.width, 'equal profile panels');
      close(left.search.width, right.search.width, 'equal search widths');
      close(left.searchInput.width, right.searchInput.width, 'equal visible input widths');
      close(left.reroll.width, right.reroll.width, 'equal reroll widths');
      close(left.rules.width, right.rules.width, 'equal rule widths');
      close(left.rules.left - left.panel.left, right.rules.left - right.panel.left, 'aligned secondary-row split');
      close(sample.divider, (sample.columns.left + sample.columns.right) / 2, 'centred divider');
      for (const profile of sample.profiles) {
        close(profile.title.left, profile.panel.left, 'heading aligned to panel');
        close(profile.search.left, profile.panel.left, 'search aligned to panel left');
        close(profile.search.right, profile.panel.right, 'search aligned to panel right');
      }
      await page.screenshot({ path: resolve(output, `${mode}-${width}.png`) });
    }
  }
} finally {
  await browser?.close();
  if (production) await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
  else await server.close();
  await writeFile(resolve(output, 'report.json'), JSON.stringify({ headless: true, production, samples, failures }, null, 2));
}
console.log(JSON.stringify({ output, samples: samples.length, failures }, null, 2));
assert.equal(failures.length, 0, 'Profile alignment checks failed; see report.');
