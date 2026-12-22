import { StrictMode, useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { CalculatorWorkerSuccess } from '../src/workers/calculator-contract';
import { CalculatorResults } from '../src/app/CalculatorResults';
import '../src/app/ui-colors.css';
import '../src/app/ui-style-config.css';
import '../src/app/base.css';
import '../src/app/calculator.css';
import './calculator-results-preview.css';

type PreviewMode = 'shoot' | 'fight';
type PreviewWidth = 200 | 290 | 320 | 375 | 500;

const shootHealth: Array<[number, number]> = [[0, 0.3305], [1, 0.1122], [2, 0.1009], [3, 0], [4, 0.1078], [5, 0.1675], [6, 0], [7, 0], [8, 0.1811]];
const fighterHealth: Array<[number, number]> = [[0, 0.0947], [1, 0.2273], [2, 0.2003], [3, 0], [4, 0.116], [5, 0.2056], [6, 0], [7, 0], [8, 0.1561]];
const retaliatorHealth: Array<[number, number]> = [[0, 0.103], [1, 0.2361], [2, 0.2035], [3, 0], [4, 0.119], [5, 0.2036], [6, 0], [7, 0], [8, 0.1348]];

function previewResult(mode: PreviewMode, metricsAvailable: boolean): CalculatorWorkerSuccess {
  if (mode === 'shoot') {
    return {
      ok: true,
      requestId: 'calculator-results-preview-shoot',
      cacheVersion: 'preview',
      mode,
      distribution: { totalWeight: '1', outcomes: [] },
      display: {
        mode,
        killProbability: 0.3305,
        expectedDamage: 4.97,
        health: shootHealth,
        sections: [
          { sourceIndex: 0, attackerNormals: metricsAvailable ? 2.67 : null, attackerCrits: metricsAvailable ? 0.67 : null, normalSaves: metricsAvailable ? 0.49 : null, criticalSaves: metricsAvailable ? 0.49 : null, anyDamageProbability: metricsAvailable ? 0.426 : null, criticalThroughSavesProbability: metricsAvailable ? 0.184 : null, incrementalDamage: 3.05, additionalKillProbability: 0.1047, standaloneExpectedDamage: 3.05, standaloneKillProbability: 0.1047, targetDeadAfter: 0.1047 },
          { sourceIndex: 1, attackerNormals: metricsAvailable ? 2.4 : null, attackerCrits: metricsAvailable ? 0.6 : null, normalSaves: metricsAvailable ? 0.5 : null, criticalSaves: metricsAvailable ? 0.45 : null, anyDamageProbability: metricsAvailable ? 0.572 : null, criticalThroughSavesProbability: metricsAvailable ? 0.221 : null, incrementalDamage: 2.73, additionalKillProbability: 0.2258, standaloneExpectedDamage: 3.05, standaloneKillProbability: 0.1047, targetDeadAfter: 0.3305 },
        ],
      },
    } as CalculatorWorkerSuccess;
  }
  return {
    ok: true,
    requestId: 'calculator-results-preview-fight',
    cacheVersion: 'preview',
    mode,
    distribution: { totalWeight: '1', outcomes: [] },
    display: {
      mode,
      fighterDeathProbability: 0.0947,
      retaliatorDeathProbability: 0.103,
      fighterAverageHealth: 3.37,
      retaliatorAverageHealth: 3.22,
      fighterHealth,
      retaliatorHealth,
      sections: [{ fighterNormals: metricsAvailable ? 1.25 : null, fighterCrits: metricsAvailable ? 0.5 : null, retaliatorNormals: metricsAvailable ? 0.75 : null, retaliatorCrits: metricsAvailable ? 0.25 : null, fighterHealthAfter: 3.37, retaliatorHealthAfter: 3.22, fighterDeadAfter: 0.0947, retaliatorDeadAfter: 0.103 }],
    },
  } as CalculatorWorkerSuccess;
}

function App() {
  const [mode, setMode] = useState<PreviewMode>('shoot');
  const [metricsAvailable, setMetricsAvailable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [width, setWidth] = useState<PreviewWidth>(375);
  const [measurement, setMeasurement] = useState('Waiting for result layout…');
  const result = previewResult(mode, metricsAvailable);
  const tab = mode === 'shoot'
    ? { mode, shoot: { targetHealth: 8, attacks: [{ enabled: true, attacker: { weaponName: 'Unnamed weapon' } }, { enabled: true, attacker: { weaponName: 'Long barrel weapon variant' } }] }, fight: { fighterHealth: 8, retaliatorHealth: 8 } }
    : { mode, shoot: { targetHealth: 8 }, fight: { fighterHealth: 8, retaliatorHealth: 8, fights: [{ fighter: { weaponName: 'Unnamed fighter' }, retaliator: { weaponName: 'Unnamed retaliator' } }] } };

  useLayoutEffect(() => {
    const details = document.querySelector<HTMLDetailsElement>('.calculator-intermediate-results');
    if (!details) return;
    details.open = expanded;
    const syncExpanded = () => setExpanded(details.open);
    details.addEventListener('toggle', syncExpanded);
    return () => details.removeEventListener('toggle', syncExpanded);
  }, [mode, metricsAvailable, expanded]);

  useLayoutEffect(() => {
    const root = document.querySelector<HTMLElement>('.calculator-results');
    if (!root) return;
    const numbers = Array.from(root.querySelectorAll<HTMLElement>('.calculator-result-number-decimal')).filter((node) => node.textContent === '.');
    const positions = numbers.map((node) => Math.round(node.getBoundingClientRect().left * 100) / 100);
    const bar = root.querySelector<HTMLElement>('.calculator-result-bar');
    const heading = root.querySelector<HTMLElement>('.calculator-result-summary h4');
    const chevron = root.querySelector<HTMLElement>('.calculator-results-chevron');
    const headingRight = root.querySelector<HTMLElement>('.calculator-intermediate-results h4')?.getBoundingClientRect().right;
    const chevronLeft = chevron?.getBoundingClientRect().left;
    const fightColumns = Array.from(root.querySelectorAll<HTMLElement>('.calculator-fight-result-column, .calculator-health-columns > .calculator-health-chart')).map((node) => {
      const rect = node.getBoundingClientRect();
      return `${Math.round(rect.left)}–${Math.round(rect.right)}`;
    });
    const styles = bar ? getComputedStyle(bar) : null;
    setMeasurement([
      `pane ${root.clientWidth}px (${getComputedStyle(root).paddingInlineStart} inset); occupied ${Math.round(root.getBoundingClientRect().height)}px`,
      `heading→meter ${heading && bar ? Math.round(bar.getBoundingClientRect().top - heading.getBoundingClientRect().bottom) : '—'}px; meter ${styles?.height ?? '—'}`,
      `decimal x: ${positions.length ? positions.join(', ') : '—'}`,
      `details heading→chevron ${headingRight !== undefined && chevronLeft !== undefined ? `${Math.round((chevronLeft - headingRight) * 100) / 100}px` : '—'}`,
      `Fight columns: ${fightColumns.length ? fightColumns.join(', ') : '—'}`,
    ].join('\n'));
  }, [mode, metricsAvailable, expanded, width]);

  return <main className="calculator-results-preview">
    <div className="calculator-results-preview-controls" aria-label="Preview controls">
      <div role="group" aria-label="Mode">
        <button type="button" aria-pressed={mode === 'shoot'} onClick={() => { setMode('shoot'); setExpanded(false); }}>Shoot</button>
        <button type="button" aria-pressed={mode === 'fight'} onClick={() => { setMode('fight'); setExpanded(false); }}>Fight</button>
      </div>
      <button type="button" aria-pressed={expanded} onClick={() => setExpanded((current) => !current)}>{expanded ? 'Collapse details' : 'Expand details'}</button>
      <button type="button" aria-pressed={metricsAvailable} onClick={() => setMetricsAvailable((current) => !current)}>{metricsAvailable ? 'Available metrics' : 'Unavailable metrics'}</button>
      <label>Pane width <select value={width} onChange={(event) => setWidth(Number(event.target.value) as PreviewWidth)}>{[200, 290, 320, 375, 500].map((value) => <option key={value} value={value}>{value}px</option>)}</select></label>
    </div>
    <div className="calculator-results-preview-stage">
      <div className="calculator-results-preview-pane" style={{ width }}>
        <CalculatorResults key={`${mode}-${metricsAvailable}`} result={result} tab={tab} />
      </div>
      <pre className="calculator-results-preview-measurement" aria-live="polite">{measurement}</pre>
    </div>
  </main>;
}

const root = document.getElementById('preview-root');
if (!root) throw new Error('Preview root is missing.');

createRoot(root).render(<StrictMode><App /></StrictMode>);
