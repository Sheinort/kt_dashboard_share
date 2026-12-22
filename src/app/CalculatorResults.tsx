import { displayResultTab } from '../domain/calculator/profile-identity';
import { memo, useEffect, useMemo, useState } from 'react';
import { formatExpected, formatProbability } from '../domain/calculator/analytics';
import type { FightSequenceOutcome, ShootingSequenceOutcome, ShootingSequenceSummaryOutcome } from '../domain/calculator/legacy/sequence';
import type { CalculatorDisplayResult, CalculatorWorkerSuccess } from '../workers/calculator-contract';
import type { CompletedCalculatorResult } from './calculator-result-view-model';
import { performanceMark } from '../infrastructure/performance';
import healthIcon from '../assets/icons/health-normal.svg?no-inline';

type CalculatorTabView = { mode: 'shoot' | 'fight'; shoot: { targetHealth: number; attacks?: Array<{ enabled?: boolean; useCount?: number; attacker: { weaponName: string } }> }; fight: { fighterHealth: number; retaliatorHealth: number; fights?: Array<{ useCount?: number; fighter: { weaponName: string }; retaliator: { weaponName: string } }> } };
type ResultProp = CalculatorWorkerSuccess | CompletedCalculatorResult;
type ShootDisplay = Extract<CalculatorDisplayResult, { mode: 'shoot' }>;
type FightDisplay = Extract<CalculatorDisplayResult, { mode: 'fight' }>;

function probability(weight: string, totalWeight: string): number {
  return Number(BigInt(weight)) / Number(BigInt(totalWeight));
}

function expectedNumerator(numerator: string, totalWeight: string): number {
  const denominator = BigInt(totalWeight);
  return denominator > 0n ? Number(BigInt(numerator)) / Number(denominator) : 0;
}

function formatUnavailableExpected(value: number | null): string {
  return value === null ? 'Unavailable' : formatExpected(value);
}

function formatIntegerProbability(probabilityValue: number | null): string {
  if (probabilityValue === null) return 'Unavailable';
  return `${Math.round(probabilityValue * 100)}%`;
}

function formatResultProbability(value: number): string {
  if (value > 0 && value * 100 < 0.01) return '<0.01%';
  return `${(value * 100).toFixed(2)}%`;
}

function formatResultHealth(value: number): string {
  return value.toFixed(2);
}

