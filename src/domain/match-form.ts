import { z } from 'zod';
import { matchInputSchema, objectiveScoreSchema, opponentScoreSchema } from './match';
import type { MatchInput } from './match';

export const matchFieldOrder = [
  'matchDate', 'yourTeamId', 'opponentTeamId', 'opponentName', 'mapId', 'opponentScore',
  'critOpId', 'critOpScore', 'tacOpId', 'tacOpScore', 'killOpScore', 'primaryCategory', 'notes',
] as const;
export type MatchField = typeof matchFieldOrder[number];

const wholeNumberText = z.string().trim()
  .min(1, 'Enter a score.')
  .regex(/^\d+$/, 'Enter a whole number.')
  .transform(Number);

/** HTML field values stay strings until validated; an empty score is not zero. */
export const matchFormSchema = matchInputSchema.extend({
  critOpScore: wholeNumberText.pipe(objectiveScoreSchema),
  tacOpScore: wholeNumberText.pipe(objectiveScoreSchema),
  killOpScore: wholeNumberText.pipe(objectiveScoreSchema),
  opponentScore: wholeNumberText.pipe(opponentScoreSchema),
});
export type MatchFormValues = z.input<typeof matchFormSchema>;

export type MatchFormValidation =
  | { success: true; data: MatchInput }
  | { success: false; errors: Partial<Record<MatchField, string>>; firstInvalidField: MatchField | null };

export function validateMatchForm(values: unknown): MatchFormValidation {
  const parsed = matchFormSchema.safeParse(values);
  if (parsed.success) return { success: true, data: parsed.data };
  const errors: Partial<Record<MatchField, string>> = {};
  for (const field of matchFieldOrder) {
    const issue = parsed.error.issues.find((entry) => entry.path[0] === field);
    if (issue) errors[field] = issue.message;
  }
  return { success: false, errors, firstInvalidField: matchFieldOrder.find((field) => errors[field]) ?? null };
}
