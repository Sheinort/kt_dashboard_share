export const CALCULATOR_ROUTE = 'calculator';
export const CALCULATOR_QUERY_PARAMETER = 'window';
export const CALCULATOR_ENTRY = '/calculator.html';

export function isCalculatorRoute(location: Pick<Location, 'pathname' | 'search'> = window.location): boolean {
  const queryWindow = new URLSearchParams(location.search).get(CALCULATOR_QUERY_PARAMETER);
  return queryWindow === CALCULATOR_ROUTE || location.pathname.replace(/\/$/, '') === `/${CALCULATOR_ROUTE}`;
}

/**
 * Build a calculator URL while preserving diagnostic and preview parameters.
 * Native window creation opts into the dedicated Vite entry so it does not
 * evaluate the dashboard entry first.
 */
export function calculatorUrl(currentUrl: string = window.location.href, useDedicatedEntry = false): string {
  const url = new URL(currentUrl);
  if (useDedicatedEntry) url.pathname = url.pathname.replace(/[^/]*$/, CALCULATOR_ENTRY.slice(1));
  url.searchParams.set(CALCULATOR_QUERY_PARAMETER, CALCULATOR_ROUTE);
  return url.toString();
}
