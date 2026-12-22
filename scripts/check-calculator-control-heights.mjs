import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer, preview } from 'vite';
import { chromiumLaunchOptions, loadPlaywright } from './playwright-runtime.mjs';

// Headless only; this check does not interact with desktop windows.
const { chromium } = loadPlaywright();
const recordOnly = process.argv.includes('--record-only');
const production = process.argv.includes('--preview');
const output = resolve(`artifacts/calculator-ui-runs/control-heights-${Date.now()}`);
await mkdir(output, { recursive: false });
const config = { host: '127.0.0.1', port: 0, open: false };
const server = production
  ? await preview({ preview: config, logLevel: 'error' })
  : await createServer({ server: config, logLevel: 'error' });
let browser;
const samples = [], failures = [], lethalProbes = [], typographyProbes = [];
try {
  if (!production) await server.listen();
  browser = await chromium.launch(chromiumLaunchOptions({ headless: true }));
  const page = await browser.newPage({ viewport: { width: 2560, height: 900 } });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/calculator.html`);
  await page.locator('.calculator-shoot-columns').first().waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const preference = page.getByRole('switch', { name: /Special rules as a list/ });
  if (await preference.getAttribute('aria-checked') === 'true') await preference.click();
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  await page.locator('.calculator-rule-button-groups').first().waitFor();
  for (const presentation of ['buttons', 'list']) {
    if (presentation === 'list') {
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('switch', { name: /Special rules as a list/ }).click();
      await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    }
  for (const mode of ['shoot', 'fight']) {
    if ((await page.locator('.calculator-mode-toggle .calculator-pill-toggle').getAttribute('aria-label')).toLowerCase() !== mode) {
      await page.locator('.calculator-mode-toggle .calculator-pill-toggle').click();
      await page.locator(`.calculator-${mode}-columns`).first().waitFor();
    }
    for (const width of [320, 480, 800, 1100, 1420, 1421, 1600, 1902, 1903, 1920, 1989, 1990, 1991, 1992, 2200, 2560, 3200]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const sample = await page.evaluate(({ width, mode }) => {
        const root = document.querySelector(`.calculator-${mode}-columns`).closest('.calculator-sequence-section');
        const selector = '.calculator-profile-combobox > input, .calculator-compact-stat:not(.calculator-mode-stat) > .calculator-value-combobox > input, .calculator-damage-control > .calculator-value-combobox > input, .calculator-field.calculator-toggle-field, .calculator-field.calculator-rule-mode-stat:not(.calculator-lethal-stat), .calculator-state-button, .calculator-rule-control-tile, .calculator-reroll-trigger, .calculator-rule-trigger, .calculator-fight-strategy-field select, .calculator-swap-sides-button, .calculator-section-actions > button, .calculator-section-actions .calculator-use-count, .calculator-mode-toggle .calculator-pill-toggle, .calculator-checkbox';
        const controls = [...root.querySelectorAll(selector)].filter(node => node.getBoundingClientRect().width > 0).map(node => {
          const rect = node.getBoundingClientRect();
          const panel = node.closest('.calculator-profile-panel')?.getBoundingClientRect();
          return { name: node.getAttribute('aria-label') ?? node.textContent.trim() ?? node.className, classes: node.className, width: rect.width, height: rect.height, scrollHeight: node.scrollHeight, clientHeight: node.clientHeight, contained: !panel || (rect.left >= panel.left - 0.5 && rect.right <= panel.right + 0.5) };
        });
        const flow = root.querySelector('.calculator-rule-button-groups');
        const fontSize = (node) => node ? getComputedStyle(node).fontSize : null;
        const strategy = root.querySelector('.calculator-fight-strategy-field select');
        const reductions = [...root.querySelectorAll('.calculator-rule-mode-stat')].map(node => {
          const field = node.getBoundingClientRect(), label = node.querySelector('.calculator-toggle-field-label').getBoundingClientRect();
          return (label.top + label.bottom - field.top - field.bottom) / 2;
        });
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        const strategyStyle = strategy ? getComputedStyle(strategy) : null;
        if (context && strategyStyle) context.font = strategyStyle.font;
        const strategyOptions = strategy && context ? [...strategy.options].map(option => ({
          label: option.textContent.trim(), disabled: option.disabled,
          textWidth: context.measureText(option.textContent.trim()).width,
          availableWidth: strategy.clientWidth - parseFloat(strategyStyle.paddingLeft) - parseFloat(strategyStyle.paddingRight) - 20,
        })) : [];
        return { width, mode, controls, reductions, compact: getComputedStyle(root.querySelector('.calculator-profile-panel')).display === 'grid',
          fonts: {
            statLabel: fontSize(root.querySelector('.calculator-compact-stat:not(.calculator-mode-stat) > span:first-child')),
            profileSearch: fontSize(root.querySelector('.calculator-profile-combobox > input')),
            statValue: fontSize(root.querySelector('.calculator-compact-stat:not(.calculator-mode-stat) > .calculator-value-combobox > input')),
            modeLabel: fontSize(root.querySelector('.calculator-toggle-field-label')),
            stateButton: fontSize(root.querySelector('.calculator-state-button')),
            reroll: fontSize(root.querySelector('.calculator-reroll-trigger:not(.calculator-rule-trigger)')),
            strategy: fontSize(strategy),
            diceValue: fontSize(document.querySelector('.calculator-dice-line .calculator-value-combobox > input')),
            tabTitle: fontSize(document.querySelector('.calculator-tab-title > span:not(.calculator-tab-icon)')),
            resultHeader: fontSize(document.querySelector('.calculator-results .calculator-fight-section-table thead th')),
            resultValue: fontSize(document.querySelector('.calculator-results .calculator-fight-section-table tbody td')),
            strategyOptions,
          },
          toggleLabels: [...root.querySelectorAll('.calculator-toggle-field-label')].map(node => ({
            label: node.textContent.trim(), fontSize: fontSize(node), width: node.clientWidth,
            scrollWidth: node.scrollWidth, fits: node.scrollWidth <= node.clientWidth + 1,
          })),
          tabsTrack: parseFloat(getComputedStyle(document.querySelector('.calculator-layout')).gridTemplateColumns.split(' ')[0]),
          resultsTrack: (() => {
            const tracks = getComputedStyle(document.querySelector('.calculator-main')).gridTemplateColumns.split(' ').map(parseFloat);
            return tracks.length === 4 ? tracks.slice(2).reduce((a, b) => a + b, 0) : tracks.at(-1);
          })(),
          ruleRowGap: flow ? parseFloat(getComputedStyle(flow).rowGap) : null,
          profileRowGap: parseFloat(getComputedStyle(root.closest('.calculator-form-stack')).getPropertyValue('--calculator-profile-row-gap')),
        };
      }, { width, mode });
      sample.attackContentWidth = await page.locator('.calculator-attacks-zone').evaluate(node => new Promise(resolve => {
        const observer = new ResizeObserver(entries => {
          const entry = entries[0];
          resolve(entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width);
          observer.disconnect();
        });
        observer.observe(node);
      }));
      sample.presentation = presentation;
      samples.push(sample);
      const expectedFontRamp = (minimum, intercept, slope, maximum) => Math.max(minimum, Math.min(maximum, intercept + slope * sample.attackContentWidth / 100));
      const expectedFonts = width > 1420
        ? { statLabel: 11.8, profileSearch: 13.8, statValue: 13.8, modeLabel: 12.4, stateButton: mode === 'fight' && presentation === 'list' ? null : 12.8, reroll: 12.8, strategy: mode === 'fight' ? 12.8 : null }
        : sample.attackContentWidth >= 560
          ? { statLabel: expectedFontRamp(11, 4.88, 1.09, 12.6), profileSearch: expectedFontRamp(13, 6.88, 1.09, 14.4), statValue: expectedFontRamp(13, 6.88, 1.09, 14.4), modeLabel: expectedFontRamp(12, 8.94, 0.55, 12.6), stateButton: mode === 'fight' && presentation === 'list' ? null : expectedFontRamp(12, 5.88, 1.09, 13.5), reroll: expectedFontRamp(12, 5.88, 1.09, 13.5), strategy: mode === 'fight' ? expectedFontRamp(12, 5.88, 1.09, 13.5) : null }
          : { statLabel: 11, profileSearch: 13, statValue: 13, modeLabel: 12, stateButton: mode === 'fight' && presentation === 'list' ? null : 12, reroll: 12, strategy: mode === 'fight' ? 12 : null };
      const expected = width < 1420 ? sample.controls.find(item => item.name === 'Attack dice').height : 31.04 + Math.max(0, Math.min(1, (width - 1420) / (2560 - 1420))) * 6;
      for (const [role, target] of Object.entries(expectedFonts)) {
        if (target === null) continue;
        const measured = Number.parseFloat(sample.fonts[role]);
        if (!recordOnly && (!Number.isFinite(measured) || Math.abs(measured - target) > 0.08)) failures.push({ mode, width, presentation, error: `unexpected ${role} font size`, expected: target, actual: sample.fonts[role], attackContentWidth: sample.attackContentWidth });
      }
      if (!recordOnly && sample.fonts.diceValue) {
        const diceTarget = width > 1420 ? 13.8 : 13;
        if (Math.abs(Number.parseFloat(sample.fonts.diceValue) - diceTarget) > 0.08) failures.push({ mode, width, error: 'unexpected Dice numeric font size', expected: diceTarget, actual: sample.fonts.diceValue });
      }
      if (!recordOnly && sample.fonts.tabTitle && Number.parseFloat(sample.fonts.tabTitle) !== 13) failures.push({ mode, width, error: 'unexpected tab title font size', actual: sample.fonts.tabTitle });
      if (!recordOnly && sample.fonts.resultHeader && Number.parseFloat(sample.fonts.resultHeader) !== 12) failures.push({ mode, width, error: 'unexpected result header font size', actual: sample.fonts.resultHeader });
      if (!recordOnly && sample.fonts.resultValue && Number.parseFloat(sample.fonts.resultValue) !== 13) failures.push({ mode, width, error: 'unexpected result value font size', actual: sample.fonts.resultValue });
      if (!recordOnly && sample.toggleLabels.some(label => !label.fits)) failures.push({ mode, width, presentation, error: 'toggle label text exceeds its button', labels: sample.toggleLabels.filter(label => !label.fits) });
      if (!recordOnly && sample.fonts.strategyOptions.some(option => !option.disabled && option.textWidth > option.availableWidth + 0.5)) failures.push({ mode, width, presentation, error: 'selectable strategy text exceeds its available select width', strategyOptions: sample.fonts.strategyOptions.filter(option => !option.disabled && option.textWidth > option.availableWidth + 0.5) });
      for (const control of sample.controls) {
        if (!recordOnly && Math.abs(control.height - expected) > 0.2) failures.push({ mode, width, expected, control });
        if (!recordOnly && (control.classes.includes('calculator-swap-sides-button') || control.classes.split(' ').includes('calculator-checkbox')) && Math.abs(control.width - control.height) > 0.1) failures.push({ mode, width, error: 'control is not square', control });
        const statWidth = sample.controls.find(item => item.name === 'Attack dice')?.width;
        if (!recordOnly && ['Normal damage', 'Critical damage'].includes(control.name) && Math.abs(control.width - statWidth) > 0.1) failures.push({ mode, width, error: 'DMG width differs from A/WS', control, statWidth });
        if (!recordOnly && !control.contained) failures.push({ mode, width, error: 'control exceeds profile bounds', control });
        if (!recordOnly && control.scrollHeight > control.clientHeight + 1) failures.push({ mode, width, error: 'clipped content', control });
      }
      if (!recordOnly) {
        for (const delta of sample.reductions) assert(Math.abs(delta) < 0.2, `Reduce label off-centre: ${mode} ${width} ${delta}`);
        if (presentation === 'buttons') assert.equal(sample.ruleRowGap, sample.profileRowGap);
        if (width > 1420) assert.equal(sample.compact, sample.attackContentWidth >= 1140);
        if (width >= 1420) {
          assert(Math.abs(sample.tabsTrack - 250 * expected / 31.04) < 0.2, 'Tabs track scaling mismatch.');
          assert(Math.abs(sample.resultsTrack - 434.52 * expected / 31.04) < 0.2, 'Results track scaling mismatch.');
        }
      }
      if (!recordOnly && width === 1991) {
        const inspectToggleLabel = async (locator) => locator.evaluate(node => {
          const rect = node.getBoundingClientRect();
          const field = node.closest('.calculator-mode-stat, .calculator-rule-mode-stat')?.getBoundingClientRect();
          const panel = node.closest('.calculator-profile-panel')?.getBoundingClientRect();
          return {
            text: node.textContent.trim(), fontSize: getComputedStyle(node).fontSize,
            width: node.clientWidth, scrollWidth: node.scrollWidth,
            fits: node.scrollWidth <= node.clientWidth + 1,
            fieldContained: !field || (rect.left >= field.left - 0.5 && rect.right <= field.right + 0.5),
            profileContained: !panel || (rect.left >= panel.left - 0.5 && rect.right <= panel.right + 0.5),
          };
        });
        if (mode === 'shoot') {
          for (const [current, next] of [['Piercing', 'Pierce-Crit'], ['Accurate', 'Acc-Crit']]) {
            await page.getByRole('button', { name: current, exact: true }).click();
            const label = await inspectToggleLabel(page.getByRole('button', { name: next, exact: true }));
            assert(label.fits && label.fieldContained && label.profileContained, `${next} mode label does not fit: ${JSON.stringify(label)}`);
            typographyProbes.push({ mode, presentation, width, ...label });
            await page.getByRole('button', { name: next, exact: true }).click();
          }
        } else {
          const reduction = page.getByRole('button', { name: 'Damage reduction mode', exact: true }).first();
          let current = await reduction.textContent();
          for (let step = 0; step < 3 && !current?.includes('Reduce-Norm'); step += 1) {
            await reduction.click();
            current = await reduction.textContent();
          }
          assert(current?.includes('Reduce-Norm'), 'Could not select Reduce-Norm for the typography fit probe.');
          const label = await inspectToggleLabel(reduction);
          assert(label.fits && label.fieldContained && label.profileContained, `Reduce-Norm label does not fit: ${JSON.stringify(label)}`);
          typographyProbes.push({ mode, presentation, width, ...label });
          await reduction.click();
        }
      }
      if ([1420, 1920, 2560].includes(width)) await page.screenshot({ path: resolve(output, `${presentation}-${mode}-${width}.png`) });
      if (!recordOnly && width === 1920) {
        if (presentation === 'list') await page.getByRole('button', { name: 'Add a rule', exact: true }).first().click();
        const lethal = page.getByRole('combobox', { name: 'Lethal threshold', exact: true }).first();
        const tile = page.locator(presentation === 'buttons' ? '.calculator-rule-button-groups .calculator-rule-control-tile' : '.calculator-rule-menu .calculator-rule-control-tile').first();
        const cycle = page.getByRole('button', { name: 'Cycle Lethal threshold', exact: true }).first();
        for (const threshold of [5, 4, 3, 6]) {
          await cycle.click();
          assert.equal(await lethal.inputValue(), `${threshold}+`);
          lethalProbes.push({ mode, presentation, threshold, kind: 'cycle' });
        }
        const dice = page.getByRole('combobox', { name: 'Attack dice', exact: true }).first();
        const diceBefore = await dice.inputValue();
        for (const threshold of [3, 4, 5, 6]) {
          await lethal.click();
          await page.getByRole('option', { name: `${threshold}+`, exact: true }).click();
          assert.equal(await lethal.inputValue(), `${threshold}+`);
          assert.equal(await tile.getAttribute('data-lethal-active'), String(threshold < 6));
          const appearance = await tile.evaluate(node => {
            const label = node.querySelector('.calculator-lethal-cycle');
            const peer = node.closest('.calculator-rule-button-groups')?.querySelector('.calculator-rule-state-button');
            const input = node.querySelector('input');
            const inputRect = input.getBoundingClientRect(), tileRect = node.getBoundingClientRect();
            return { height: tileRect.height, tileRect: { x: tileRect.x, y: tileRect.y, width: tileRect.width, height: tileRect.height }, inputRect: { x: inputRect.x, y: inputRect.y, width: inputRect.width, height: inputRect.height }, labelFont: getComputedStyle(label).font, peerFont: peer ? getComputedStyle(peer).font : null, inputFits: inputRect.left >= tileRect.left && inputRect.right <= tileRect.right && inputRect.top >= tileRect.top && inputRect.bottom <= tileRect.bottom };
          });
          if (presentation === 'buttons') {
            assert(Math.abs(appearance.height - expected) < 0.2);
            assert.equal(appearance.labelFont, appearance.peerFont);
          } else assert(appearance.height >= 37, 'Dropdown Lethal must retain added padding.');
          assert(appearance.inputFits, `Lethal selector must remain inside the rule face: ${JSON.stringify({ mode, presentation, appearance })}`);
          lethalProbes.push({ mode, presentation, threshold, kind: 'select', ...appearance });
          if (threshold === 4) await page.screenshot({ path: resolve(output, `${presentation}-${mode}-1920-lethal-active.png`) });
        }
        assert.equal(await dice.inputValue(), diceBefore);
        if (presentation === 'list') await page.getByRole('searchbox', { name: 'Search special rules' }).press('Escape');
        const reduction = page.getByRole('button', { name: 'Damage reduction mode', exact: true }).first();
        for (const label of ['Reduce-All', 'Reduce-Norm', 'Reduce-Off']) {
          await reduction.click();
          assert.equal(await reduction.textContent(), label);
          const delta = await reduction.evaluate(node => {
            const text = node.getBoundingClientRect(), field = node.closest('.calculator-rule-mode-stat').getBoundingClientRect();
            return (text.top + text.bottom - field.top - field.bottom) / 2;
          });
          assert(Math.abs(delta) < 0.2, `${label} is not vertically centered.`);
        }
      }
    }
  }
  }
} finally {
  await browser?.close();
  if (production) await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
  else await server.close();
  await writeFile(resolve(output, 'report.json'), JSON.stringify({ headless: true, production, recordOnly, samples, lethalProbes, typographyProbes, failures }, null, 2));
}
console.log(JSON.stringify({ output, samples: samples.length, lethalProbes: lethalProbes.length, typographyProbes: typographyProbes.length, failures }, null, 2));
assert.equal(failures.length, 0, 'Control-height checks failed; see report.');
