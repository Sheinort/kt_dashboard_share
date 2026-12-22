// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runRustCalculator } from '../scripts/rust-calculator-service';
import { createDefaultCalculatorTab } from '../src/domain/calculator/defaults';
import type { ReferenceRequest } from '../src/domain/calculator/reference-adapter';
import { NativeCalculatorWorker } from '../src/workers/calculator-native';
import { clearCalculatorWorkerCache } from '../src/workers/calculator.worker';
import { parseCalculatorWorkerResponse } from '../src/workers/calculator-contract';

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
afterEach(() => { native.invoke.mockReset(); clearCalculatorWorkerCache(); });

describe('native reference transport', () => {
  it('uses the native command and returns the real Rust result over the worker interface', async () => {
    native.invoke.mockImplementation(async (command: string, input: { request: string }) => {
      expect(command).toBe('calculate_engine');
      return JSON.stringify(await runRustCalculator(JSON.parse(input.request) as ReferenceRequest));
    });
    const worker = new NativeCalculatorWorker();
    const response = new Promise<unknown>(resolve => worker.addEventListener('message', event => resolve((event as MessageEvent).data)));
    worker.postMessage({ requestId: 'native', tab: createDefaultCalculatorTab('native') });
    expect(parseCalculatorWorkerResponse(await response)).toMatchObject({ ok: true, engine: 'rust', requestId: 'native', mode: 'shoot' });
    expect(native.invoke).toHaveBeenCalledWith('calculate_engine', expect.objectContaining({ token: expect.any(String), request: expect.any(String) }));
    worker.terminate();
  });

  it('cancels the native process on termination and drops its late response', async () => {
    let finish: ((value: string) => void) | undefined;
    native.invoke.mockImplementation((command: string) => command === 'calculate_engine' ? new Promise<string>(resolve => { finish = resolve; }) : Promise.resolve());
    const worker = new NativeCalculatorWorker();
    const listener = vi.fn();
    worker.addEventListener('message', listener);
    worker.postMessage({ requestId: 'cancelled', tab: createDefaultCalculatorTab('cancelled') });
    await vi.waitFor(() => expect(native.invoke).toHaveBeenCalled());
    const token = native.invoke.mock.calls[0]?.[1].token;
    worker.terminate();
    expect(native.invoke).toHaveBeenCalledWith('cancel_calculation', { token });
    finish?.('{}');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(listener).not.toHaveBeenCalled();
  });
});

