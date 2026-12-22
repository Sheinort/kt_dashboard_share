import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { corpus, compare, assertMass } from '../scripts/performance/engine-verification-utils.mjs';

describe('calculator verification', () => {
  it('keeps the frozen Rust/native-WASM request corpus without a C# implementation', () => {
    const expected = JSON.parse(readFileSync('docs/performance/fixtures/rewrite-corpus.json', 'utf8')) as unknown;
    const cases = corpus();
    expect(cases).toEqual(expected);
    expect(cases.length).toBeGreaterThan(3000);
    expect(cases.every(entry => typeof entry.id === 'string' && typeof entry.request === 'object')).toBe(true);
    expect(existsSync('reference-calculator')).toBe(false);
    expect(existsSync('global.json')).toBe(false);
  });
  it('does not wire C# preparation or comparison into npm workflows', () => {
    const pkg = JSON.parse(readFileSync('package.json','utf8')) as { scripts: Record<string,string> };
    expect(pkg.scripts['build:reference']).toBeUndefined();
    expect(pkg.scripts['test:engine-parity']).toBeUndefined();
    expect(Object.values(pkg.scripts).join('\n')).not.toMatch(/dotnet|build:reference|EngineOracle/);
    expect(pkg.scripts.test).toContain('build:engine');
    expect(pkg.scripts.test).toContain('vitest run');
  });
  it('preserves full-output numeric tolerance and discrete support checks', () => {
    expect(() => compare({probability:0.5}, {probability:0.5+1e-12})).not.toThrow();
    expect(() => compare({probability:0.5}, {probability:0.6})).toThrow();
    expect(() => compare({states:[1]}, {states:[1,2]})).toThrow(/support\/keys/);
  });
  it('retains probability-mass failure checks', () => {
    expect(() => assertMass({ health: [{probability:0.25},{probability:0.75}] })).not.toThrow();
    expect(() => assertMass({ health: [{probability:0.25},{probability:0.5}] })).toThrow(/mass/);
    expect(() => assertMass({defenderHealthDistribution:{'8':0.4,'9':0.4}})).toThrow(/mass/);
  });
});