function normalizeShootResult(result: CalculatorWorkerSuccess): ShootDisplay {
  const outcomes = result.distribution!.outcomes as Array<{ value: ShootingSequenceOutcome | ShootingSequenceSummaryOutcome; weight: string }>;
  const total = result.distribution!.totalWeight;
  let killProbability = 0;
  let expectedDamage = 0;
  const health = new Map<number, number>();
  for (const outcome of outcomes) {
    const chance = probability(outcome.weight, total);
    if (outcome.value.healthAfter === 0) killProbability += chance;
    expectedDamage += outcome.value.totalEffectiveDamage * chance;
    health.set(outcome.value.healthAfter, (health.get(outcome.value.healthAfter) ?? 0) + chance);
  }
  const sections = result.shootingSummary?.sections.map((section) => ({
    additionalKillProbability: expectedNumerator(section.killedWeight, total),
    attackerNormals: expectedNumerator(section.attackerNormals, section.executedWeight),
    attackerCrits: expectedNumerator(section.attackerCrits, section.executedWeight),
    normalSaves: expectedNumerator(section.normalSaves, section.executedWeight),
    criticalSaves: expectedNumerator(section.criticalSaves, section.executedWeight),
    anyDamageProbability: expectedNumerator(section.anyDamageDealt, section.executedWeight),
    criticalThroughSavesProbability: expectedNumerator(section.criticalThroughSaves, section.executedWeight),
    incrementalDamage: expectedNumerator(section.incrementalDamage, total),
    standaloneExpectedDamage: expectedNumerator(section.incrementalDamage, section.executedWeight),
    standaloneKillProbability: expectedNumerator(section.killedWeight, section.executedWeight),
    targetDeadAfter: expectedNumerator(section.targetDeadAfter, total),
  })) ?? (() => {
    const first = outcomes[0]?.value as ShootingSequenceOutcome | undefined;
    return first?.sections.map((_, index) => {
      const metrics = { attackerNormals: 0, attackerCrits: 0, normalSaves: 0, criticalSaves: 0, anyDamageProbability: 0, criticalThroughSavesProbability: 0, incrementalDamage: 0, additionalKillProbability: 0, standaloneExpectedDamage: 0, standaloneKillProbability: 0, targetDeadAfter: 0 };
      for (const outcome of outcomes) {
        const section = (outcome.value as ShootingSequenceOutcome).sections[index];
        if (!section) continue;
        const chance = probability(outcome.weight, total);
        metrics.attackerNormals += section.attacker.normals * chance;
        metrics.attackerCrits += section.attacker.crits * chance;
        metrics.normalSaves += section.saves.normals * chance;
        metrics.criticalSaves += section.saves.crits * chance;
        if (section.normalDamageDealt || section.criticalDamageDealt) metrics.anyDamageProbability += chance;
        metrics.incrementalDamage += section.effectiveDamage * chance;
        if (section.executed && section.healthAfter === 0) metrics.additionalKillProbability += chance;
        if (section.healthAfter === 0) metrics.targetDeadAfter += chance;
      }
      return metrics;
    }) ?? [];
  })();
  return { mode: 'shoot', killProbability, expectedDamage, health: [...health.entries()], sections };
}

function normalizeFightResult(result: CalculatorWorkerSuccess): FightDisplay {
  const outcomes = result.distribution!.outcomes as Array<{ value: FightSequenceOutcome; weight: string }>;
  const total = result.distribution!.totalWeight;
  let fighterDeathProbability = 0;
  let retaliatorDeathProbability = 0;
  let fighterAverageHealth = 0;
  let retaliatorAverageHealth = 0;
  const fighterHealth = new Map<number, number>();
  const retaliatorHealth = new Map<number, number>();
  for (const outcome of outcomes) {
    const chance = probability(outcome.weight, total);
    if (outcome.value.fighterHealth === 0) fighterDeathProbability += chance;
    if (outcome.value.retaliatorHealth === 0) retaliatorDeathProbability += chance;
    fighterAverageHealth += outcome.value.fighterHealth * chance;
    retaliatorAverageHealth += outcome.value.retaliatorHealth * chance;
    fighterHealth.set(outcome.value.fighterHealth, (fighterHealth.get(outcome.value.fighterHealth) ?? 0) + chance);
    retaliatorHealth.set(outcome.value.retaliatorHealth, (retaliatorHealth.get(outcome.value.retaliatorHealth) ?? 0) + chance);
  }
  const sections = result.fightSummary?.sections.map((section) => ({
    fighterNormals: expectedNumerator(section.fighterNormals, total),
    fighterCrits: expectedNumerator(section.fighterCrits, total),
    retaliatorNormals: expectedNumerator(section.retaliatorNormals, total),
    retaliatorCrits: expectedNumerator(section.retaliatorCrits, total),
    fighterHealthAfter: expectedNumerator(section.fighterHealthAfter, total),
    retaliatorHealthAfter: expectedNumerator(section.retaliatorHealthAfter, total),
    fighterDeadAfter: expectedNumerator(section.fighterDeadAfter, total),
    retaliatorDeadAfter: expectedNumerator(section.retaliatorDeadAfter, total),
  })) ?? (() => {
    const first = outcomes[0]?.value;
    return first && 'sections' in first ? first.sections.map((_, index) => {
      const metrics = { fighterNormals: 0, fighterCrits: 0, retaliatorNormals: 0, retaliatorCrits: 0, fighterHealthAfter: 0, retaliatorHealthAfter: 0, fighterDeadAfter: 0, retaliatorDeadAfter: 0 };
      for (const outcome of outcomes) {
        const section = outcome.value.sections[index];
        if (!section) continue;
        const chance = probability(outcome.weight, total);
        metrics.fighterNormals += section.fighterPool.normals * chance;
        metrics.fighterCrits += section.fighterPool.crits * chance;
        metrics.retaliatorNormals += section.retaliatorPool.normals * chance;
        metrics.retaliatorCrits += section.retaliatorPool.crits * chance;
        metrics.fighterHealthAfter += section.fighterHealthAfter * chance;
        metrics.retaliatorHealthAfter += section.retaliatorHealthAfter * chance;
        if (section.fighterHealthAfter === 0) metrics.fighterDeadAfter += chance;
        if (section.retaliatorHealthAfter === 0) metrics.retaliatorDeadAfter += chance;
      }
      return metrics;
    }) : [];
  })();
  return { mode: 'fight', fighterDeathProbability, retaliatorDeathProbability, fighterAverageHealth, retaliatorAverageHealth, fighterHealth: [...fighterHealth.entries()], retaliatorHealth: [...retaliatorHealth.entries()], sections };
}

