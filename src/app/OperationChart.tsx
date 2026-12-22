import type { OperationPerformance } from '../domain/analytics';

const gameLabel = (games: number) => `${games} ${games === 1 ? 'game' : 'games'}`;

export function OperationChart({ title, data, tone, chartId, maxScore = 6 }: { title: string; data: OperationPerformance[]; tone: string; chartId: string; maxScore?: number }) {
  const describe = (item: OperationPerformance) => `${item.name}: ${item.games ? `${item.average.toFixed(1)} average points` : 'no recorded games'}, ${gameLabel(item.games)}`;
  return <section className="operation-chart" aria-labelledby={chartId}>
    <h3 id={chartId}>{title}</h3>
    {data.length ? <div className="operation-chart-plot" role="list" aria-label={`${title} performance chart. ${data.map(describe).join('; ')}`}>
      {data.map(item => <div className="operation-metric" role="listitem" key={item.id}>
        <span className="operation-metric-name" data-tooltip={item.name}>{item.name}</span>
        <div className="operation-metric-track" aria-label={describe(item)}>
          <span className="operation-metric-fill" style={{ width: `${Math.max(0, Math.min(100, item.average / maxScore * 100))}%`, background: tone }} />
          <strong className="operation-metric-number">{item.games ? item.average.toFixed(1) : <span className="operation-metric-unrecorded">-</span>}</strong>
          <small>{gameLabel(item.games)}</small>
        </div>
      </div>)}
    </div> : <p className="analytics-muted operation-chart-empty">No qualifying data for this category.</p>}
  </section>;
}
