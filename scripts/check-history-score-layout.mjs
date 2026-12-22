// Focused rendered CSS regression check; not a native application smoke test.
// Run from the project root after npm ci and npm run qa:install:
// node scripts/check-history-score-layout.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { loadPlaywright, chromiumLaunchOptions } from './playwright-runtime.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cssPaths = ['ui-colors.css', 'ui-style-config.css', 'base.css', 'dashboard.css'];
const css = cssPaths.map(name => fs.readFileSync(path.join(root, 'src/app', name), 'utf8')).join('\n');
const artifacts = path.join(root, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const output = fs.mkdtempSync(path.join(artifacts, 'history-score-layout-'));
const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const operations = [
  [['Kill Op', 3], ['Martyrs', 6], ['Stake Claim', 4]],
  [['Tac Op', 2], ['Steal Intelligence', 5], ['Transmission', 6]],
  [['Crit Op', 1], ['A deliberately very long operation name to exercise ellipsis', 6], ['A deliberately very long critical operation name', 0]],
];
// Use the same row/cell markup and complete production stylesheets. No app
// persistence is mocked or accessed; the content is a synthetic CSS fixture.
const rows = operations.map(cells => `<div class="match-entry"><div class="match-row"><span class="result result--win">WIN</span><strong>19–4</strong><span class="team-cell">Sanctifiers</span><span class="opponent-cell">Deathwatch</span><span class="map-cell">Volkus</span>${cells.map(([name, score]) => `<span class="history-op-cell"><span>${escape(name)}</span><b>${score}</b></span>`).join('')}<span>6</span><span class="match-date-cell">09/19</span><button class="icon-button" aria-label="Edit match">✎</button></div></div>`).join('');
const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><main class="app-shell"><div class="match-list">${rows}</div></main></body></html>`;
async function measurements(page) {
  return page.locator('.history-op-cell').evaluateAll(cells => cells.map(cell => {
    const label = cell.querySelector('span'), score = cell.querySelector('b');
    const box = element => element.getBoundingClientRect();
    const textBox = element => { const range = document.createRange(); range.selectNodeContents(element); return range.getBoundingClientRect(); };
    const labelBox = box(label), scoreBox = box(score), cellBox = box(cell);
    const truncated = label.scrollWidth > label.clientWidth + 1;
    const visibleNameRight = truncated ? labelBox.right : Math.min(labelBox.right, textBox(label).right);
    return {
      name: label.textContent, truncated,
      actualGap: textBox(score).left - visibleNameRight,
      expectedGap: Number.parseFloat(getComputedStyle(cell).columnGap),
      centerOffset: Math.abs((labelBox.top + labelBox.bottom - scoreBox.top - scoreBox.bottom) / 2),
      scoreContained: scoreBox.right <= cellBox.right + 0.5 && scoreBox.left >= cellBox.left - 0.5,
    };
  }));
}
const { chromium } = loadPlaywright();
const browser = await chromium.launch(chromiumLaunchOptions({ headless: true }));
const checks = [];
let negativeControlDetected = false;
try {
  for (const deviceScaleFactor of [1, 2]) for (const width of [1600, 1479, 1100, 800, 480]) {
    const context = await browser.newContext({ viewport: { width, height: 360 }, deviceScaleFactor });
    try {
      const page = await context.newPage();
      await page.setContent(html);
      await page.evaluate(() => document.fonts.ready);
      const results = await measurements(page);
      for (const result of results) {
        assert(Math.abs(result.actualGap - result.expectedGap) <= 0.75, `${width}px @${deviceScaleFactor}: score too far from ${result.name}: ${result.actualGap}px`);
        assert(result.centerOffset <= 0.5, `Vertical centering changed: ${result.name}`);
        assert(result.scoreContained, `Score clipped: ${result.name}`);
      }
      assert(results.some(result => result.truncated), 'Long-name truncation was not exercised.');
      await page.screenshot({ path: path.join(output, `${width}px-${deviceScaleFactor}x.png`) });
      checks.push({ width, deviceScaleFactor, results });
      if (!negativeControlDetected && width === 1479 && deviceScaleFactor === 1) {
        await page.addStyleTag({ content: '.history-op-cell > span { flex: 1 1 auto; } .history-op-cell > b { flex: 0 0 2ch; text-align: right; }' });
        const oldLayout = await measurements(page);
        negativeControlDetected = oldLayout.some(result => !result.truncated && result.actualGap > result.expectedGap + 2);
        assert(negativeControlDetected, 'Negative control did not detect the previous stretched-name layout.');
      }
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
const report = { kind: 'history-score-layout', stylesheetSha256: createHash('sha256').update(css).digest('hex'), negativeControlDetected, checks, nativeSmokePerformed: false };
fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ output, viewports: checks.length, measuredCells: checks.reduce((sum, check) => sum + check.results.length, 0), negativeControlDetected }, null, 2));
