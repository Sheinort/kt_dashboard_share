import { z } from 'zod';
import { repairSectionIds } from './section-identity';
import { MAX_ATTACK_USES } from './attack-uses';
import { CALCULATOR_WINDOW_MAX_HEIGHT, CALCULATOR_WINDOW_MAX_WIDTH, CALCULATOR_WINDOW_MIN_HEIGHT, CALCULATOR_WINDOW_MIN_WIDTH, createDefaultReduceDamageRule, DEFAULT_TARGET_DEFENCE } from './defaults';
import type { SelectedRule } from './types';

const integer = z.number().int();
const boundedInteger = (min: number, max: number) => integer.min(min).max(max);

export const rerollStateSchema = z.object({
  balanced: z.boolean(),
  ceaseless: z.boolean(),
  relentless: z.boolean(),
  critFishRelentless: z.boolean().default(false),
  basic: boundedInteger(0, 36),
});

export const selectedRuleSchema = z.object({
  id: z.string().trim().min(1).transform(id => id === 'ignoreFirstCriticalDamage' ? 'ignoreAnyDamage' : id),
  quantity: boundedInteger(1, 36).optional(),
  mode: z.enum(['none', 'all', 'normal']).optional(),
  parameters: z.record(z.string().trim().min(1), integer).optional(),
});

const rulesSchema = z.array(selectedRuleSchema).superRefine((rules, context) => {
  const ids = new Set<string>();
  for (const [index, rule] of rules.entries()) {
    if (rule.id === 'basicReroll') continue;
    if (ids.has(rule.id)) context.addIssue({ code: 'custom', path: [index, 'id'], message: 'A rule type cannot repeat within one profile.' });
    if (rule.id === 'reduceDamage') {
      const threshold = rule.parameters?.threshold;
      const roll = rule.parameters?.roll;
      if (threshold !== undefined && (threshold < 2 || threshold > 4)) context.addIssue({ code: 'custom', path: [index, 'parameters', 'threshold'], message: 'Reduce Damage threshold must be between 2 and 4.' });
      if (roll !== undefined && (roll === 1 || roll < 0 || roll > 6)) context.addIssue({ code: 'custom', path: [index, 'parameters', 'roll'], message: 'Reduce Damage roll must be ⟲ or between 2 and 6.' });
    }
    if (rule.id === 'lethal') {
      const threshold = rule.parameters?.threshold;
      if (threshold !== undefined && (threshold < 2 || threshold > 6)) context.addIssue({ code: 'custom', path: [index, 'parameters', 'threshold'], message: 'Lethal threshold must be between 2 and 6.' });
    }
    if (rule.id === 'lethal3' || rule.id === 'lethal4' || rule.id === 'lethal5') {
      if (rule.parameters && Object.keys(rule.parameters).length > 0) context.addIssue({ code: 'custom', path: [index, 'parameters'], message: `${rule.id} does not accept parameters.` });
    }
    ids.add(rule.id);
  }
});

function ensureReduceDamageRule<T extends { rules: SelectedRule[] }>(profile: T): T {
  return profile.rules.some((rule) => rule.id === 'reduceDamage') ? profile : { ...profile, rules: [...profile.rules, createDefaultReduceDamageRule()] };
}

export const shootAttackerSchema = z.object({
  weaponName: z.string(),
  attack: boundedInteger(1, 6),
  hit: boundedInteger(2, 6),
  normalDamage: boundedInteger(0, 8),
  criticalDamage: boundedInteger(0, 8),
  mortalWounds: boundedInteger(0, 6),
  piercing: boundedInteger(0, 2),
  piercingMode: z.enum(['piercing', 'piercingCrits']),
  accurate: boundedInteger(0, 3),
  accurateMode: z.enum(['accurate', 'criticalAccurate']),
  rerolls: rerollStateSchema,
  rules: rulesSchema,
});

const shootTargetInputSchema = z.object({
  targetName: z.string().default(''),
  defence: boundedInteger(1, 4),
  save: boundedInteger(2, 6),
  retainedNormalSaves: boundedInteger(0, 4),
  retainedCriticalSaves: boundedInteger(0, 4),
  obscured: z.boolean(),
  rerolls: rerollStateSchema,
  rules: rulesSchema,
});

export const shootTargetSchema = shootTargetInputSchema.transform((target) => ensureReduceDamageRule({ ...target, defence: DEFAULT_TARGET_DEFENCE }));

export const shootAttackSchema = z.object({
  id: z.string().trim().min(1),
  enabled: z.boolean(),
  useCount: boundedInteger(1, MAX_ATTACK_USES).default(1),
  attacker: shootAttackerSchema,
  target: shootTargetSchema,
});

export const shootStateSchema = z.object({
  targetHealth: boundedInteger(1, 25),
  attacks: z.array(shootAttackSchema).min(1).max(5),
}).superRefine((state, context) => {
  if (!state.attacks.some((attack) => attack.enabled)) context.addIssue({ code: 'custom', path: ['attacks'], message: 'At least one shooting attack must be enabled.' });
});