function ShootAttackBreakdown({ section, sourceIndex, weaponName, repeated = false }: { section: ShootDisplay['sections'][number]; sourceIndex: number; weaponName?: string; repeated?: boolean }) {
  const headingId = `calculator-shoot-attack-${sourceIndex + 1}${repeated ? `-use-${section.useNumber ?? 1}` : ""}-heading`;
  const standaloneDamage = formatExpected(section.standaloneExpectedDamage);
  const standaloneKill = formatResultProbability(section.standaloneKillProbability);
  const additionalDamage = formatExpected(section.incrementalDamage);
  const additionalKill = formatResultProbability(section.additionalKillProbability);
  const title = weaponName?.trim() || 'Unnamed weapon';
  const hasDiceAverages = [section.attackerNormals, section.attackerCrits, section.normalSaves, section.criticalSaves].some(value => typeof value === 'number');
  const hasDamageProbabilities = [section.anyDamageProbability, section.criticalThroughSavesProbability].some(value => typeof value === 'number');
  return <article className="calculator-shoot-attack-breakdown calculator-shoot-breakdown" aria-labelledby={headingId}>
    <div className="calculator-shoot-attack-header"><h5 id={headingId}>{sourceIndex + 1}. {title}{repeated ? ` - ${section.useNumber ?? 1}` : ""}</h5></div>
    <div className="calculator-shoot-section-top-tables">
      <table className="calculator-fight-section-table calculator-shoot-section-table" aria-labelledby={headingId}>
        <caption className="visually-hidden">Shoot {sourceIndex + 1}{repeated ? ` use ${section.useNumber ?? 1}` : ''} damage results</caption>
        <thead><tr><th scope="col"><span className="visually-hidden">Metric</span></th><th scope="col">Additional</th><th scope="col">Alone</th></tr></thead>
        <tbody>
          <tr><th scope="row">Avg damage</th><td>+{additionalDamage}</td><td>{standaloneDamage}</td></tr>
          <tr><th scope="row">Chance to kill</th><td>+{additionalKill}</td><td>{standaloneKill}</td></tr>
        </tbody>
      </table>
      {hasDiceAverages && <table className="calculator-fight-section-table calculator-shoot-section-table calculator-section-roll-table" aria-label={`Shoot ${sourceIndex + 1} average dice rolled`}>
        <thead><tr><th scope="col"><span className="visually-hidden">Party</span></th><th scope="col">Avg normals</th><th scope="col">Avg crits</th></tr></thead>
        <tbody>
          <tr><th scope="row">Shooter</th><td>{formatUnavailableExpected(section.attackerNormals)}</td><td>{formatUnavailableExpected(section.attackerCrits)}</td></tr>
          <tr><th scope="row">Target</th><td>{formatUnavailableExpected(section.normalSaves)}</td><td>{formatUnavailableExpected(section.criticalSaves)}</td></tr>
        </tbody>
      </table>}
    </div>
    {hasDamageProbabilities && <table className="calculator-fight-section-table calculator-shoot-section-table calculator-shoot-section-deal-table" aria-labelledby={headingId}>
      <caption className="visually-hidden">Shoot {sourceIndex + 1}{repeated ? ` use ${section.useNumber ?? 1}` : ''} damage dealt results</caption>
      <thead><tr><th scope="col"><span className="visually-hidden">Metric</span></th><th scope="col">Any</th><th scope="col">Crit</th></tr></thead>
      <tbody>
        <tr><th scope="row">Deal 1</th><td>{formatIntegerProbability(section.anyDamageProbability)}</td><td aria-label="Critical damage through saves with survival-first defence">{formatIntegerProbability(section.criticalThroughSavesProbability)}</td></tr>
      </tbody>
    </table>}
  </article>;
}

