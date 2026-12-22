import { CalculatorWorkspace } from './CalculatorWorkspace';
import type { CalculatorRepository } from '../repositories/calculator-repository';

export function CalculatorApp({ repository = null }: { repository?: CalculatorRepository | null }) {
  return <CalculatorWorkspace repository={repository} />;
}
