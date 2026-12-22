import { memo, useMemo } from 'react';
import { aggregateCategoryPerformance, aggregateOperationPerformance, type OperationCatalog } from '../domain/analytics';
import type { MatchRecord } from '../repositories/match-repository';
import { OperationChart } from './OperationChart';

export const OperationCharts = memo(function OperationCharts({ matches, names, operationCatalog, includeZero }: { matches: MatchRecord[]; names: ReadonlyMap<string, string>; operationCatalog: OperationCatalog; includeZero: boolean }) {
  const operations = useMemo(() => aggregateOperationPerformance(matches, names, operationCatalog, includeZero), [matches, names, operationCatalog, includeZero]);
  const categoryAverages = useMemo(() => aggregateCategoryPerformance(matches, includeZero), [matches, includeZero]);
  return <section className="scoring-data-section" aria-labelledby="scoring-data-heading"><h2 id="scoring-data-heading">Scoring data</h2><div className="operation-charts operation-charts--history"><OperationChart title="Tac Op" data={operations.tacOp} tone="var(--c1)" chartId="history-tac-op" /><OperationChart title="Crit Op" data={operations.critOp} tone="var(--c2)" chartId="history-crit-op" /><div className="operation-chart-stack"><OperationChart title="Average score by category" data={categoryAverages} tone="var(--c162)" chartId="history-category-average" /><OperationChart title="Primary score" maxScore={3} data={operations.primary} tone="var(--c3)" chartId="history-primary-score" /></div></div></section>;
});