function FightSectionBreakdown({ section, index, fighterName, retaliatorName, repeated = false }: { section: FightDisplay['sections'][number]; index: number; fighterName?: string; retaliatorName?: string; repeated?: boolean }) {
  const headingId = `calculator-fight-section-${index + 1}${repeated ? `-use-${section.useNumber ?? 1}` : ""}-heading`;
  const fighterTitle = fighterName?.trim() || 'Unnamed fighter';
  const retaliatorTitle = retaliatorName?.trim() || 'Unnamed retaliator';
  const hasDiceAverages = [section.fighterNormals, section.fighterCrits, section.retaliatorNormals, section.retaliatorCrits].some(value => typeof value === 'number');
  return <article className="calculator-shoot-attack-breakdown calculator-fight-breakdown" aria-labelledby={headingId}>
    <div className="calculator-shoot-attack-header"><h5 id={headingId}>{index + 1}. {fighterTitle} vs {retaliatorTitle}{repeated ? ` - ${section.useNumber ?? 1}` : ""}</h5></div>
    <table className="calculator-fight-section-table" aria-labelledby={headingId}>
      <caption className="visually-hidden">Fight {index + 1}{repeated ? ` use ${section.useNumber ?? 1}` : ''} results</caption>
      <thead><tr><th scope="col"><span className="visually-hidden">Metric</span></th><th scope="col">Expected health</th><th scope="col">Death chance</th></tr></thead>
      <tbody>
        <tr><th scope="row">Fighter</th><td>{formatResultHealth(section.fighterHealthAfter)}</td><td>{formatResultProbability(section.fighterDeadAfter)}</td></tr>
        <tr><th scope="row">Retaliator</th><td>{formatResultHealth(section.retaliatorHealthAfter)}</td><td>{formatResultProbability(section.retaliatorDeadAfter)}</td></tr>
      </tbody>
    </table>
    {hasDiceAverages && <table className="calculator-fight-section-table calculator-section-roll-table calculator-fight-section-roll-table" aria-label={`Fight ${index + 1} average dice rolled`}>
      <thead><tr><th scope="col"><span className="visually-hidden">Party</span></th><th scope="col">Avg normals</th><th scope="col">Avg crits</th></tr></thead>
      <tbody>
        <tr><th scope="row">Fighter</th><td>{formatUnavailableExpected(section.fighterNormals)}</td><td>{formatUnavailableExpected(section.fighterCrits)}</td></tr>
        <tr><th scope="row">Retaliator</th><td>{formatUnavailableExpected(section.retaliatorNormals)}</td><td>{formatUnavailableExpected(section.retaliatorCrits)}</td></tr>
      </tbody>
    </table>}
  </article>;
}

