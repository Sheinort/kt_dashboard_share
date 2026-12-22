import { REFERENCE_ENGINE_VERSION, toReferenceRequest, type ReferenceRequest } from '../domain/calculator/reference-adapter';
import { parseCalculatorWorkerRequest } from './calculator-request';
import { parseCalculatorWorkerResponse, type CalculatorWorkerSuccess } from './calculator-contract';
import { decodeCalculatorWire } from './calculator-wire';

export type ReferenceTransport = (request: ReferenceRequest) => Promise<unknown>;
const resultCache = new Map<string, { result: Omit<CalculatorWorkerSuccess, 'requestId'>; bytes: number }>();
let cacheBytes = 0;
let cacheHits = 0;
let cacheMisses = 0;
let cacheEvictions = 0;

export async function calculateCalculatorRequest(input: unknown, transport: ReferenceTransport): Promise<CalculatorWorkerSuccess> {
  const request = parseCalculatorWorkerRequest(input);
  // Validate unsupported settings before consulting any completed-result cache.
  const mapped = toReferenceRequest(request.tab);
  const key = `${REFERENCE_ENGINE_VERSION}:${mapped.mode}:${JSON.stringify(mapped.data)}`;
  const cached = resultCache.get(key);
  if (cached) {
    cacheHits++;
    resultCache.delete(key);
    resultCache.set(key, cached);
    const result = cached.result;
    return { ...result, requestId: request.requestId, display: result.display && { ...result.display, sections: result.display.sections.map((s, i) => ({ ...s, sourceIndex: mapped.sourceIndices[i], useNumber: mapped.sourceUses?.[i] })) } } as CalculatorWorkerSuccess;
  }
  cacheMisses++;
  const reference = decodeCalculatorWire(await transport(mapped));
  if (!reference || typeof reference !== 'object') throw new Error('Invalid reference calculator response.');
  const response = parseCalculatorWorkerResponse({ ...reference, ok: true, engine: 'rust', requestId: request.requestId, cacheVersion: REFERENCE_ENGINE_VERSION });
  if (!response.ok || response.mode !== request.tab.mode || !response.display) throw new Error('Reference calculator returned the wrong result mode.');
  response.display.sections.forEach((section, index) => { section.sourceIndex = mapped.sourceIndices[index]; section.useNumber = mapped.sourceUses?.[index]; });
  const { requestId: _requestId, ...result } = response;
  // Conservative UTF-16 JSON/key estimate, not measured retained heap.
  const bytes = (JSON.stringify(result).length + key.length) * 2;
  if (bytes <= 2_000_000) {
    const previous = resultCache.get(key);
    if (previous) cacheBytes -= previous.bytes;
    resultCache.set(key, { result, bytes });
    cacheBytes += bytes;
    while (resultCache.size > 8 || cacheBytes > 2_000_000) {
      const oldestKey = resultCache.keys().next().value!;
      cacheBytes -= resultCache.get(oldestKey)!.bytes;
      resultCache.delete(oldestKey);
      cacheEvictions++;
    }
  }
  return response;
}

export function clearCalculatorWorkerCache(): void {
  resultCache.clear();
  cacheBytes = cacheHits = cacheMisses = cacheEvictions = 0;
}

export function getCalculatorWorkerCacheStats() {
  return { entries: resultCache.size, bytes: cacheBytes, hits: cacheHits, misses: cacheMisses, evictions: cacheEvictions };
}

