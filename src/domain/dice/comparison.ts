export const DICE_SIDES = 6;
export const MIN_DICE_COUNT = 1;
export const MAX_DICE_COUNT = 9_999;

export const FACE_VALUES = [1, 2, 3, 4, 5, 6] as const;
export type FaceValue = typeof FACE_VALUES[number];

export const COMPARISON_OPERATORS = ['=', '>', '>=', '<', '<='] as const;
export type ComparisonOperator = typeof COMPARISON_OPERATORS[number];

export const COMPARISON_OPERATOR_LABELS: Record<ComparisonOperator, string> = {
  '=': '=',
  '>': '>',
  '>=': '≥',
  '<': '<',
  '<=': '≤',
};

export function parseDiceCount(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  if (!text || !/^\d+$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) && parsed >= MIN_DICE_COUNT && parsed <= MAX_DICE_COUNT ? parsed : null;
}

export function parseFaceValue(value: unknown): FaceValue | null {
  const parsed = parseDiceCount(value);
  return parsed !== null && parsed <= DICE_SIDES ? parsed as FaceValue : null;
}

export function faceMatchProbability(operator: ComparisonOperator, face: FaceValue): number {
  switch (operator) {
    case '=': return 1 / DICE_SIDES;
    case '>': return (DICE_SIDES - face) / DICE_SIDES;
    case '>=': return (DICE_SIDES - face + 1) / DICE_SIDES;
    case '<': return (face - 1) / DICE_SIDES;
    case '<=': return face / DICE_SIDES;
  }
}

function logCombination(n: number, k: number): number {
  const terms = Math.min(k, n - k);
  let result = 0;
  for (let index = 1; index <= terms; index += 1) result += Math.log(n - terms + index) - Math.log(index);
  return result;
}

/** Probability that at least `requiredDice` successes occur in `diceCount` trials. */
export function probabilityAtLeast(diceCount: number, requiredDice: number, successProbability: number): number {
  if (!Number.isSafeInteger(diceCount) || diceCount < 0) throw new RangeError('diceCount must be a non-negative integer.');
  if (!Number.isSafeInteger(requiredDice)) throw new RangeError('requiredDice must be an integer.');
  if (!Number.isFinite(successProbability) || successProbability < 0 || successProbability > 1) throw new RangeError('successProbability must be between 0 and 1.');
  if (requiredDice <= 0) return 1;
  if (requiredDice > diceCount || successProbability === 0) return 0;
  if (successProbability === 1) return 1;

  const failureProbability = 1 - successProbability;
  const mode = Math.min(diceCount, Math.floor((diceCount + 1) * successProbability));
  const masses = new Array<number>(diceCount + 1).fill(0);
  masses[mode] = Math.exp(logCombination(diceCount, mode) + mode * Math.log(successProbability) + (diceCount - mode) * Math.log(failureProbability));

  for (let index = mode; index > 0; index -= 1) {
    masses[index - 1] = masses[index]! * index / (diceCount - index + 1) * failureProbability / successProbability;
  }
  for (let index = mode; index < diceCount; index += 1) {
    masses[index + 1] = masses[index]! * (diceCount - index) / (index + 1) * successProbability / failureProbability;
  }

  let result = 0;
  for (let index = requiredDice; index <= diceCount; index += 1) result += masses[index]!;
  return Math.max(0, Math.min(1, result));
}

export function calculateDiceComparisonProbability(
  diceCount: number,
  requiredDice: number,
  operator: ComparisonOperator,
  face: FaceValue,
): number {
  return probabilityAtLeast(diceCount, requiredDice, faceMatchProbability(operator, face));
}
