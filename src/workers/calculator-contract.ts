import { z } from 'zod';
import { CALCULATOR_ENGINE_CACHE_VERSION } from '../domain/calculator/cache';
import type { CalculatorMode, CalculatorTab } from '../domain/calculator/types';
import type { FightOutcome } from '../domain/calculator/legacy/fight';
import type { ShootingAttackOutcome } from '../domain/calculator/legacy/shooting';
import type { FightSequenceOutcome, FightSequenceSummaryOutcome, ShootingSequenceOutcome, ShootingSequenceSummaryOutcome } from '../domain/calculator/legacy/sequence';

export type CalculatorWorkerRequest = {
  requestId: string;
  tab: CalculatorTab;
};

export type SerializedDistribution<T> = {
  totalWeight: string;
  outcomes: Array<{ value: T; weight: string }>;
};

export type SerializedShootingSequenceSummary = {
  sections: Array<{
    executedWeight: string;
    killedWeight: string;
    attackerNormals: string;
    attackerCrits: string;
    normalSaves: string;
    criticalSaves: string;
    normalDamageDealt: string;
    criticalDamageDealt: string;
    anyDamageDealt: string;
    criticalThroughSaves: string;
    incrementalDamage: string;
    targetDeadAfter: string;
  }>;
};

export type SerializedFightSequenceSummary = {
  sections: Array<{
    fighterNormals: string;
    fighterCrits: string;
    retaliatorNormals: string;
    retaliatorCrits: string;
    fighterHealthAfter: string;
    retaliatorHealthAfter: string;
    fighterDamage: string;
    retaliatorDamage: string;
    fighterDeadAfter: string;
    retaliatorDeadAfter: string;
  }>;
};

export type CalculatorDisplayResult =
  | {
    mode: 'shoot';
    killProbability: number;
    expectedDamage: number;
    health: Array<[number, number]>;
  sections: Array<{ sourceIndex?: number; useNumber?: number; attackerNormals: number | null; attackerCrits: number | null; normalSaves: number | null; criticalSaves: number | null; anyDamageProbability: number | null; criticalThroughSavesProbability: number | null; incrementalDamage: number; additionalKillProbability: number; standaloneExpectedDamage: number; standaloneKillProbability: number; targetDeadAfter: number }>;
  }
  | {
    mode: 'fight';
    fighterDeathProbability: number;
    retaliatorDeathProbability: number;
    fighterAverageHealth: number;
    retaliatorAverageHealth: number;
    fighterHealth: Array<[number, number]>;
    retaliatorHealth: Array<[number, number]>;
    sections: Array<{ sourceIndex?: number; useNumber?: number; fighterNormals: number | null; fighterCrits: number | null; retaliatorNormals: number | null; retaliatorCrits: number | null; fighterHealthAfter: number; retaliatorHealthAfter: number; fighterDeadAfter: number; retaliatorDeadAfter: number }>;
  };

export type CalculatorWorkerSuccess = {
  ok: true;
  requestId: string;
  cacheVersion: string;
  mode: CalculatorMode;
  engine?: 'rust' | 'reference-csharp';
  referenceResult?: unknown;
  distribution?: SerializedDistribution<ShootingAttackOutcome | FightOutcome | ShootingSequenceOutcome | ShootingSequenceSummaryOutcome | FightSequenceOutcome | FightSequenceSummaryOutcome>;
  shootingSummary?: SerializedShootingSequenceSummary;
  fightSummary?: SerializedFightSequenceSummary;
  display?: CalculatorDisplayResult;
};

export type CalculatorWorkerFailure = {
  ok: false;
  requestId: string;
  error: string;
};

export type CalculatorWorkerResponse = CalculatorWorkerSuccess | CalculatorWorkerFailure;

const displaySectionShootSchema = z.object({ sourceIndex: z.number().int().nonnegative().optional(), useNumber: z.number().int().positive().optional(), attackerNormals: z.number().nullable(), attackerCrits: z.number().nullable(), normalSaves: z.number().nullable(), criticalSaves: z.number().nullable(), anyDamageProbability: z.number().nullable(), criticalThroughSavesProbability: z.number().nullable(), incrementalDamage: z.number(), additionalKillProbability: z.number(), standaloneExpectedDamage: z.number(), standaloneKillProbability: z.number(), targetDeadAfter: z.number() });
const displaySectionFightSchema = z.object({ sourceIndex: z.number().int().nonnegative().optional(), useNumber: z.number().int().positive().optional(), fighterNormals: z.number().nullable(), fighterCrits: z.number().nullable(), retaliatorNormals: z.number().nullable(), retaliatorCrits: z.number().nullable(), fighterHealthAfter: z.number(), retaliatorHealthAfter: z.number(), fighterDeadAfter: z.number(), retaliatorDeadAfter: z.number() });
const shootDisplaySchema = z.object({ mode: z.literal('shoot'), killProbability: z.number(), expectedDamage: z.number(), health: z.array(z.tuple([z.number(), z.number()])), sections: z.array(displaySectionShootSchema) });
const fightDisplaySchema = z.object({ mode: z.literal('fight'), fighterDeathProbability: z.number(), retaliatorDeathProbability: z.number(), fighterAverageHealth: z.number(), retaliatorAverageHealth: z.number(), fighterHealth: z.array(z.tuple([z.number(), z.number()])), retaliatorHealth: z.array(z.tuple([z.number(), z.number()])), sections: z.array(displaySectionFightSchema) });
export const calculatorWorkerResponseSchema = z.union([
  z.object({ ok: z.literal(true), requestId: z.string().trim().min(1), cacheVersion: z.literal(CALCULATOR_ENGINE_CACHE_VERSION), engine: z.literal('rust'), mode: z.literal('shoot'), display: shootDisplaySchema, referenceResult: z.object({ attacks: z.array(z.unknown()), combined: z.object({}).passthrough() }).passthrough() }),
  z.object({ ok: z.literal(true), requestId: z.string().trim().min(1), cacheVersion: z.literal(CALCULATOR_ENGINE_CACHE_VERSION), engine: z.literal('rust'), mode: z.literal('fight'), display: fightDisplaySchema, referenceResult: z.object({ fights: z.array(z.unknown()), combined: z.object({}).passthrough() }).passthrough() }),
  z.object({ ok: z.literal(false), requestId: z.string().trim().min(1), error: z.string().trim().min(1) }),
]);

