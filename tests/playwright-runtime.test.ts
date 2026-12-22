import { describe, expect, it, vi } from 'vitest';
import { chromiumLaunchOptions, loadPlaywright } from '../scripts/playwright-runtime.mjs';

describe('shared Playwright runtime loader', () => {
  it('resolves the local playwright dependency by default', () => {
    const resolveModule = vi.fn((moduleName: string) => `/project/node_modules/${moduleName}/index.js`);
    const playwright = { chromium: { launch: vi.fn() } };
    const loadModule = vi.fn(() => playwright);

    expect(loadPlaywright(undefined, { env: {}, resolveModule, loadModule })).toBe(playwright);
    expect(resolveModule).toHaveBeenCalledExactlyOnceWith('playwright');
    expect(loadModule).toHaveBeenCalledExactlyOnceWith('/project/node_modules/playwright/index.js');
  });

  it('uses PLAYWRIGHT_MODULE when no explicit option is provided', () => {
    const resolveModule = vi.fn((moduleName: string) => `/resolved/${moduleName}`);
    const playwright = { chromium: {} };
    const loadModule = vi.fn(() => playwright);

    expect(loadPlaywright(undefined, {
      env: { PLAYWRIGHT_MODULE: 'environment-playwright.cjs' },
      resolveModule,
      loadModule,
    })).toBe(playwright);
    expect(resolveModule).toHaveBeenCalledExactlyOnceWith('environment-playwright.cjs');
  });

  it('uses an explicit module option before PLAYWRIGHT_MODULE', () => {
    const resolveModule = vi.fn((moduleName: string) => `/resolved/${moduleName}`);
    const playwright = { chromium: {} };
    const loadModule = vi.fn(() => playwright);

    expect(loadPlaywright('cli-playwright.cjs', {
      env: { PLAYWRIGHT_MODULE: 'environment-playwright.cjs' },
      resolveModule,
      loadModule,
    })).toBe(playwright);
    expect(resolveModule).toHaveBeenCalledExactlyOnceWith('cli-playwright.cjs');
  });

  it('reports an invalid PLAYWRIGHT_MODULE override without trying a fallback', () => {
    const resolveModule = vi.fn(() => { throw new Error('module does not exist'); });
    const loadModule = vi.fn();

    expect(() => loadPlaywright(undefined, {
      env: { PLAYWRIGHT_MODULE: 'missing-playwright.cjs' },
      resolveModule,
      loadModule,
    })).toThrow(/missing-playwright\.cjs.*PLAYWRIGHT_MODULE.*module does not exist.*No fallback was attempted/);
    expect(resolveModule).toHaveBeenCalledExactlyOnceWith('missing-playwright.cjs');
    expect(loadModule).not.toHaveBeenCalled();
  });

  it('reports a load failure from an override without trying another module', () => {
    const resolveModule = vi.fn(() => '/resolved/custom-playwright.cjs');
    const loadModule = vi.fn(() => { throw new Error('module initialization failed'); });

    expect(() => loadPlaywright('custom-playwright.cjs', { env: {}, resolveModule, loadModule })).toThrow(
      /custom-playwright\.cjs.*--playwright-module.*module initialization failed.*No fallback was attempted/,
    );
    expect(resolveModule).toHaveBeenCalledExactlyOnceWith('custom-playwright.cjs');
    expect(loadModule).toHaveBeenCalledExactlyOnceWith('/resolved/custom-playwright.cjs');
  });

  it('rejects an empty explicit override instead of loading the local dependency', () => {
    const resolveModule = vi.fn();

    expect(() => loadPlaywright('', { env: {}, resolveModule })).toThrow(/--playwright-module.*must not be empty.*No fallback was attempted/);
    expect(resolveModule).not.toHaveBeenCalled();
  });

  it('explains how to install the missing local dependency', () => {
    expect(() => loadPlaywright(undefined, {
      env: {},
      resolveModule: () => { throw new Error('not found'); },
      loadModule: vi.fn(),
    })).toThrow(/npm ci.*npm run qa:install/);
  });
});

describe('Chromium launch options', () => {
  it('defaults to bundled Chromium and headless mode', () => {
    expect(chromiumLaunchOptions(undefined, { env: {} })).toEqual({ headless: true });
  });

  it('keeps the selected headed mode and existing launch flags', () => {
    expect(chromiumLaunchOptions({
      headless: false,
      args: ['--disable-background-timer-throttling'],
    }, { env: {} })).toEqual({
      headless: false,
      args: ['--disable-background-timer-throttling'],
    });
  });

  it('uses CHROME_PATH when set and preserves other browser options', () => {
    expect(chromiumLaunchOptions({
      headless: true,
      args: ['--enable-precise-memory-info'],
    }, { env: { CHROME_PATH: 'D:/Portable/Chrome/chrome.exe' } })).toEqual({
      headless: true,
      executablePath: 'D:/Portable/Chrome/chrome.exe',
      args: ['--enable-precise-memory-info'],
    });
  });

  it('preserves an explicit executablePath over the environment default', () => {
    expect(chromiumLaunchOptions({ headless: false, executablePath: '/custom/chromium' }, {
      env: { CHROME_PATH: '/environment/chrome' },
    })).toEqual({ headless: false, executablePath: '/custom/chromium' });
  });
});
