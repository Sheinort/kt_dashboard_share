import { z } from 'zod';

export const primaryCategories = ['critOp', 'tacOp', 'killOp'] as const;
export const primaryCategoryLabels = { critOp: 'Crit Op', tacOp: 'Tac Op', killOp: 'Kill Op' } as const;
export const primaryCategorySchema = z.enum(primaryCategories);
export type PrimaryCategory = z.infer<typeof primaryCategorySchema>;

export const objectiveScoreSchema = z.number().int().min(0).max(6);
export const opponentScoreSchema = z.number().int().min(0).max(21);
export const scoringInputSchema = z.object({
  critOpScore: objectiveScoreSchema,
  tacOpScore: objectiveScoreSchema,
  killOpScore: objectiveScoreSchema,
  opponentScore: opponentScoreSchema,
  primaryCategory: primaryCategorySchema,
});
export type ScoringInput = z.infer<typeof scoringInputSchema>;

const optionalText = z.string().trim().nullish().transform((value) => value || null);
export const matchDateSchema = z.preprocess(
  (value) => value === '' || value === undefined ? null : value,
  z.iso.date().refine((value) => !value.startsWith('0000'), 'Use a year from 0001 through 9999.').nullable(),
);
const selectionSchema = z.string().trim().min(1, 'Select an option.');

export const matchInputSchema = scoringInputSchema.extend({
  matchDate: matchDateSchema,
  yourTeamId: selectionSchema,
  opponentTeamId: selectionSchema,
  opponentName: optionalText,
  mapId: selectionSchema,
  critOpId: selectionSchema,
  tacOpId: selectionSchema,
  notes: z.string().default(''),
});
export type MatchInput = z.infer<typeof matchInputSchema>;

export const storedMatchSchema = matchInputSchema.extend({
  id: z.string().min(1),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type StoredMatch = z.infer<typeof storedMatchSchema>;

export interface MatchScore {
  primaryScore: number;
  yourScore: number;
  margin: number;
  result: 'WIN' | 'LOSS' | 'DRAW';
}

/** Validate before calculation so bad imports cannot produce plausible totals. */
export function calculateMatchScore(input: ScoringInput): MatchScore {
  const scores = scoringInputSchema.parse(input);
  const selectedScore = {
    critOp: scores.critOpScore, tacOp: scores.tacOpScore, killOp: scores.killOpScore,
  }[scores.primaryCategory];
  const primaryScore = Math.ceil(selectedScore / 2);
  const yourScore = scores.critOpScore + scores.tacOpScore + scores.killOpScore + primaryScore;
  const margin = yourScore - scores.opponentScore;
  return { primaryScore, yourScore, margin, result: margin > 0 ? 'WIN' : margin < 0 ? 'LOSS' : 'DRAW' };
}

export function displayMatchDate(matchDate: string | null): string {
  return matchDateSchema.parse(matchDate) ?? 'Unknown';
}

/** Calendar-day order; UTC creation day is the stable fallback for undated games. */
export function compareMatchHistory(leftInput: StoredMatch, rightInput: StoredMatch): number {
  const leftDay = leftInput.matchDate ?? leftInput.createdAt.slice(0, 10);
  const rightDay = rightInput.matchDate ?? rightInput.createdAt.slice(0, 10);
  return rightDay.localeCompare(leftDay) || rightInput.createdAt.localeCompare(leftInput.createdAt) || leftInput.id.localeCompare(rightInput.id);
}

export function sortMatchHistory(matches: readonly StoredMatch[]): StoredMatch[] {
  return matches.map((match) => storedMatchSchema.parse(match)).sort(compareMatchHistory);
}
