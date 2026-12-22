import { z } from 'zod';

export const lookupKinds = ['team', 'map', 'critOp', 'tacOp', 'primary'] as const;
export const lookupKindSchema = z.enum(lookupKinds);
export type LookupKind = z.infer<typeof lookupKindSchema>;

export const lookupValueSchema = z.object({
  id: z.string().min(1),
  kind: lookupKindSchema,
  name: z.string().min(1),
  active: z.boolean(),
  isOfficial: z.boolean(),
});
export type LookupValue = z.infer<typeof lookupValueSchema>;

/** Used for exact canonical/alias keys, never for fuzzy guesses. */
export function lookupNameKey(name: string): string {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Stable IDs shared by initial seeding and user-editable option imports. */
export function lookupIdForName(kind: LookupKind, name: string): string {
  if (kind === 'primary') {
    const id = ({ 'Crit Op': 'critOp', 'Tac Op': 'tacOp', 'Kill Op': 'killOp' } as const)[name as 'Crit Op' | 'Tac Op' | 'Kill Op'];
    if (!id) throw new Error(`Unsupported primary category: ${name}`);
    return id;
  }
  const slug = lookupNameKey(name).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!slug) throw new Error(`Cannot create a lookup ID for ${kind}: ${name}`);
  return `${kind}-${slug}`;
}
