import type { CalculatorTab } from '../domain/calculator/types';
import type { CalculatorWorkerSuccess } from '../workers/calculator-contract';

/** A completed result remains paired with the exact inputs and labels that produced it. */
export type CompletedCalculatorResult = { response: CalculatorWorkerSuccess; inputKey: string; tab: CalculatorTab };
