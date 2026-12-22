import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const resolveLocalModule = moduleName => require.resolve(moduleName);
const loadResolvedModule = resolvedPath => require(resolvedPath);

/**
 * Load Playwright from an explicit module path/package name, PLAYWRIGHT_MODULE,
 * or the project's local `playwright` dependency (in that order). A configured
 * override is authoritative: resolution/loading errors are reported directly
 * and never fall through to another Playwright installation.
 *
 * The resolver/loader hooks are intentionally injectable for unit tests; normal
 * callers should pass only an optional CLI module path.
 *
 * @param {string | undefined} modulePath Explicit module path or package name.
 * @param {{ env?: NodeJS.ProcessEnv; resolveModule?: (moduleName: string) => string; loadModule?: (resolvedPath: string) => unknown }} [dependencies]
 * @returns {any} The loaded Playwright module.
 */
export function loadPlaywright(modulePath, {
  env = process.env,
  resolveModule = resolveLocalModule,
  loadModule = loadResolvedModule,
} = {}) {
  const explicitOption = modulePath !== undefined;
  const configuredModule = explicitOption ? modulePath : env.PLAYWRIGHT_MODULE;
  const hasOverride = explicitOption || (typeof configuredModule === 'string' && configuredModule.trim().length > 0);
  const overrideSource = explicitOption ? '--playwright-module' : 'PLAYWRIGHT_MODULE';
  if (hasOverride && (typeof configuredModule !== 'string' || configuredModule.trim().length === 0)) {
    throw new Error(`The configured Playwright module from ${overrideSource} must not be empty. No fallback was attempted.`);
  }
  const moduleName = hasOverride ? configuredModule.trim() : 'playwright';

  let resolvedPath;
  try {
    resolvedPath = resolveModule(moduleName);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    if (hasOverride) {
      throw new Error(`Could not resolve configured Playwright module "${moduleName}" (${overrideSource}): ${detail}. No fallback was attempted.`, { cause: error });
    }
    throw new Error(`Playwright is not installed as a local project dependency. Install the pinned dependencies with "npm ci" (and run "npm run qa:install" for Chromium), or set PLAYWRIGHT_MODULE (or --playwright-module) to a valid module path. Details: ${detail}`, { cause: error });
  }

  try {
    return loadModule(resolvedPath);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    if (hasOverride) {
      throw new Error(`Could not load configured Playwright module "${moduleName}" (${overrideSource}): ${detail}. No fallback was attempted.`, { cause: error });
    }
    throw new Error(`Could not load the local Playwright dependency "${moduleName}": ${detail}. Check the installed dependency or set PLAYWRIGHT_MODULE to a valid module path.`, { cause: error });
  }
}

/**
 * Build Chromium launch options. Playwright's bundled Chromium is the default;
 * CHROME_PATH or an explicit `executablePath` opts into a different binary.
 * All other Playwright launch options, including headed/headless selection and
 * Chromium arguments, are preserved.
 *
 * @param {Record<string, unknown>} [options={headless:true}] Playwright launch options.
 * @param {{ env?: NodeJS.ProcessEnv }} [dependencies]
 * @returns {Record<string, unknown>} Playwright Chromium launch options.
 */
export function chromiumLaunchOptions(options = { headless: true }, { env = process.env } = {}) {
  const executablePath = options.executablePath ?? env.CHROME_PATH;
  return {
    ...options,
    ...(executablePath ? { executablePath } : {}),
  };
}
