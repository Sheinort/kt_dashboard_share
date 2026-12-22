import { z } from 'zod';
import type { ModifierKey, UiSettings } from './settings-types';

const modifierKeySchema = z.enum(['ctrl', 'alt', 'shift', 'meta'] satisfies [ModifierKey, ...ModifierKey[]]);

export const uiSettingsSchema = z.strictObject({
  themeId: z.string().min(1).max(128),
  layoutMode: z.enum(['desktop', 'mobile']),
  rulePresentation: z.enum(['list', 'buttons']),
  stepperButtons: z.boolean().nullable().default(null),
  bindings: z.strictObject({
    common: z.strictObject({
      stepUpModifier: modifierKeySchema,
      stepDownModifier: modifierKeySchema,
    }),
    dashboard: z.strictObject({
      addMatch: z.string().min(1).max(64),
      openCalculator: z.string().min(1).max(64),
    }),
    calculator: z.strictObject({
      newTab: z.string().min(1).max(64),
    }),
  }),
});

export function parseUiSettings(value: unknown): UiSettings {
  const parsed = uiSettingsSchema.safeParse(value);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'settings'}: ${issue.message}`).join('; ');
    throw new Error(`Invalid settings. ${details}`);
  }
  return parsed.data;
}
