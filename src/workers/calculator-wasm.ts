import wasmUrl from '../generated/calculator-engine.wasm?url';
import type { ReferenceRequest } from '../domain/calculator/reference-adapter';

type EngineExports = {
  memory: WebAssembly.Memory;
  engine_alloc(length: number): number;
  engine_free(pointer: number, length: number): void;
  engine_calculate(pointer: number, length: number): bigint;
};
let enginePromise: Promise<EngineExports> | undefined;
export function loadCalculatorEngine(): Promise<EngineExports> {
  return enginePromise ??= (async () => {
    const response = await fetch(wasmUrl);
    if (!response.ok) throw new Error(`Calculator engine could not load (${response.status}).`);
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
    return instance.exports as unknown as EngineExports;
  })().catch(error => { enginePromise = undefined; throw error; });
}
export async function wasmTransport(request: ReferenceRequest): Promise<unknown> {
  const engine = await loadCalculatorEngine();
  const bytes = new TextEncoder().encode(JSON.stringify(request));
  const input = engine.engine_alloc(bytes.length);
  let output = 0, length = 0;
  try {
    new Uint8Array(engine.memory.buffer, input, bytes.length).set(bytes);
    const packed = engine.engine_calculate(input, bytes.length);
    output = Number(packed & 0xffffffffn); length = Number(packed >> 32n);
    const result: unknown = JSON.parse(new TextDecoder().decode(new Uint8Array(engine.memory.buffer, output, length)));
    if (result && typeof result === 'object' && 'error' in result) throw new Error(String(result.error));
    return result;
  } finally {
    engine.engine_free(input, bytes.length);
    if (output) engine.engine_free(output, length);
  }
}