export const fightProfileSchema = z.object({
  weaponName: z.string(),
  attack: boundedInteger(1, 6),
  hit: boundedInteger(2, 6),
  normalDamage: boundedInteger(0, 8),
  criticalDamage: boundedInteger(0, 8),
  rerolls: rerollStateSchema,
  rules: rulesSchema,
}).transform(ensureReduceDamageRule);

export const fightSectionSchema = z.object({
  id: z.string().trim().min(1),
  enabled: z.boolean(),
  useCount: boundedInteger(1, MAX_ATTACK_USES).default(1),
  fighter: fightProfileSchema,
  retaliator: fightProfileSchema,
});

export const fightStateSchema = z.object({
  fighterHealth: boundedInteger(1, 25),
  retaliatorHealth: boundedInteger(1, 25),
  fighterStrategy: z.enum(['optimal', 'killPriority', 'mitigationPriority', 'allStrike', 'parryWhenPossible']).default('optimal').transform(value => value === 'killPriority' || value === 'mitigationPriority' ? 'optimal' as const : value),
  retaliatorStrategy: z.enum(['optimal', 'damagePriority', 'mitigationPriority', 'allStrike', 'parryWhenPossible']).default('optimal').transform(value => value === 'damagePriority' || value === 'mitigationPriority' ? 'optimal' as const : value),
  fights: z.array(fightSectionSchema).min(1).max(3),
}).superRefine((state, context) => {
  if (!state.fights.some((fight) => fight.enabled)) context.addIssue({ code: 'custom', path: ['fights'], message: 'At least one fight must be enabled.' });
});

export const calculatorTabSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  nameSource: z.enum(['auto', 'manual']).default('manual'),
  autoNameNumber: boundedInteger(1, 1000000).optional(),
  titleChances: z.object({
    shoot: z.object({ inputKey: z.string(), probability: z.number().min(0).max(1) }).optional(),
    fight: z.object({ inputKey: z.string(), probability: z.number().min(0).max(1) }).optional(),
  }).optional(),
  profileOrigins: z.record(z.string(), z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('shoot'), weaponId: z.string(), name: z.string(), profile: shootAttackerSchema }),
    z.object({ mode: z.literal('fight'), weaponId: z.string(), name: z.string(), profile: fightProfileSchema, operativeHealth: boundedInteger(1, 25) }),
  ])).optional(),
  mode: z.enum(['shoot', 'fight']),
  shoot: shootStateSchema,
  fight: fightStateSchema,
}).transform(repairSectionIds);

const calculatorWindowStateInputSchema = z.object({
  x: integer.optional(),
  y: integer.optional(),
  width: boundedInteger(CALCULATOR_WINDOW_MIN_WIDTH, CALCULATOR_WINDOW_MAX_WIDTH),
  height: boundedInteger(CALCULATOR_WINDOW_MIN_HEIGHT, CALCULATOR_WINDOW_MAX_HEIGHT),
});

export const calculatorWindowStateSchema = calculatorWindowStateInputSchema;

export const calculatorWorkspaceSchema = z.object({
  schemaVersion: boundedInteger(1, 1),
  tabs: z.array(calculatorTabSchema).min(1),
  activeTabId: z.string().trim().min(1),
  pinnedPanelOpen: z.boolean(),
  pinnedPanelWidth: boundedInteger(180, 640),
  window: calculatorWindowStateSchema,
}).superRefine((workspace, context) => {
  if (!workspace.tabs.some((tab) => tab.id === workspace.activeTabId)) context.addIssue({ code: 'custom', path: ['activeTabId'], message: 'The active tab must exist in the workspace.' });
});

export const calculatorPinSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  position: integer.min(0),
  input: calculatorTabSchema,
  result: z.unknown(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});

export const calculatorRecentSchema = z.object({
  id: z.string().trim().min(1),
  fingerprint: z.string().trim().min(1),
  input: calculatorTabSchema,
  createdAt: z.string().datetime({ offset: true }),
});

const calculatorWeaponBaseSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  nameKey: z.string().trim().min(1),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});

export const calculatorWeaponSchema = z.discriminatedUnion('mode', [
  calculatorWeaponBaseSchema.extend({
    mode: z.literal('shoot'),
    profile: shootAttackerSchema,
    operativeHealth: z.null().optional(),
  }),
  calculatorWeaponBaseSchema.extend({
    mode: z.literal('fight'),
    profile: fightProfileSchema,
    operativeHealth: boundedInteger(1, 25),
  }),
]);

export const calculatorTargetSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  nameKey: z.string().trim().min(1),
  targetHealth: boundedInteger(1, 25),
  profile: shootTargetSchema,
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});

export type CalculatorWorkspaceInput = z.input<typeof calculatorWorkspaceSchema>;
