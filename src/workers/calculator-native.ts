import { invoke } from '@tauri-apps/api/core';

/** Worker-shaped transport so the existing queue, timeout and disposal apply
 * to the native Rust core as well as the browser worker. */
export class NativeCalculatorWorker {
  private listeners = new EventTarget();
  private token?: string;
  private terminated = false;

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.listeners.addEventListener(type, listener);
  }
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.listeners.removeEventListener(type, listener);
  }
  private emit(event: Event): void {
    if (this.terminated) return;
    this.listeners.dispatchEvent(event);
  }
  postMessage(input: unknown): void {
    const requestId = (input as { requestId?: string }).requestId ?? 'unknown';
    void import('./calculator-execution').then(({ calculateCalculatorRequest }) => calculateCalculatorRequest(input, async request => {
      if (this.terminated) throw new Error('Calculation cancelled.');
      const token = crypto.randomUUID();
      this.token = token;
      try {
        const json = await invoke<string>('calculate_engine', { token, request: JSON.stringify(request) });
        return JSON.parse(json) as unknown;
      } finally { if (this.token === token) this.token = undefined; }
    })).then(result => this.emit(new MessageEvent('message', { data: result })), error => this.emit(new MessageEvent('message', { data: { ok: false, requestId, error: error instanceof Error ? error.message : String(error) } })));
  }
  terminate(): void {
    this.terminated = true;
    this.listeners = new EventTarget();
    if (this.token) void invoke('cancel_calculation', { token: this.token }).catch(() => { /* The native job also has a deadline. */ });
  }
}