// Stored C# results keep their original identity and version. Live responses
// use the current schema above; loading an old snapshot never recalculates it.
export function parseSavedCalculatorResponse(input: unknown): CalculatorWorkerResponse {
const serializedDistributionSchema = z.object({
  totalWeight: z.string().regex(/^\d+$/),
});
const serializedShootingOutcomeSchema = z.object({ healthAfter: z.number().int().nonnegative(), totalEffectiveDamage: z.number().int().nonnegative() });
const serializedFightOutcomeSchema = z.object({ fighterHealth: z.number().int().nonnegative(), retaliatorHealth: z.number().int().nonnegative() });
const serializedShootingSequenceSummarySchema = z.object({
  sections: z.array(z.object({
    executedWeight: z.string().regex(/^\d+$/),
    killedWeight: z.string().regex(/^\d+$/),
    attackerNormals: z.string().regex(/^\d+$/),
    attackerCrits: z.string().regex(/^\d+$/),
    normalSaves: z.string().regex(/^\d+$/),
    criticalSaves: z.string().regex(/^\d+$/),
    normalDamageDealt: z.string().regex(/^\d+$/),
    criticalDamageDealt: z.string().regex(/^\d+$/),
    anyDamageDealt: z.string().regex(/^\d+$/),
    criticalThroughSaves: z.string().regex(/^\d+$/),
    incrementalDamage: z.string().regex(/^\d+$/),
    targetDeadAfter: z.string().regex(/^\d+$/),
  })),
});
const serializedFightSequenceSummarySchema = z.object({
  sections: z.array(z.object({
    fighterNormals: z.string().regex(/^\d+$/),
    fighterCrits: z.string().regex(/^\d+$/),
    retaliatorNormals: z.string().regex(/^\d+$/),
    retaliatorCrits: z.string().regex(/^\d+$/),
    fighterHealthAfter: z.string().regex(/^\d+$/),
    retaliatorHealthAfter: z.string().regex(/^\d+$/),
    fighterDamage: z.string().regex(/^\d+$/),
    retaliatorDamage: z.string().regex(/^\d+$/),
    fighterDeadAfter: z.string().regex(/^\d+$/),
    retaliatorDeadAfter: z.string().regex(/^\d+$/),
  })),
});

  return z.union([
  z.object({ ok: z.literal(true), requestId: z.string().trim().min(1), cacheVersion: z.string().trim().min(1), mode: z.literal('shoot'), distribution: serializedDistributionSchema.extend({ outcomes: z.array(z.object({ value: serializedShootingOutcomeSchema, weight: z.string().regex(/^\d+$/) })) }), shootingSummary: serializedShootingSequenceSummarySchema, display: shootDisplaySchema.optional() }),
  z.object({ ok: z.literal(true), requestId: z.string().trim().min(1), cacheVersion: z.string().trim().min(1), mode: z.literal('fight'), distribution: serializedDistributionSchema.extend({ outcomes: z.array(z.object({ value: serializedFightOutcomeSchema, weight: z.string().regex(/^\d+$/) })) }), fightSummary: serializedFightSequenceSummarySchema, display: fightDisplaySchema.optional() }),
  calculatorWorkerResponseSchema,
  z.object({ ok: z.literal(true), requestId: z.string().min(1), cacheVersion: z.string().min(1), engine: z.literal('rust'), mode: z.literal('shoot'), display: shootDisplaySchema, referenceResult: z.unknown() }),
  z.object({ ok: z.literal(true), requestId: z.string().min(1), cacheVersion: z.string().min(1), engine: z.literal('rust'), mode: z.literal('fight'), display: fightDisplaySchema, referenceResult: z.unknown() }),
  z.object({ ok: z.literal(true), requestId: z.string().trim().min(1), cacheVersion: z.string().min(1), engine: z.literal('reference-csharp'), mode: z.literal('shoot'), display: shootDisplaySchema, referenceResult: z.unknown() }),
  z.object({ ok: z.literal(true), requestId: z.string().trim().min(1), cacheVersion: z.string().min(1), engine: z.literal('reference-csharp'), mode: z.literal('fight'), display: fightDisplaySchema, referenceResult: z.unknown() }),
  ]).parse(input) as CalculatorWorkerResponse;
}

export function parseCalculatorWorkerResponse(input: unknown): CalculatorWorkerResponse {
  return calculatorWorkerResponseSchema.parse(input) as CalculatorWorkerResponse;
}