function ResultNumber({ value }: { value: string }) {
  const [, prefix = '', integer, fraction = '', unit = ''] = value.match(/^(<)?(-?\d+)(?:\.(\d+))?(%)?$/)!;
  return <strong className="calculator-result-number" aria-hidden="true">
    <span className="calculator-result-number-integer">{prefix}{integer}</span>
    <span className="calculator-result-number-decimal">{fraction ? '.' : ''}</span>
    <span className="calculator-result-number-fraction">{fraction}</span>
    <span className="calculator-result-number-unit">{unit ? <span className="calculator-result-number-unit-text">{unit}</span> : <span className="calculator-result-health-icon" style={{ maskImage: `url("${healthIcon}")`, WebkitMaskImage: `url("${healthIcon}")` }} />}</span>
  </strong>;
}

function ResultBar({ label, value, fillRatio, ariaLabel, ariaValueText, className }: { label: string; value: string; fillRatio: number; ariaLabel: string; ariaValueText: string; className: string }) {
  const width = Math.min(100, Math.max(0, fillRatio * 100));
  return <div className={`calculator-result-bar ${className}`} role="meter" aria-label={ariaLabel} aria-valuemin={0} aria-valuemax={100} aria-valuenow={width} aria-valuetext={ariaValueText}>
    <span className="calculator-result-bar-fill" aria-hidden="true" style={{ width: `${width}%` }} />
    <span className="calculator-result-bar-copy" aria-hidden="true"><span className="calculator-result-bar-label">{label}</span><ResultNumber value={value} /></span>
  </div>;
}

function ResultSectionHeading({ children, details = false, divider = true }: { children: string; details?: boolean; divider?: boolean }) {
  return <div className={`calculator-results-section-heading${details ? ' calculator-results-section-heading--details' : ''}`}>
    <h4>{children}</h4>
    {details && <span className="calculator-results-chevron" aria-hidden="true" />}
    {divider && <span className="calculator-results-heading-divider" aria-hidden="true" />}
  </div>;
}

function healthValues(values: Array<[number, number]>, startingHealth: number): Array<[number, number]> {
  const byHealth = new Map(values);
  return Array.from({ length: startingHealth + 1 }, (_, value) => [value, byHealth.get(value) ?? 0] as [number, number]);
}

function ShootResults({ result, startingHealth, attacks = [] }: { result: CalculatorWorkerSuccess; startingHealth: number; attacks?: Array<{ enabled?: boolean; useCount?: number; attacker: { weaponName: string } }> }) {
  const display = useMemo(() => result.display?.mode === 'shoot' ? result.display : normalizeShootResult(result), [result]);
  const expectedRemainingHealth = display.health.reduce((sum, [health, chance]) => sum + health * chance, 0);
  const visibleSections = display.sections.map((section, index) => { const sourceIndex = section.sourceIndex ?? index; return { section, sourceIndex, attack: attacks[sourceIndex] }; }).filter(({ attack }) => attack?.enabled !== false);
  const killProbability = formatResultProbability(display.killProbability);
  const remainingHealth = formatResultHealth(expectedRemainingHealth);
  return <section className="calculator-results" aria-live="polite">
    <div className="calculator-result-summary calculator-result-summary--shoot">
      <ResultSectionHeading divider={false}>Shoot</ResultSectionHeading>
      <ResultBar className="calculator-kill-probability" label="Kill probability" value={killProbability} fillRatio={display.killProbability} ariaLabel={`Kill probability: ${killProbability}`} ariaValueText={killProbability} />
      <ResultBar className="calculator-expected-remaining-health" label="Expected health" value={remainingHealth} fillRatio={startingHealth > 0 ? expectedRemainingHealth / startingHealth : 0} ariaLabel={`Expected health: ${remainingHealth} of ${startingHealth} Health`} ariaValueText={`${remainingHealth} average remaining health out of ${startingHealth} Health`} />
    </div>
    <details className="calculator-intermediate-results">
      <summary><ResultSectionHeading details>Per attack details</ResultSectionHeading></summary>
      {visibleSections.map(({ section, sourceIndex, attack }) => <ShootAttackBreakdown key={`${sourceIndex}:${section.useNumber ?? 1}`} section={section} sourceIndex={sourceIndex} weaponName={attack?.attacker.weaponName} repeated={(attack?.useCount ?? 1) > 1} />)}
    </details>
    <HealthDistributionChart label="Health Distribution" probabilities={healthValues(display.health, startingHealth)} />
  </section>;
}

