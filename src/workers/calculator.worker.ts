import { calculateCalculatorRequest as calculate, type ReferenceTransport } from './calculator-execution';
import type { CalculatorWorkerSuccess, CalculatorWorkerResponse } from './calculator-contract';
import type { ReferenceRequest } from '../domain/calculator/reference-adapter';
export { clearCalculatorWorkerCache, getCalculatorWorkerCacheStats } from './calculator-execution';
export type { ReferenceTransport } from './calculator-execution';
async function browserTransport(request: ReferenceRequest): Promise<unknown> {
  const { wasmTransport } = await import('./calculator-wasm');
  return wasmTransport(request);
}
export function calculateCalculatorRequest(input: unknown, transport: ReferenceTransport = browserTransport): Promise<CalculatorWorkerSuccess> { return calculate(input, transport); }

type WorkerScope = { addEventListener: (type: 'message', listener: (event: MessageEvent<unknown>) => void) => void; postMessage: (message: CalculatorWorkerResponse | { type: 'ready' }) => void };
const workerScope = typeof self !== 'undefined' && typeof document === 'undefined' ? self as unknown as WorkerScope : undefined;
workerScope?.postMessage({ type: 'ready' });
workerScope?.addEventListener('message', (event) => {
  const requestId = (event.data as { requestId?: string }).requestId ?? 'unknown';
  void calculateCalculatorRequest(event.data).then(result => workerScope.postMessage(result), error => workerScope.postMessage({ ok: false, requestId, error: error instanceof Error ? error.message : String(error) }));
});
