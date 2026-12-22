import { describe, expect, it } from 'vitest';
import { generateDiceDistribution, sumDistributionWeights, type DicePool } from '../src/domain/calculator/legacy/dice-distribution';
import { allocateRerolls } from '../src/domain/calculator/legacy/rerolls';

const noRerolls = { balanced: false, ceaseless: false, relentless: false, basic: 0 };
const pool = (distribution: ReturnType<typeof generateDiceDistribution>, value: DicePool) => distribution.outcomes.find((outcome) => JSON.stringify(outcome.value) === JSON.stringify(value));

describe('exact d6 distributions', () => {
  it('classifies one die at 4+ as 1/2 failure, 1/3 normal, and 1/6 critical', () => {
    const distribution = generateDiceDistribution(1, 4, noRerolls);
    expect(distribution.totalWeight).toBe(36n);
    expect(pool(distribution, { failures: 1, normals: 0, crits: 0 })?.weight).toBe(18n);
    expect(pool(distribution, { failures: 0, normals: 1, crits: 0 })?.weight).toBe(12n);
    expect(pool(distribution, { failures: 0, normals: 0, crits: 1 })?.weight).toBe(6n);
    expect(sumDistributionWeights(distribution)).toBe(distribution.totalWeight);
  });

  it('matches a raw two-die enumerator for classification', () => {
    const distribution = generateDiceDistribution(2, 4, noRerolls);
    const expected = new Map<string, number>();
    for (let first = 1; first <= 6; first += 1) for (let second = 1; second <= 6; second += 1) {
      const faces = [first, second];
      const value: DicePool = { failures: faces.filter((face) => face < 4).length, normals: faces.filter((face) => face >= 4 && face < 6).length, crits: faces.filter((face) => face === 6).length };
      const key = JSON.stringify(value);
      expected.set(key, (expected.get(key) ?? 0) + 1);
    }
    for (const outcome of distribution.outcomes) expect(outcome.weight / 36n).toBe(BigInt(expected.get(JSON.stringify(outcome.value)) ?? 0));
  });
});

describe('maximum-failures reroll allocation', () => {
  it('supports Balanced, Ceaseless, Relentless, and Basic Reroll quantity', () => {
    expect(allocateRerolls([1, 2, 4, 6], 4, { balanced: true, ceaseless: false, relentless: false, basic: 0 }).count).toBe(1);
    expect([...allocateRerolls([1, 2, 2, 3], 4, { balanced: false, ceaseless: true, relentless: false, basic: 0 }).byFace.entries()]).toEqual([[2, 2]]);
    expect(allocateRerolls([1, 2, 3], 4, { balanced: false, ceaseless: false, relentless: true, basic: 0 }).count).toBe(3);
    expect(allocateRerolls([1, 2, 3], 4, { balanced: false, ceaseless: false, relentless: false, basic: 2 }).count).toBe(2);
  });

  it('never selects one failed die twice when reroll sources overlap', () => {
    const allocation = allocateRerolls([1, 2, 2, 3], 4, { balanced: true, ceaseless: true, relentless: false, basic: 1 });
    expect(allocation.count).toBe(4);
    expect([...allocation.byFace.entries()]).toEqual([[2, 2], [1, 1], [3, 1]]);
  });
});