function FightResults({ result, fighterHealth, retaliatorHealth, fights = [] }: { result: CalculatorWorkerSuccess; fighterHealth: number; retaliatorHealth: number; fights?: Array<{ useCount?: number; fighter: { weaponName: string }; retaliator: { weaponName: string } }> }) {
  const display = useMemo(() => result.display?.mode === 'fight' ? result.display : normalizeFightResult(result), [result]);
  const fighterDeath = formatResultProbability(display.fighterDeathProbability);
  const retaliatorDeath = formatResultProbability(display.retaliatorDeathProbability);
  const fighterExpectedHealth = formatResultHealth(display.fighterAverageHealth);
  const retaliatorExpectedHealth = formatResultHealth(display.retaliatorAverageHealth);
  return <section className="calculator-results" aria-live="polite">
    <div className="calculator-result-summary calculator-result-summary--fight calculator-fight-result-summary">
      <div className="calculator-fight-result-column">
        <h4>Fighter</h4>
        <ResultBar className="calculator-fight-death" label="Death" value={fighterDeath} fillRatio={display.fighterDeathProbability} ariaLabel={`Fighter death: ${fighterDeath}`} ariaValueText={fighterDeath} />
        <ResultBar className="calculator-fight-expected-health" label="Health" value={fighterExpectedHealth} fillRatio={fighterHealth > 0 ? display.fighterAverageHealth / fighterHealth : 0} ariaLabel={`Fighter expected remaining health: ${fighterExpectedHealth} of ${fighterHealth} Health`} ariaValueText={`${fighterExpectedHealth} average remaining health out of ${fighterHealth} Health`} />
      </div>
      <div className="calculator-fight-result-column">
        <h4>Retaliator</h4>
        <ResultBar className="calculator-fight-death" label="Death" value={retaliatorDeath} fillRatio={display.retaliatorDeathProbability} ariaLabel={`Retaliator death: ${retaliatorDeath}`} ariaValueText={retaliatorDeath} />
        <ResultBar className="calculator-fight-expected-health" label="Health" value={retaliatorExpectedHealth} fillRatio={retaliatorHealth > 0 ? display.retaliatorAverageHealth / retaliatorHealth : 0} ariaLabel={`Retaliator expected remaining health: ${retaliatorExpectedHealth} of ${retaliatorHealth} Health`} ariaValueText={`${retaliatorExpectedHealth} average remaining health out of ${retaliatorHealth} Health`} />
      </div>
    </div>
    <details className="calculator-intermediate-results">
      <summary><ResultSectionHeading details>Per attack details</ResultSectionHeading></summary>
      {display.sections.map((section, index) => { const sourceIndex = section.sourceIndex ?? index; return <FightSectionBreakdown key={`${sourceIndex}:${section.useNumber ?? 1}`} section={section} index={sourceIndex} repeated={(fights[sourceIndex]?.useCount ?? 1) > 1} fighterName={fights[sourceIndex]?.fighter.weaponName} retaliatorName={fights[sourceIndex]?.retaliator.weaponName} />; })}
    </details>
    <div className="calculator-fight-ending-health">
      <ResultSectionHeading>Health Distribution</ResultSectionHeading>
      <div className="calculator-health-columns"><HealthTable label="Fighter" startingHealth={fighterHealth} values={display.fighterHealth} /><HealthTable label="Retaliator" startingHealth={retaliatorHealth} values={display.retaliatorHealth} /></div>
    </div>
  </section>;
}

