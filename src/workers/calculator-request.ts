import {z} from 'zod';
import {calculatorTabSchema} from '../domain/calculator/validation';
import type {CalculatorWorkerRequest} from './calculator-contract';
export const calculatorWorkerRequestSchema = /* @__PURE__ */ (() => z.object({requestId:z.string().trim().min(1),tab:calculatorTabSchema}))();
export function parseCalculatorWorkerRequest(input:unknown):CalculatorWorkerRequest {
  return calculatorWorkerRequestSchema.parse(input) as CalculatorWorkerRequest;
}
