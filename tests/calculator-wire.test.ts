import { describe, expect, it } from 'vitest';
import { decodeCalculatorWire } from '../src/workers/calculator-wire';
describe('lossless calculator wire boundary', () => {
  it('restores repeated values, array order, nulls and prototype-like keys', () => {
    const result = decodeCalculatorWire({ wireVersion: 1, shapes: [['__proto__', 'a']], nodes: [[-1, [1, null, true]], [0, [[0], [0]]]], root: [1] }) as Record<string, unknown>;
    expect(Object.keys(result)).toEqual(['__proto__', 'a']);
    expect(result.a).toEqual([1, null, true]);
    expect(result.a).toBe(result.__proto__);
    expect(JSON.parse(JSON.stringify(result)).a).toEqual([1, null, true]);
  });
  it.each([
    { wireVersion: 2, shapes: [], nodes: [], root: null },
    { wireVersion: 1, shapes: [], nodes: [[-1, [[0]]]], root: [0] },
    { wireVersion: 1, shapes: [], nodes: [], root: [0] },
    { wireVersion: 1, shapes: [['a', 'a']], nodes: [], root: null },
    { wireVersion: 1, shapes: [['a']], nodes: [[0, []]], root: [0] },
    { wireVersion: 1, shapes: [], nodes: [[-2, []]], root: [0] },
    { wireVersion: 1, shapes: [], nodes: [], root: {} },
  ])('rejects malformed or forward references %#', wire => {
    expect(() => decodeCalculatorWire(wire)).toThrow('Invalid calculator wire');
  });
  it('preserves historical complete snapshot objects', () => {
    const full = { mode: 'fight', referenceResult: { complete: true } };
    expect(decodeCalculatorWire(full)).toBe(full);
  });
});