function HealthTable({ label, startingHealth, values }: { label: string; startingHealth: number; values: Array<[number, number]> }) {
  return <HealthDistributionChart label={label} probabilities={healthValues(values, startingHealth)} hideHeading />;
}

function HealthDistributionChart({ label, probabilities, hideHeading = false }: { label: string; probabilities: Array<[number, number]>; hideHeading?: boolean }) {
  const [highlightedHealth, setHighlightedHealth] = useState<number | null>(null);
  const visibleProbabilities = probabilities.filter(([, chance]) => chance > 0);
  const combinedProbability = highlightedHealth === null ? 0 : visibleProbabilities.reduce((sum, [value, chance]) => value <= highlightedHealth ? sum + chance : sum, 0);
  return <div className="calculator-health-chart">{hideHeading ? <div className="calculator-health-chart-heading calculator-health-chart-heading--compact"><h5>{label}</h5></div> : <div className="calculator-health-chart-heading"><ResultSectionHeading>{label}</ResultSectionHeading></div>}<table className="calculator-distribution-table"><caption className="visually-hidden">{label}: probability of each Health value being the ending Health. Hover or focus a Health value to show the combined probability for that value or lower.</caption><colgroup><col className="calculator-health-value-column" /><col /></colgroup><thead className="calculator-distribution-table-head--hidden"><tr><th scope="col">Health</th><th scope="col">Ending probability</th></tr></thead><tbody>{visibleProbabilities.map(([value, chance]) => { const highlighted = highlightedHealth !== null; const included = highlighted && value <= highlightedHealth; return <tr className={included ? 'calculator-health-row--highlighted' : highlighted ? 'calculator-health-row--dimmed' : undefined} tabIndex={0} key={value} data-tooltip-probability="true" data-tooltip={`<= ${value} health ${formatProbability(visibleProbabilities.filter(([health]) => health <= value).reduce((total, [, probability]) => total + probability, 0))}`} onMouseEnter={() => setHighlightedHealth(value)} onMouseLeave={() => setHighlightedHealth(null)} onFocus={() => setHighlightedHealth(value)} onBlur={() => setHighlightedHealth(null)}><th scope="row">{value}</th><td><div className="calculator-health-probability" aria-label={`${value} Health: ${formatProbability(chance)} ending probability${included ? `; included in combined probability ${formatProbability(combinedProbability)}` : ''}`}><span className="calculator-health-bar" aria-hidden="true"><span className={`calculator-health-bar-fill${included ? ' calculator-health-bar-fill--highlighted' : ''}`} style={{ width: `${Math.min(100, Math.max(0, chance * 100))}%` }} /></span><span>{formatProbability(chance)}</span></div></td></tr>; })}</tbody></table></div>;
}

function isCompletedResult(result: ResultProp): result is CompletedCalculatorResult {
  return 'response' in result;
}

export const CalculatorResults = memo(function CalculatorResults({ result, tab }: { result: ResultProp | null; tab: CalculatorTabView }) {
  useEffect(() => { if (result) performanceMark('calculator-result-render-commit', { mode: isCompletedResult(result) ? result.response.mode : result.mode }); }, [result]);
  if (!result) return <section className="calculator-results calculator-results--empty calculator-results--loading" aria-busy="true"><div className="calculator-result-skeleton" aria-hidden="true"><span /><span /><span /></div></section>;
  const response = isCompletedResult(result) ? result.response : result;
  const resultTab = isCompletedResult(result) ? displayResultTab(result.tab) : tab;
  return response.mode === 'shoot' ? <ShootResults result={response} startingHealth={resultTab.shoot.targetHealth} attacks={resultTab.shoot.attacks} /> : <FightResults result={response} fighterHealth={resultTab.fight.fighterHealth} retaliatorHealth={resultTab.fight.retaliatorHealth} fights={resultTab.fight.fights} />;
}, (previous, next) => previous.result === next.result && (previous.result !== null || previous.tab === next.tab));
