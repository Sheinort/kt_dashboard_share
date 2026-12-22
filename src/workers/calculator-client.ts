import type { CalculatorWorkerResponse } from './calculator-contract';
import type { CalculatorTab } from '../domain/calculator/types';
import { isPerformanceTracingEnabled, performanceMark, performanceMeasure } from '../infrastructure/performance';
import { isTauri } from '@tauri-apps/api/core';
import { NativeCalculatorWorker } from './calculator-native';

type WorkerLike = Pick<Worker, 'postMessage' | 'addEventListener' | 'removeEventListener' | 'terminate'>;
type PendingRequest = {
  requestId: string;
  tab: CalculatorTab;
  resolve: (response: CalculatorWorkerResponse) => void;
  reject: (error: unknown) => void;
  settled: boolean;
};

// Native core has a 60s cooperative deadline; allow 5s for IPC/validation.
// WASM is synchronous in its worker: terminate it at the measured 360s ceiling.
const ACTIVE_REQUEST_TIMEOUT_MS = isTauri() ? 65000 : 360000;

export type CalculatorRequestOptions = {
  /** Delay only typed input; discrete controls can use the default next task. */
  delayMs?: number;
};

function createCalculatorWorker(): WorkerLike {
  if (isTauri()) return new NativeCalculatorWorker();
  const worker = new Worker(new URL('./calculator.worker.ts', import.meta.url), { type: 'module' });
  performanceMark('calculator-worker-constructed');
  return worker;
}

function abortedError(): Error {
  const error = new Error('A newer calculator request superseded this calculation.');
  error.name = 'AbortError';
  return error;
}

export class CalculatorWorkerClient {
  private worker: WorkerLike;
  private readonly restartable: boolean;
  private sequence = 0;
  private active?: PendingRequest;
  private queued?: PendingRequest;
  private timer?: ReturnType<typeof setTimeout>;
  private activeTimeout?: ReturnType<typeof setTimeout>;
  private disposed = false;

  private readonly onMessage = async (event: MessageEvent<unknown>) => {
    if (event.data && typeof event.data === 'object' && 'type' in event.data && event.data.type === 'ready') {
      performanceMark('calculator-worker-ready');
      return;
    }
    if (isPerformanceTracingEnabled()) {
      let responseBytes = 0;
      try { responseBytes = new TextEncoder().encode(JSON.stringify(event.data)).length; } catch { /* diagnostic only */ }
      performanceMark('calculator-response-received', { responseBytes });
    }
    let response: CalculatorWorkerResponse;
    try {
      const { parseCalculatorWorkerResponse } = await import('./calculator-contract');
      response = parseCalculatorWorkerResponse(event.data);
    } catch (error) {
      const requestId = event.data && typeof event.data === 'object' && 'requestId' in event.data && typeof event.data.requestId === 'string'
        ? event.data.requestId
        : undefined;
      const active = this.active;
      if (active && requestId === active.requestId) {
        if (this.activeTimeout !== undefined) clearTimeout(this.activeTimeout);
        this.activeTimeout = undefined;
        this.active = undefined;
        if (!active.settled) active.reject(new Error(`Calculator worker returned an invalid response: ${error instanceof Error ? error.message : String(error)}`));
        this.postQueued();
      }
      return;
    }
    const active = this.active;
    if (!active || response.requestId !== active.requestId) return;
    if (this.activeTimeout !== undefined) clearTimeout(this.activeTimeout);
    this.activeTimeout = undefined;
    performanceMark('calculator-worker-end', { requestId: response.requestId });
    performanceMark('calculator-response-parsed', { requestId: response.requestId, ok: response.ok });
    performanceMeasure('calculator-response-parse', 'calculator-response-received', 'calculator-response-parsed');
    this.active = undefined;
    if (response.ok) {
      if (!active.settled) active.resolve(response);
    } else if (!active.settled) {
      active.reject(new Error(response.error));
    }
    this.postQueued();
  };

