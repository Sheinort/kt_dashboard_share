import { allocateRerolls } from './rerolls';
import type { RerollState } from '../types';

export type DicePool = { failures: number; normals: number; crits: number };
export type Weighted<T> = { value: T; weight: bigint };
export type ExactDistribution<T> = { outcomes: Weighted<T>[]; totalWeight: bigint };

const FACE_COUNT = 6;

function choose(n: number, k: number): bigint {
  if (k < 0 || k > n) return 0n;
  const reduced = Math.min(k, n - k);
  let result = 1n;
  for (let index = 1; index <= reduced; index += 1) result = (result * BigInt(n - reduced + index)) / BigInt(index);
  return result;
}

function faceCountOutcomes(dice: number): Weighted<readonly number[]>[] {
  const outcomes: Weighted<readonly number[]>[] = [];
  const counts = Array.from({ length: FACE_COUNT }, () => 0);
  const visit = (face: number, remaining: number, weight: bigint) => {
    if (face === FACE_COUNT - 1) {
      counts[face] = remaining;
      outcomes.push({ value: [...counts], weight: weight * choose(remaining, remaining) });
      counts[face] = 0;
      return;
    }
    for (let count = 0; count <= remaining; count += 1) {
      counts[face] = count;
      visit(face + 1, remaining - count, weight * choose(remaining, count));
    }
    counts[face] = 0;
  };
  visit(0, dice, 1n);
  return outcomes;
}

function classifyFaceCounts(counts: readonly number[], threshold: number, lethalThreshold?: number): DicePool {
  let failures = 0;
  let normals = 0;
  for (let index = 0; index < FACE_COUNT; index += 1) {
    const face = index + 1;
    const critical = face === 6 || (lethalThreshold !== undefined && face >= lethalThreshold);
    if (critical) continue;
    if (face >= threshold) normals += counts[index] ?? 0;
    else failures += counts[index] ?? 0;
  }
  const crits = counts.reduce((total, count, index) => {
    const face = index + 1;
    return total + ((face === 6 || (lethalThreshold !== undefined && face >= lethalThreshold)) ? count : 0);
  }, 0);
  return { failures, normals, crits };
}

function poolKey(pool: DicePool): string {
  return `${pool.failures}:${pool.normals}:${pool.crits}`;
}

function mergeWeighted<T>(outcomes: Iterable<Weighted<T>>, key: (value: T) => string): Weighted<T>[] {
  const merged = new Map<string, Weighted<T>>();
  for (const outcome of outcomes) {
    const existing = merged.get(key(outcome.value));
    if (existing) existing.weight += outcome.weight;
    else merged.set(key(outcome.value), { value: outcome.value, weight: outcome.weight });
  }
  return [...merged.values()];
}

function rerolledFaceOutcomes(selected: number): Weighted<readonly number[]>[] {
  return faceCountOutcomes(selected);
}

export type DiceDistributionOptions = {
  lethalThreshold?: number;
};

/**
 * Generates an exact d6 result distribution. The common denominator is
 * 6^(dice + dice), which accounts for every first-roll and maximum possible
 * one-time reroll outcome without floating-point sampling.
 */
export function generateDiceDistribution(dice: number, hit: number, rerolls: RerollState = { balanced: false, ceaseless: false, relentless: false, basic: 0 }, options: DiceDistributionOptions = {}): ExactDistribution<DicePool> {
  if (!Number.isInteger(dice) || dice < 0) throw new Error('Dice count must be a non-negative integer.');
  if (!Number.isInteger(hit) || hit < 2 || hit > 6) throw new Error('Hit threshold must be between 2 and 6.');
  if (options.lethalThreshold !== undefined && (!Number.isInteger(options.lethalThreshold) || options.lethalThreshold < 2 || options.lethalThreshold > 6)) throw new Error('Lethal threshold must be between 2 and 6.');
  const denominator = 6n ** BigInt(dice * 2);
  const branches: Weighted<DicePool>[] = [];
  for (const firstRoll of faceCountOutcomes(dice)) {
    const faces = firstRoll.value.flatMap((count, index) => Array.from({ length: count }, () => index + 1));
    const allocation = allocateRerolls(faces, hit, rerolls, options.lethalThreshold);
    const retainedCounts = [...firstRoll.value];
    for (const [face, count] of allocation.byFace.entries()) retainedCounts[face - 1] = (retainedCounts[face - 1] ?? 0) - count;
    const retainedPool = classifyFaceCounts(retainedCounts, hit, options.lethalThreshold);
    for (const reroll of rerolledFaceOutcomes(allocation.count)) {
      const finalCounts = retainedCounts.map((count, index) => count + (reroll.value[index] ?? 0));
      const rerollWeight = reroll.weight * (6n ** BigInt(dice - allocation.count));
      branches.push({ value: classifyFaceCounts(finalCounts, hit, options.lethalThreshold), weight: firstRoll.weight * rerollWeight });
    }
    if (allocation.count === 0 && retainedPool.failures + retainedPool.normals + retainedPool.crits !== dice) throw new Error('Dice classification lost a result.');
  }
  const outcomes = mergeWeighted(branches, poolKey);
  const totalWeight = outcomes.reduce((sum, outcome) => sum + outcome.weight, 0n);
  if (totalWeight !== denominator) throw new Error(`Dice distribution did not conserve probability: ${totalWeight} !== ${denominator}.`);
  return { outcomes, totalWeight };
}

export function distributionProbability<T>(distribution: ExactDistribution<T>, outcome: Weighted<T>): number {
  return Number(outcome.weight) / Number(distribution.totalWeight);
}

export function sumDistributionWeights<T>(distribution: ExactDistribution<T>): bigint {
  return distribution.outcomes.reduce((sum, outcome) => sum + outcome.weight, 0n);
}
