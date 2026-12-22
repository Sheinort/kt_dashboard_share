import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer, preview } from 'vite';
import { chromiumLaunchOptions, loadPlaywright } from './playwright-runtime.mjs';

// Headless rendered check for the CSS-only wide vertical-positioning contract.
const { chromium } = loadPlaywright();
const production = process.argv.includes('--preview');
const output = resolve(`artifacts/calculator-ui-runs/dynamic-vertical-position-${Date.now()}`);
await mkdir(output, { recursive: true });
const serverConfig = { host: '127.0.0.1', port: 0, open: false };
const server = production
  ? await preview({ preview: serverConfig, logLevel: 'error' })
  : await createServer({ server: serverConfig, logLevel: 'error' });
let browser;
const samples = [];

try {
  if (!production) await server.listen();
  browser = await chromium.launch(chromiumLaunchOptions({ headless: true }));
  const page = await browser.newPage({ viewport: { width: 2560, height: 1440 } });
  await page.addInitScript(() => {
    window.__dynamicPositionWorkerMessages = [];
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      postMessage(message, ...transfer) {
        window.__dynamicPositionWorkerMessages.push(message && typeof message === 'object' ? message.type ?? 'object' : typeof message);
        return super.postMessage(message, ...transfer);
      }
    };
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/calculator.html`);
  await page.locator('.calculator-form-stack').waitFor();

  const waitLayout = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const waitForCalculation = () => page.waitForFunction(() => document.querySelector('[data-calculation-state="complete"]') !== null, null, { timeout: 30000 });
  const workerMessageCount = () => page.evaluate(() => window.__dynamicPositionWorkerMessages.length);
  const setPresentation = async (presentation) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const preference = page.getByRole('switch', { name: /Special rules as a list/ });
    const shouldBeChecked = presentation === 'list';
    if ((await preference.getAttribute('aria-checked')) !== String(shouldBeChecked)) await preference.click();
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await waitLayout();
  };
  const setMode = async (mode) => {
    const toggle = page.locator('.calculator-mode-toggle .calculator-pill-toggle');
    if ((await toggle.getAttribute('aria-label')).toLowerCase() !== mode) {
      await toggle.click();
      await page.locator(`.calculator-${mode}-columns`).first().waitFor();
      await waitForCalculation();
    }
  };
  const setViewport = async (width, height) => {
    await page.setViewportSize({ width, height });
    await waitLayout();
  };
  const measureContainerWidth = () => page.locator('.calculator-attacks-zone').evaluate(node => new Promise(resolve => {
    const observer = new ResizeObserver(entries => {
      const entry = entries[0];
      const size = entry?.contentBoxSize;
      const width = Array.isArray(size) ? size[0]?.inlineSize : size?.inlineSize;
      if (typeof width === 'number') {
        observer.disconnect();
        resolve(width);
      }
    });
    observer.observe(node);
  }));

  const sampleGeometry = async (mode, presentation, width, height, expectedCount, label) => {
    await setViewport(width, height);
    await page.locator('.calculator-attacks-zone').evaluate(node => { node.scrollTop = 0; });
    await waitLayout();
    const sample = await page.evaluate(({ mode, presentation, width, height, expectedCount, label }) => {
      const zone = document.querySelector('.calculator-attacks-zone');
      const wrapper = document.querySelector('.calculator-input-alignment');
      const stack = document.querySelector('.calculator-form-stack');
      if (!zone || !wrapper || !stack) throw new Error('Calculator input alignment structure is missing.');
      const zoneStyle = getComputedStyle(zone);
      const notice = zone.querySelector(':scope > .notice');
      const noticeStyle = notice ? getComputedStyle(notice) : null;
      const zoneRect = zone.getBoundingClientRect();
      const stackRect = stack.getBoundingClientRect();
      const noticeRect = notice?.getBoundingClientRect();
      const contentTop = zoneRect.top + parseFloat(zoneStyle.borderTopWidth) + parseFloat(zoneStyle.paddingTop);
      const contentBottom = zoneRect.bottom - parseFloat(zoneStyle.borderBottomWidth) - parseFloat(zoneStyle.paddingBottom);
      const flowTop = noticeRect && noticeStyle
        ? noticeRect.bottom + parseFloat(noticeStyle.marginBottom)
        : contentTop;
      const usableHeight = Math.max(0, contentBottom - flowTop);
      const free = Math.max(0, usableHeight - stackRect.height);
      const weight = expectedCount === 1 ? 0.1 : 0;
      const beforeContent = getComputedStyle(wrapper, '::before').content;
      const sideGeometry = Object.fromEntries(['.calculator-tabs', '.calculator-results-zone', '.app-settings-button', '.guided-help-toggle']
        .map(selector => {
          const element = document.querySelector(selector);
          if (!element) return [selector, null];
          const rect = element.getBoundingClientRect();
          return [selector, { x: rect.x, y: rect.y, width: rect.width, height: rect.height }];
        }));
      return {
        mode, presentation, width, height, label,
        count: Number(stack.dataset.sectionCount),
        containerWidth: (() => {
          const rect = zone.getBoundingClientRect();
          const style = getComputedStyle(zone);
          return rect.width - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth)
            - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
            - (zone.offsetWidth - zone.clientWidth - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth));
        })(),
        contentTop, contentBottom, flowTop, usableHeight,
        stackHeight: stackRect.height,
        stackTop: stackRect.top,
        free,
        expectedTop: flowTop + weight * free,
        pseudoContent: beforeContent,
        pseudoFlexGrow: getComputedStyle(wrapper, '::before').flexGrow,
        scroller: { clientHeight: zone.clientHeight, scrollHeight: zone.scrollHeight, scrollTop: zone.scrollTop },
        sideGeometry,
        visibleInputs: [...stack.querySelectorAll('input:not([type="hidden"])')].map(input => [input.getAttribute('aria-label'), input.value]),
        workerMessages: window.__dynamicPositionWorkerMessages.length,
      };
    }, { mode, presentation, width, height, expectedCount, label });

    assert.equal(sample.count, expectedCount, `${mode} ${label}: metadata count`);
    assert(sample.containerWidth >= 1140, `${mode} ${width}x${height}: expected the 1140px named-container fit, got ${sample.containerWidth}`);
    assert(Math.abs(sample.stackTop - sample.expectedTop) <= 2,
      `${mode} ${presentation} ${label} at ${width}x${height}: top ${sample.stackTop.toFixed(2)} != expected ${sample.expectedTop.toFixed(2)}; ${JSON.stringify({ usable: sample.usableHeight, stack: sample.stackHeight, free: sample.free })}`);
    if (sample.free > 0) assert.notEqual(sample.pseudoContent, 'none', `${mode} ${label}: expected a spacer pseudo-element when free space exists.`);

    // Scroll both ends and verify the first input and final Add action remain reachable.
    const reachability = await page.evaluate(() => {
      const zone = document.querySelector('.calculator-attacks-zone');
      const stack = document.querySelector('.calculator-form-stack');
      const first = stack?.querySelector('input:not([disabled]), button:not([disabled])');
      const last = stack?.querySelector('.calculator-add-section');
      if (!zone || !first || !last) throw new Error('Input reachability targets are missing.');
      zone.scrollTop = 0;
      first.focus();
      const firstRect = first.getBoundingClientRect();
      const topReachable = document.activeElement === first && firstRect.top >= zone.getBoundingClientRect().top - 1
        && firstRect.bottom <= zone.getBoundingClientRect().bottom + 1;
      zone.scrollTop = zone.scrollHeight;
      const zoneStyle = getComputedStyle(zone);
      const lastRect = last.getBoundingClientRect();
      const safeBottom = zone.getBoundingClientRect().bottom - parseFloat(zoneStyle.borderBottomWidth) - parseFloat(zoneStyle.paddingBottom);
      return { topReachable, firstTop: firstRect.top, firstBottom: firstRect.bottom, lastBottom: lastRect.bottom, safeBottom, lastReachable: lastRect.bottom <= safeBottom + 1 };
    });
    assert(reachability.topReachable, `${mode} ${label}: first focused control is not reachable at the input scroller's start.`);
    assert(reachability.lastReachable, `${mode} ${label}: final Add control does not clear the reserved bottom inset: ${JSON.stringify(reachability)}`);
    sample.reachability = reachability;
    samples.push(sample);
    return sample;
  };

  // Find the first viewport width whose actual named-container content reaches 1140px.
  await setViewport(1420, 900);
  const widthAt1420 = await measureContainerWidth();
  await setViewport(1421, 900);
  const widthAt1421 = await measureContainerWidth();
  let low = 1421, high = 2560;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    await setViewport(middle, 900);
    if (await measureContainerWidth() >= 1140) high = middle;
    else low = middle + 1;
  }
  const firstFitViewport = low;

  const sideGeometryByViewport = new Map();
  for (const presentation of ['list', 'buttons']) {
    for (const mode of ['shoot', 'fight']) {
      await page.reload();
      await page.locator('.calculator-form-stack').waitFor();
      await setPresentation(presentation);
      await setMode(mode);
      await waitForCalculation();
      const addLabel = mode === 'shoot' ? 'attack' : 'fight';
      const maxCount = mode === 'shoot' ? 5 : 3;
      await setViewport(2560, 1440);

      // Width/media boundary: no alignment through 1421px or below the actual container fit.
      const noFitWidths = [1420, 1421, firstFitViewport - 1];
      const boundaryInputValues = await page.locator('.calculator-form-stack input:not([type="hidden"])').evaluateAll(inputs => inputs.map(input => [input.getAttribute('aria-label'), input.value]));
      const boundaryWorkerMessages = await workerMessageCount();
      for (const width of noFitWidths) {
        await setViewport(width, 900);
        const observed = await page.evaluate(() => {
          const zone = document.querySelector('.calculator-attacks-zone');
          const stack = document.querySelector('.calculator-form-stack');
          const wrapper = document.querySelector('.calculator-input-alignment');
          const style = getComputedStyle(zone);
          const rect = zone.getBoundingClientRect();
          const top = rect.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop);
          return { stackTop: stack.getBoundingClientRect().top, contentTop: top, content: getComputedStyle(wrapper, '::before').content };
        });
        assert(Math.abs(observed.stackTop - observed.contentTop) <= 1.5,
          `${mode} ${presentation}: baseline top alignment changed below activation at ${width}px (${observed.stackTop} vs ${observed.contentTop}).`);
        assert.equal(observed.content, 'none', `${mode} ${presentation}: spacer activated below the fit threshold at ${width}px.`);
        assert.deepEqual(await page.locator('.calculator-form-stack input:not([type="hidden"])').evaluateAll(inputs => inputs.map(input => [input.getAttribute('aria-label'), input.value])), boundaryInputValues, 'Width-only reflow must not change calculator input values.');
        assert.equal(await workerMessageCount(), boundaryWorkerMessages, 'Width-only reflow must not request a calculation.');
      }
      await sampleGeometry(mode, presentation, firstFitViewport, 900, 1, 'fit boundary');
      await setViewport(firstFitViewport + 1, 900);
      assert((await measureContainerWidth()) >= 1140, 'The first post-fit viewport must meet the named-container threshold.');

      for (let count = 1; count <= maxCount; count += 1) {
        const actualCount = await page.locator('.calculator-form-stack').getAttribute('data-section-count');
        if (Number(actualCount) < count) {
          await page.getByRole('button', { name: `Add ${addLabel} (${actualCount}/${maxCount})` }).click();
          await page.waitForFunction(expected => Number(document.querySelector('.calculator-form-stack')?.getAttribute('data-section-count')) === expected, count);
          await waitForCalculation();
        }
        const heights = [1440, 900, 360];
        const inputValuesBeforeHeightReflow = await page.locator('.calculator-form-stack input:not([type="hidden"])').evaluateAll(inputs => inputs.map(input => [input.getAttribute('aria-label'), input.value]));
        const workerMessagesBeforeHeightReflow = await workerMessageCount();
        for (const height of heights) {
          const sample = await sampleGeometry(mode, presentation, 2560, height, count, `${count} section${count === 1 ? '' : 's'}`);
          assert.deepEqual(sample.visibleInputs, inputValuesBeforeHeightReflow, `${mode} ${presentation} ${count} section: height-only reflow changed input values.`);
          assert.equal(sample.workerMessages, workerMessagesBeforeHeightReflow, `${mode} ${presentation} ${count} section: height-only reflow requested a calculation.`);
          if (height === 1440 && count <= 2 && (mode === 'shoot' || count === 2)) {
            await page.screenshot({ path: resolve(output, `${presentation}-${mode}-${count}-sections.png`) });
          }
          const viewportKey = `${sample.width}x${sample.height}`;
          const priorSideGeometry = sideGeometryByViewport.get(viewportKey);
          if (priorSideGeometry) assert.deepEqual(sample.sideGeometry, priorSideGeometry,
            `${mode} ${presentation}: side tracks, results or floating-control bounds moved at the same viewport after vertical reflow.`);
          else sideGeometryByViewport.set(viewportKey, sample.sideGeometry);
        }
      }
    }
  }

  const boundary = { widthAt1420, widthAt1421, firstFitViewport, widthBeforeFit: await (async () => { await setViewport(firstFitViewport - 1, 900); return measureContainerWidth(); })(), widthAtFit: await (async () => { await setViewport(firstFitViewport, 900); return measureContainerWidth(); })() };
  await writeFile(resolve(output, 'report.json'), JSON.stringify({ production, headless: true, boundary, samples }, null, 2));
  console.log(JSON.stringify({ output, boundary, samples: samples.length, maxErrorPx: Math.max(...samples.map(sample => Math.abs(sample.stackTop - sample.expectedTop))) }, null, 2));
} finally {
  await browser?.close();
  if (production) await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
  else await server.close();
}
