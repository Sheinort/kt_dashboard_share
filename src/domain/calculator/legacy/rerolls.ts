import type { RerollState } from '../types';

export type RerollAllocation = {
  byFace: ReadonlyMap<number, number>;
  count: number;
};

function addFace(allocation: Map<number, number>, face: number, count: number): number {
  if (count <= 0) return 0;
  allocation.set(face, (allocation.get(face) ?? 0) + count);
  return count;
}

/** Selects each eligible rolled die at most once, with critical fishing taking precedence. */
export function allocateRerolls(faces: readonly number[], hit: number, rerolls: RerollState, lethalThreshold = 6): RerollAllocation {
  if (rerolls.critFishRelentless) {
    const allocation = new Map<number, number>();
    const eligible = faces.filter(face => face < lethalThreshold);
    for (const face of eligible) addFace(allocation, face, 1);
    return { byFace: allocation, count: eligible.length };
  }
  const failures = faces.filter((face) => face < hit && face < lethalThreshold);
  const allocation = new Map<number, number>();
  if (!failures.length) return { byFace: allocation, count: 0 };

  if (rerolls.relentless) {
    for (const face of failures) addFace(allocation, face, 1);
    return { byFace: allocation, count: failures.length };
  }

  if (rerolls.ceaseless) {
    const counts = new Map<number, number>();
    for (const face of failures) counts.set(face, (counts.get(face) ?? 0) + 1);
    const selectedFace = [...counts.entries()].sort(([leftFace, leftCount], [rightFace, rightCount]) => rightCount - leftCount || leftFace - rightFace)[0]?.[0];
    if (selectedFace !== undefined) addFace(allocation, selectedFace, counts.get(selectedFace) ?? 0);
  }

  const supplementalSlots = rerolls.basic + (rerolls.balanced ? 1 : 0);
  const targetCount = [...allocation.values()].reduce((sum, count) => sum + count, 0) + supplementalSlots;
  if (supplementalSlots > 0) {
    const counts = new Map<number, number>();
    for (const face of failures) counts.set(face, (counts.get(face) ?? 0) + 1);
    for (const [face, count] of [...counts.entries()].sort(([left], [right]) => left - right)) {
      const available = count - (allocation.get(face) ?? 0);
      const selected = Math.min(available, targetCount - [...allocation.values()].reduce((sum, value) => sum + value, 0));
      addFace(allocation, face, selected);
      if ([...allocation.values()].reduce((sum, value) => sum + value, 0) >= targetCount) break;
    }
  }

  return { byFace: allocation, count: [...allocation.values()].reduce((sum, count) => sum + count, 0) };
}
