import { z } from 'zod';
import defaults from './default-config.json';

export const appConfigurationSchema = z.strictObject({
  analytics: z.strictObject({
    minimumSampleSize: z.number().int().positive().default(defaults.analytics.minimumSampleSize),
    rankingPriorGames: z.number().finite().positive().default(defaults.analytics.rankingPriorGames),
  }).prefault({}),
  uiSettings: z.unknown().optional(),
});
export type AppConfiguration = z.infer<typeof appConfigurationSchema>;

/** Missing properties default; invalid JSON, null, and invalid values never do. */
export function parseConfiguration(contents: string): AppConfiguration {
  let value: unknown;
  try { value = JSON.parse(contents); }
  catch { throw new Error('Configuration must contain valid JSON.'); }
  const result = appConfigurationSchema.safeParse(value);
  if (!result.success) {
    const detail = result.error.issues.map((issue) =>
      `${issue.path.join('.') || 'configuration'}: ${issue.message}`,
    ).join('; ');
    throw new Error(`Invalid configuration. ${detail}`);
  }
  return result.data;
}
