import { runRustCalculator } from '../scripts/rust-calculator-service';
import { toReferenceRequest } from '../src/domain/calculator/reference-adapter';
import { describe, expect, it, vi } from 'vitest';
import { createDefaultCalculatorTab, createDefaultFightSection, createDefaultShootAttack } from '../src/domain/calculator/defaults';
import { clearCalculatorWorkerCache, calculateCalculatorRequest, getCalculatorWorkerCacheStats } from '../src/workers/calculator.worker';
import { CalculatorWorkerClient } from '../src/workers/calculator-client';
import { calculatorWorkerResponseSchema, parseSavedCalculatorResponse } from '../src/workers/calculator-contract';
import { CALCULATOR_ENGINE_CACHE_VERSION } from '../src/domain/calculator/cache';

function liveResponse(requestId: string) { return { ok: true, requestId, engine: 'rust', cacheVersion: CALCULATOR_ENGINE_CACHE_VERSION, mode: 'shoot', display: {mode:'shoot',killProbability:0,expectedDamage:0,health:[[8,1]],sections:[]},referenceResult:{attacks:[],combined:{}} }; }

describe('calculator worker boundary', () => {
  it('reports the browser deadline distinctly and disposes the worker', async () => {
    vi.useFakeTimers();
    const worker = { postMessage: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), terminate: vi.fn() };
    const client = new CalculatorWorkerClient(worker);
    try {
      const request = client.calculate(createDefaultCalculatorTab('timeout'));
      const rejection = expect(request).rejects.toThrow(/timed out/);
      await vi.advanceTimersByTimeAsync(359999);
      expect(worker.postMessage).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await rejection;
      client.dispose();
      expect(worker.terminate).toHaveBeenCalledTimes(1);
    } finally { client.dispose(); vi.useRealTimers(); }
  });
  it('bounds completed retention and recalculates evicted or oversized full results', async () => {
    clearCalculatorWorkerCache();
    const tab = createDefaultCalculatorTab('bounded');
    const full = await runRustCalculator(toReferenceRequest(tab)) as Record<string, unknown>;
    const transport = vi.fn(async () => full);
    for (let i = 1; i <= 10; i++) {
      const changed = structuredClone(tab); changed.shoot.targetHealth = i;
      await calculateCalculatorRequest({ requestId: `bounded-${i}`, tab: changed }, transport);
    }
    expect(getCalculatorWorkerCacheStats().entries).toBe(8);
    expect(getCalculatorWorkerCacheStats().evictions).toBe(2);
    expect(getCalculatorWorkerCacheStats().bytes).toBeLessThanOrEqual(2_000_000);
    const evicted = structuredClone(tab); evicted.shoot.targetHealth = 1;
    await calculateCalculatorRequest({ requestId: 'again', tab: evicted }, transport);
    expect(transport).toHaveBeenCalledTimes(11);
    clearCalculatorWorkerCache();
    const large = vi.fn(async () => ({ ...full, referenceResult: { ...(full.referenceResult as Record<string, unknown>), complete: 'x'.repeat(1_000_001) } }));
    const first = await calculateCalculatorRequest({ requestId: 'large-1', tab }, large);
    const second = await calculateCalculatorRequest({ requestId: 'large-2', tab }, large);
    expect(first.referenceResult).toEqual(second.referenceResult);
    expect(large).toHaveBeenCalledTimes(2);
    expect(getCalculatorWorkerCacheStats().entries).toBe(0);
    expect(getCalculatorWorkerCacheStats().bytes).toBe(0);
  });
  it('reuses math after profile renames and disabled-section edits with current source indices', async () => {
    clearCalculatorWorkerCache();
    const tab = createDefaultCalculatorTab('semantic');
    const transport = vi.fn(runRustCalculator);
    await calculateCalculatorRequest({ requestId: 'original', tab }, transport);
    const changed = structuredClone(tab);
    changed.shoot.attacks[0]!.attacker.weaponName = 'Fresh label';
    const disabled = createDefaultShootAttack('disabled');
    disabled.enabled = false;
    disabled.attacker.normalDamage = 7;
    changed.shoot.attacks.unshift(disabled);
    const response = await calculateCalculatorRequest({ requestId: 'renamed', tab: changed }, transport);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(response.display?.sections[0]?.sourceIndex).toBe(1);
    changed.shoot.attacks[1]!.attacker.rules.push({ id: 'plaguesPoison' });
    await expect(calculateCalculatorRequest({ requestId: 'unsupported', tab: changed }, transport)).rejects.toThrow(/Unavailable/);
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it('rejects outstanding and later requests on idempotent disposal without posting again', async () => {
    const worker = { postMessage: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), terminate: vi.fn() };
    const client = new CalculatorWorkerClient(worker);
    const active = client.calculate(createDefaultCalculatorTab('active'));
    const activeRejection = expect(active).rejects.toMatchObject({ name: 'AbortError' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const queued = client.calculate(createDefaultCalculatorTab('queued'));
    const queuedRejection = expect(queued).rejects.toMatchObject({ name: 'AbortError' });
    client.dispose();
    client.dispose();
    await activeRejection;
    await queuedRejection;
    await expect(client.calculate(createDefaultCalculatorTab('late'))).rejects.toMatchObject({ name: 'AbortError' });
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
  it('returns reference probabilities and reuses cached results without changing request identity', async () => {
    clearCalculatorWorkerCache();
    const tab = createDefaultCalculatorTab('tab-1');
    const first = await calculateCalculatorRequest({ requestId: 'first', tab }, runRustCalculator);
    const second = await calculateCalculatorRequest({ requestId: 'second', tab }, runRustCalculator);
    expect(first.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.engine).toBe('rust');
      expect(first.distribution).toBeUndefined();
      expect(first.display).toEqual(second.display);
      expect(first.requestId).toBe('first');
      expect(second.requestId).toBe('second');
      expect(getCalculatorWorkerCacheStats().hits).toBe(1);
    }
  });

  it('keys cache entries by active calculation state and emits compact fight output', async () => {
    clearCalculatorWorkerCache();
    const tab = createDefaultCalculatorTab('tab-1');
    const first = await calculateCalculatorRequest({ requestId: 'first', tab }, runRustCalculator);
    const renamed = { ...tab, name: 'Renamed', fight: { ...tab.fight, fighterHealth: 12 } };
    const second = await calculateCalculatorRequest({ requestId: 'second', tab: renamed }, runRustCalculator);
    expect(first.ok && second.ok).toBe(true);
    expect(getCalculatorWorkerCacheStats().hits).toBe(1);

    const fight = { ...createDefaultCalculatorTab('fight-tab'), mode: 'fight' as const, fight: { ...tab.fight, fights: [createDefaultFightSection('fight-1'), createDefaultFightSection('fight-2')] } };
    const response = await calculateCalculatorRequest({ requestId: 'fight', tab: fight }, runRustCalculator);
    expect(response.ok).toBe(true);
    if (response.ok) {
      expect(response.display?.sections).toHaveLength(2);
      // Full reference states now include a fourth protection flag per fighter.
      expect(JSON.stringify(response).length).toBeLessThan(120_000);
    }
  });

  it('reports reference sequence metrics and marks unavailable dice metrics', async () => {
    const first = createDefaultShootAttack('attack-1');
    first.attacker.attack = 1;
    first.attacker.hit = 2;
    first.attacker.normalDamage = 8;
    first.attacker.criticalDamage = 8;
    first.target.defence = 1;
    first.target.save = 6;
    const second = { ...first, id: 'attack-2', attacker: { ...first.attacker, rerolls: { ...first.attacker.rerolls }, rules: [...first.attacker.rules] }, target: { ...first.target, rerolls: { ...first.target.rerolls }, rules: first.target.rules.map((rule) => ({ ...rule, parameters: rule.parameters ? { ...rule.parameters } : undefined })) } };
    const tab = { ...createDefaultCalculatorTab('shoot-tab'), shoot: { targetHealth: 1, attacks: [first, second] } };
    const response = await calculateCalculatorRequest({ requestId: 'conditional', tab }, runRustCalculator);

    expect(response.ok).toBe(true);
    if (response.ok && response.display?.mode === 'shoot') {
      expect(response.display.sections[1]?.attackerNormals).toBe(response.display.sections[0]?.attackerNormals);
      expect(response.display.sections[1]?.attackerCrits).toBe(response.display.sections[0]?.attackerCrits);
      expect(response.display.sections[1]?.normalSaves).toBe(response.display.sections[0]?.normalSaves);
      expect(response.display.sections[1]?.criticalSaves).toBe(response.display.sections[0]?.criticalSaves);
      expect(response.display.sections[1]?.incrementalDamage).toBeLessThan(response.display.sections[0]?.incrementalDamage ?? 0);
      expect(response.display.sections[1]?.additionalKillProbability).toBeLessThan(response.display.sections[0]?.additionalKillProbability ?? 0);
    }
  });

  it('uses reference uncapped damage and keeps isolated and sequential shooting metrics consistent', async () => {
    const tab = createDefaultCalculatorTab('bolter-test');
    const attack = tab.shoot.attacks[0]!;
    attack.attacker.attack = 4;
    attack.attacker.hit = 3;
    attack.attacker.normalDamage = 3;
    attack.attacker.criticalDamage = 4;
    attack.attacker.rerolls = { balanced: true, ceaseless: false, relentless: false, basic: 0 };
    attack.target.defence = 3;
    attack.target.save = 5;
    attack.target.rerolls = { balanced: false, ceaseless: true, relentless: false, basic: 0 };
    tab.shoot.targetHealth = 7;
    const response = await calculateCalculatorRequest({ requestId: 'bolter-diagnosis', tab }, runRustCalculator);
    expect(response.ok).toBe(true);
    if (response.ok && response.display?.mode === 'shoot') {
      expect(response.display.killProbability).toBeGreaterThan(0);
      expect(response.display.expectedDamage).toBeGreaterThan(0);
      expect(response.display.sections[0]?.attackerNormals).toBeNull();
      expect(response.display.sections[0]?.normalSaves).toBeNull();
      expect(response.display.sections[0]?.standaloneExpectedDamage).toBeCloseTo(response.display.expectedDamage, 10);
      expect(response.display.sections[0]?.standaloneKillProbability).toBeCloseTo(response.display.killProbability, 10);

      const secondAttack = {
        ...attack,
        id: 'bolter-2',
        attacker: { ...attack.attacker, rerolls: { ...attack.attacker.rerolls }, rules: [...attack.attacker.rules] },
        target: { ...attack.target, rerolls: { ...attack.target.rerolls }, rules: attack.target.rules.map((rule) => ({ ...rule, parameters: rule.parameters ? { ...rule.parameters } : undefined })) },
      };
      const twoAttackResponse = await calculateCalculatorRequest({ requestId: 'two-bolters', tab: { ...tab, shoot: { targetHealth: 7, attacks: [attack, secondAttack] } } }, runRustCalculator);
      expect(twoAttackResponse.ok).toBe(true);
      if (twoAttackResponse.ok && twoAttackResponse.display?.mode === 'shoot') {
        const firstSection = twoAttackResponse.display.sections[0];
        const secondSection = twoAttackResponse.display.sections[1];
        expect(firstSection?.additionalKillProbability).toBeCloseTo(response.display.sections[0]?.additionalKillProbability ?? 0, 10);
        expect((firstSection?.additionalKillProbability ?? 0) + (secondSection?.additionalKillProbability ?? 0)).toBeCloseTo(twoAttackResponse.display.killProbability, 10);
        expect(secondSection?.additionalKillProbability).toBeLessThan(firstSection?.additionalKillProbability ?? 0);
      }
    }
  });

  it('rejects a superseded request and ignores stale responses', async () => {
    const listeners = new Map<string, (event: MessageEvent<unknown>) => void>();
    const worker = {
      postMessage: vi.fn((message: { requestId: string }) => {
        globalThis.setTimeout(() => listeners.get('message')?.({ data: liveResponse(message.requestId) } as MessageEvent<unknown>), message.requestId.endsWith('1') ? 20 : 1);
      }),
      addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => { if (typeof listener === 'function') listeners.set(type, listener as (event: MessageEvent<unknown>) => void); }),
      removeEventListener: vi.fn(),
      terminate: vi.fn(),
    };
    const client = new CalculatorWorkerClient(worker);
    const first = client.calculate(createDefaultCalculatorTab('tab-1'));
    const second = client.calculate(createDefaultCalculatorTab('tab-2'));
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await expect(second).resolves.toMatchObject({ ok: true, requestId: 'calculator-request-2' });
    expect(worker.terminate).not.toHaveBeenCalled();
    client.dispose();
  });

  it('terminates obsolete synchronous work so the newest request starts on a fresh worker', async () => {
    const workers: Array<{ listeners: Map<string, (event: MessageEvent<unknown>) => void>; postMessage: ReturnType<typeof vi.fn>; terminate: ReturnType<typeof vi.fn> }> = [];
    class FakeWorker {
      listeners = new Map<string, (event: MessageEvent<unknown>) => void>();
      postMessage = vi.fn();
      terminate = vi.fn();
      addEventListener(type: string, listener: EventListenerOrEventListenerObject) { if (typeof listener === 'function') this.listeners.set(type, listener as (event: MessageEvent<unknown>) => void); }
      removeEventListener(type: string) { this.listeners.delete(type); }
      constructor() { workers.push(this); }
    }
    vi.stubGlobal('Worker', FakeWorker);
    const client = new CalculatorWorkerClient();
    const obsolete = client.calculate(createDefaultCalculatorTab('obsolete'));
    const obsoleteRejection = expect(obsolete).rejects.toMatchObject({ name: 'AbortError' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const newest = client.calculate(createDefaultCalculatorTab('newest'));
    await obsoleteRejection;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(workers).toHaveLength(2);
    expect(workers[0]?.terminate).toHaveBeenCalledTimes(1);
    expect(workers[1]?.postMessage).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'calculator-request-2' }));
    workers[0]?.listeners.get('message')?.({ data: liveResponse('calculator-request-1') } as MessageEvent<unknown>);
    workers[1]?.listeners.get('message')?.({ data: liveResponse('calculator-request-2') } as MessageEvent<unknown>);
    await expect(newest).resolves.toMatchObject({ ok: true, requestId: 'calculator-request-2' });
    client.dispose();
    vi.unstubAllGlobals();
  });

  it('rejects a malformed response for the active request with a protocol error', async () => {
    const listeners = new Map<string, (event: MessageEvent<unknown>) => void>();
    const worker = {
      postMessage: vi.fn(),
      addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => { if (typeof listener === 'function') listeners.set(type, listener as (event: MessageEvent<unknown>) => void); }),
      removeEventListener: vi.fn(),
      terminate: vi.fn(),
    };
    const client = new CalculatorWorkerClient(worker);
    const request = client.calculate(createDefaultCalculatorTab('malformed'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    listeners.get('message')?.({ data: { ok: true, requestId: 'calculator-request-1', mode: 'shoot', display: { mode: 'fight' } } } as MessageEvent<unknown>);
    await expect(request).rejects.toThrow(/invalid response/i);
    client.dispose();
  });

  it('requires mode-specific outcomes and section summaries in worker responses', () => {
    const shooting = { ok: true, requestId: 'shoot', cacheVersion: 'test', mode: 'shoot', distribution: { totalWeight: '1', outcomes: [{ value: { healthAfter: 8, totalEffectiveDamage: 0 }, weight: '1' }] }, shootingSummary: { sections: [] } };
    expect(() => parseSavedCalculatorResponse(shooting)).not.toThrow();
    expect(calculatorWorkerResponseSchema.safeParse(shooting).success).toBe(false);
    expect(() => parseSavedCalculatorResponse({ ...shooting, mode: 'fight' })).toThrow();
    expect(() => parseSavedCalculatorResponse({ ...shooting, shootingSummary: undefined })).toThrow();
  });
});