  private readonly onError = (event: ErrorEvent) => {
    const active = this.active;
    this.active = undefined;
    if (this.activeTimeout !== undefined) clearTimeout(this.activeTimeout);
    this.activeTimeout = undefined;
    if (active && !active.settled) active.reject(event.error ?? new Error(event.message || 'Calculator worker failed.'));
    if (this.restartable) this.restartWorker();
    this.postQueued();
  };

  constructor(worker?: WorkerLike) {
    this.restartable = !worker;
    this.worker = worker ?? createCalculatorWorker();
    this.attachWorker();
  }

  private attachWorker(): void {
    this.worker.addEventListener('message', this.onMessage);
    this.worker.addEventListener('error', this.onError);
  }

  private detachWorker(): void {
    this.worker.removeEventListener('message', this.onMessage);
    this.worker.removeEventListener('error', this.onError);
  }

  private restartWorker(): void {
    this.detachWorker();
    this.worker.terminate();
    this.worker = createCalculatorWorker();
    this.attachWorker();
  }

  private scheduleQueued(delay = 0): void {
    if (this.timer !== undefined) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.postQueued();
    }, delay);
  }

  private postQueued(): void {
    if (this.active || !this.queued) return;
    const queued = this.queued;
    this.queued = undefined;
    this.active = queued;
    performanceMark('calculator-worker-start', { requestId: queued.requestId });
    performanceMark('calculator-request-post', { requestId: queued.requestId });
    try {
      this.worker.postMessage({ requestId: queued.requestId, tab: queued.tab });
      this.activeTimeout = setTimeout(() => {
        if (this.active?.requestId !== queued.requestId) return;
        const timedOut = this.active;
        this.active = undefined;
        this.activeTimeout = undefined;
        if (timedOut && !timedOut.settled) timedOut.reject(new Error('Calculator worker timed out and was restarted.'));
        if (this.restartable) this.restartWorker();
        this.postQueued();
      }, ACTIVE_REQUEST_TIMEOUT_MS);
    } catch (error) {
      this.active = undefined;
      if (!queued.settled) queued.reject(error);
      this.postQueued();
    }
  }

  calculate(tab: CalculatorTab, options: CalculatorRequestOptions = {}): Promise<CalculatorWorkerResponse> {
    if (this.disposed) return Promise.reject(abortedError());
    const requestId = `calculator-request-${++this.sequence}`;
    performanceMark('calculator-request-queued', { requestId, delayMs: options.delayMs ?? 0 });
    return new Promise<CalculatorWorkerResponse>((resolve, reject) => {
      const request: PendingRequest = { requestId, tab, resolve, reject, settled: false };
      const superseded = this.queued;
      if (superseded && !superseded.settled) {
        superseded.settled = true;
        superseded.reject(abortedError());
      }
      this.queued = request;
      if (this.active) {
        const obsolete = this.active;
        this.active = undefined;
        if (this.activeTimeout !== undefined) clearTimeout(this.activeTimeout);
        this.activeTimeout = undefined;
        if (!obsolete.settled) {
          obsolete.settled = true;
          obsolete.reject(abortedError());
        }
        if (this.restartable) {
          try {
            this.restartWorker();
            performanceMark('calculator-worker-restarted-for-newest-input', { requestId });
          } catch (error) {
            this.queued = undefined;
            request.settled = true;
            request.reject(error);
            return;
          }
        }
      }
      if (!this.active) this.scheduleQueued(options.delayMs ?? 0);
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer !== undefined) clearTimeout(this.timer);
    if (this.activeTimeout !== undefined) clearTimeout(this.activeTimeout);
    this.timer = undefined;
    this.activeTimeout = undefined;
    for (const request of [this.active, this.queued]) {
      if (request && !request.settled) {
        request.settled = true;
        request.reject(abortedError());
      }
    }
    this.active = undefined;
    this.queued = undefined;
    this.detachWorker();
    this.worker.terminate();
  }
}
