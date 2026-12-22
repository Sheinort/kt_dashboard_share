/// <reference types="node" />

export interface PlaywrightRuntimeDependencies {
  env?: NodeJS.ProcessEnv;
  resolveModule?: (moduleName: string) => string;
  loadModule?: (resolvedPath: string) => unknown;
}

export interface ChromiumLaunchOptions {
  headless?: boolean;
  executablePath?: string;
  args?: string[];
  [key: string]: unknown;
}

export interface PlaywrightRuntimeEnvironment {
  env?: NodeJS.ProcessEnv;
}

/**
 * Loads an explicit module path/package, PLAYWRIGHT_MODULE, or the local
 * `playwright` dependency, in that order. Invalid overrides throw without
 * falling back. Resolver/loader injection is intended for tests.
 */
export function loadPlaywright(modulePath?: string, dependencies?: PlaywrightRuntimeDependencies): any;

/**
 * Uses bundled Chromium unless CHROME_PATH or options.executablePath is set,
 * preserving headless/headed mode and all other launch options.
 */
export function chromiumLaunchOptions(
  options?: ChromiumLaunchOptions,
  dependencies?: PlaywrightRuntimeEnvironment,
): ChromiumLaunchOptions;
