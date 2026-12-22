// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import Tooltip from '../src/app/Tooltip';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { CalculatorWorkerSuccess } from '../src/workers/calculator-contract';
import { CalculatorResults } from '../src/app/CalculatorResults';
import { parseSavedCalculatorResponse, parseCalculatorWorkerResponse } from '../src/workers/calculator-contract';

afterEach(() => cleanup());

const tab = { mode: 'shoot' as const, shoot: { targetHealth: 8 }, fight: { fighterHealth: 8, retaliatorHealth: 8 } };

function shootResult(sections = [{ attackerNormals: 2.67, attackerCrits: 0.67, normalSaves: 0.49, criticalSaves: 0.49, anyDamageProbability: 0.426, criticalThroughSavesProbability: 0.184, incrementalDamage: 6.13, additionalKillProbability: 0.6466, standaloneExpectedDamage: 6.13, standaloneKillProbability: 0.6466, targetDeadAfter: 0.6466 }]): CalculatorWorkerSuccess {
  return {
    ok: true,
    requestId: 'result-test',
    cacheVersion: 'test',
    mode: 'shoot',
    distribution: { totalWeight: '1', outcomes: [] },
    display: {
      mode: 'shoot',
      killProbability: 0.6466,
      expectedDamage: 6.13,
      health: [[0, 0.6466], [1, 0.2158], [2, 0], [4, 0.1016], [7, 0.036]],
      sections,
    },
  };
}

function fightResult(): CalculatorWorkerSuccess {
  return {
    ok: true,
    requestId: 'fight-result-test',
    cacheVersion: 'test',
    mode: 'fight',
    distribution: { totalWeight: '1', outcomes: [] },
    display: {
      mode: 'fight',
      fighterDeathProbability: 0.28,
      retaliatorDeathProbability: 0.64,
      fighterAverageHealth: 4.5,
      retaliatorAverageHealth: 3.2,
      fighterHealth: [[4, 0.5], [5, 0.5]],
      retaliatorHealth: [[3, 1]],
      sections: [{ fighterNormals: 1.25, fighterCrits: 0.5, retaliatorNormals: 0.75, retaliatorCrits: 0.25, fighterHealthAfter: 3.6, retaliatorHealthAfter: 1.2, fighterDeadAfter: 0.28, retaliatorDeadAfter: 0.64 }],
    },
  };
}

function unfoldSections(title: 'Per attack details') {
  const heading = screen.getByRole('heading', { name: title });
  fireEvent.click(heading.closest('summary') as HTMLElement);
}

describe('calculator result presentation', () => {
  it('labels each repeated Shoot use and gives its details a unique heading id', () => {
    const result = shootResult();
    if (result.display?.mode !== 'shoot') throw new Error('Expected shooting fixture.');
    const section = result.display.sections[0]!;
    result.display.sections = [1, 2].map(useNumber => ({ ...section, sourceIndex: 0, useNumber }));
    render(<CalculatorResults result={result} tab={{ ...tab, shoot: { ...tab.shoot, attacks: [{ enabled: true, useCount: 2, attacker: { weaponName: 'Bolt rifle' } }] } }} />);
    unfoldSections('Per attack details');
    const first = screen.getByRole('heading', { name: '1. Bolt rifle - 1' });
    const second = screen.getByRole('heading', { name: '1. Bolt rifle - 2' });
    expect(first.id).not.toBe(second.id);
    expect(document.querySelectorAll(`[id="${first.id}"]`)).toHaveLength(1);
  });
  it('labels each repeated Fight use separately', () => {
    const result = fightResult();
    if (result.display?.mode !== 'fight') throw new Error('Expected fight fixture.');
    const section = result.display.sections[0]!;
    result.display.sections = [1, 2].map(useNumber => ({ ...section, sourceIndex: 0, useNumber }));
    render(<CalculatorResults result={result} tab={{ ...tab, mode: 'fight', fight: { ...tab.fight, fights: [{ useCount: 2, fighter: { weaponName: 'Sword' }, retaliator: { weaponName: 'Claw' } }] } }} />);
    unfoldSections('Per attack details');
    const headings = screen.getAllByRole('heading', { name: /Sword.*Claw - [12]$/ });
    expect(headings).toHaveLength(2);
    expect(new Set(headings.map(h => h.id)).size).toBe(2);
  });
  it('opens a saved C# result without relabeling it as live Rust', () => {
    const old = { ...shootResult(), engine: 'reference-csharp', cacheVersion: 'reference-csharp-v5', referenceResult: { attacks: [], combined: {} } };
    expect(parseSavedCalculatorResponse(old)).toMatchObject({ engine: 'reference-csharp', cacheVersion: 'reference-csharp-v5' });
    expect(() => parseCalculatorWorkerResponse({ ...old, distribution: undefined, shootingSummary: undefined })).toThrow();
    render(<CalculatorResults result={old as CalculatorWorkerSuccess} tab={tab} />);
    expect(screen.getAllByText(/64.66%/).length).toBeGreaterThan(0);
  });
  it('omits unavailable-only reference tables without substituting zero', () => {
    const result = shootResult();
    if (result.display?.mode !== 'shoot') throw new Error('Expected shooting fixture.');
    Object.assign(result.display.sections[0]!, { sourceIndex: 2, attackerNormals: null, attackerCrits: null, normalSaves: null, criticalSaves: null, anyDamageProbability: null, criticalThroughSavesProbability: null });
    const attacks = [{ enabled: false, attacker: { weaponName: 'Disabled one' } }, { enabled: false, attacker: { weaponName: 'Disabled two' } }, { enabled: true, attacker: { weaponName: 'Reference weapon' } }];
    render(<CalculatorResults result={result} tab={{ ...tab, shoot: { ...tab.shoot, attacks } }} />);
    unfoldSections('Per attack details');
    expect(screen.getByRole('heading', { name: '3. Reference weapon' })).toBeInTheDocument();
    expect(screen.queryByText('Unavailable')).not.toBeInTheDocument();
    expect(screen.queryByText('Dice averages and damage-type probabilities unavailable.')).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: /average dice rolled/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: /damage dealt results/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Disabled one/ })).not.toBeInTheDocument();
  });
  it('omits the Fight availability note inside expanded details', () => {
    const result = fightResult();
    if (result.display?.mode !== 'fight') throw new Error('Expected fight fixture.');
    Object.assign(result.display.sections[0]!, { fighterNormals: null, fighterCrits: null, retaliatorNormals: null, retaliatorCrits: null });
    render(<CalculatorResults result={result} tab={{ ...tab, mode: 'fight' }} />);

    expect(document.querySelector('.calculator-intermediate-results')).not.toHaveAttribute('open');
    unfoldSections('Per attack details');
    expect(screen.queryByText('Dice averages unavailable.')).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Fight 1 average dice rolled' })).not.toBeInTheDocument();
  });
  it('filters disabled Shoot attacks after pairing sections to their source inputs', () => {
    const namedTab = {
      ...tab,
      shoot: {
        ...tab.shoot,
        attacks: [
          { enabled: true, attacker: { weaponName: 'First' } },
          { enabled: false, attacker: { weaponName: 'Disabled' } },
          { enabled: true, attacker: { weaponName: 'Third' } },
        ],
      },
    };
    render(<CalculatorResults result={shootResult([
      { attackerNormals: 1, attackerCrits: 0, normalSaves: 0, criticalSaves: 0, anyDamageProbability: 0.1, criticalThroughSavesProbability: 0, incrementalDamage: 1, additionalKillProbability: 0.1, standaloneExpectedDamage: 1, standaloneKillProbability: 0.1, targetDeadAfter: 0.1 },
      { attackerNormals: 2, attackerCrits: 0, normalSaves: 0, criticalSaves: 0, anyDamageProbability: 0.2, criticalThroughSavesProbability: 0, incrementalDamage: 2, additionalKillProbability: 0.2, standaloneExpectedDamage: 2, standaloneKillProbability: 0.2, targetDeadAfter: 0.2 },
      { attackerNormals: 3, attackerCrits: 0, normalSaves: 0, criticalSaves: 0, anyDamageProbability: 0.3, criticalThroughSavesProbability: 0, incrementalDamage: 3, additionalKillProbability: 0.3, standaloneExpectedDamage: 3, standaloneKillProbability: 0.3, targetDeadAfter: 0.3 },
    ])} tab={namedTab} />);

    unfoldSections('Per attack details');
    const articles = screen.getAllByRole('article');
    expect(articles).toHaveLength(2);
    expect(articles.map((article) => article.querySelector('h5')?.textContent)).toEqual(['1. First', '3. Third']);
    expect(screen.queryByText(/Disabled/)).not.toBeInTheDocument();
    expect(within(articles[0]!).getByRole('row', { name: 'Avg damage +1 1' })).toBeInTheDocument();
    expect(within(articles[1]!).getByRole('row', { name: 'Avg damage +3 3' })).toBeInTheDocument();
  });

  it('shows the Shoot table when only one configured attack is enabled', () => {
    const namedTab = {
      ...tab,
      shoot: {
        ...tab.shoot,
        attacks: [{ enabled: false, attacker: { weaponName: 'Disabled' } }, { enabled: true, attacker: { weaponName: 'Only' } }],
      },
    };
    render(<CalculatorResults result={shootResult([
      { attackerNormals: 1, attackerCrits: 0, normalSaves: 0, criticalSaves: 0, anyDamageProbability: 0.1, criticalThroughSavesProbability: 0, incrementalDamage: 1, additionalKillProbability: 0.1, standaloneExpectedDamage: 1, standaloneKillProbability: 0.1, targetDeadAfter: 0.1 },
      { attackerNormals: 2, attackerCrits: 0, normalSaves: 0, criticalSaves: 0, anyDamageProbability: 0.2, criticalThroughSavesProbability: 0, incrementalDamage: 2, additionalKillProbability: 0.2, standaloneExpectedDamage: 2, standaloneKillProbability: 0.2, targetDeadAfter: 0.2 },
    ])} tab={namedTab} />);

    unfoldSections('Per attack details');
    const attack = screen.getByRole('article', { name: '2. Only' });
    expect(within(attack).getAllByRole('table')).toHaveLength(3);
    expect(within(attack).getByRole('table', { name: 'Shoot 2 average dice rolled' })).toBeInTheDocument();
    expect(within(attack).getByRole('columnheader', { name: 'Avg normals' })).toBeInTheDocument();
    expect(within(attack).getByRole('columnheader', { name: 'Avg crits' })).toBeInTheDocument();
    expect(within(attack).getByRole('row', { name: 'Chance to kill +20.00% 20.00%' })).toBeInTheDocument();
  });

  it('presents Fight results as combatant summaries, tables, and grouped health charts', () => {
    const fightTab = {
      mode: 'fight' as const,
      shoot: { targetHealth: 8 },
      fight: { fighterHealth: 8, retaliatorHealth: 10, fights: [{ fighter: { weaponName: 'Fighter blade' }, retaliator: { weaponName: 'Retaliator claw' } }] },
    };
    render(<CalculatorResults result={fightResult()} tab={fightTab} />);
    unfoldSections('Per attack details');

    const summary = document.querySelector('.calculator-fight-result-summary') as HTMLElement;
    expect(summary).toBeInTheDocument();
    expect(summary).toHaveClass('calculator-result-summary', 'calculator-result-summary--fight');
    expect(Array.from(summary.querySelectorAll('h4')).map((heading) => heading.textContent)).toEqual(['Fighter', 'Retaliator']);
    expect(summary.querySelectorAll('.calculator-result-bar')).toHaveLength(4);
    expect(within(summary).getAllByText('Death', { selector: '.calculator-result-bar-label' })).toHaveLength(2);
    expect(within(summary).getAllByText('Health', { selector: '.calculator-result-bar-label' })).toHaveLength(2);
    expect(within(summary).queryByText('Expected health')).not.toBeInTheDocument();
    expect(Array.from(summary.querySelectorAll('.calculator-result-number')).map((value) => value.textContent)).toEqual(['28.00%', '4.50', '64.00%', '3.20']);
    expect(Array.from(summary.querySelectorAll('.calculator-result-number')).every((value) => value.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(Array.from(summary.querySelectorAll('.calculator-result-number-decimal')).map((value) => value.textContent)).toEqual(['.', '.', '.', '.']);
    expect(summary.querySelector('.calculator-fight-result-value')).not.toBeInTheDocument();
    expect(summary.querySelector('.calculator-fight-result-bar-track')).not.toBeInTheDocument();
    expect(Number(screen.getByRole('meter', { name: 'Fighter death: 28.00%' }).getAttribute('aria-valuenow'))).toBeCloseTo(28);
    expect(Number(screen.getByRole('meter', { name: 'Retaliator death: 64.00%' }).getAttribute('aria-valuenow'))).toBeCloseTo(64);
    expect(Number(screen.getByRole('meter', { name: 'Fighter expected remaining health: 4.50 of 8 Health' }).getAttribute('aria-valuenow'))).toBeCloseTo(56.25);
    expect(Number(screen.getByRole('meter', { name: 'Retaliator expected remaining health: 3.20 of 10 Health' }).getAttribute('aria-valuenow'))).toBeCloseTo(32);
    expect(screen.queryByText('Fighter average Health')).not.toBeInTheDocument();
    expect(screen.queryByText('Retaliator average Health')).not.toBeInTheDocument();

    const table = screen.getByRole('table', { name: '1. Fighter blade vs Retaliator claw' });
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Metric', 'Expected health', 'Death chance']);
    expect(within(table).getAllByRole('rowheader').map((header) => header.textContent)).toEqual(['Fighter', 'Retaliator']);
    expect(within(table).getByRole('cell', { name: '1.20' })).toBeInTheDocument();
    expect(within(table).getByRole('cell', { name: '64.00%' })).toBeInTheDocument();
    const rolls = screen.getByRole('table', { name: 'Fight 1 average dice rolled' });
    expect(within(rolls).getByRole('row', { name: 'Fighter 1.25 0.5' })).toBeInTheDocument();
    expect(within(rolls).getByRole('row', { name: 'Retaliator 0.75 0.25' })).toBeInTheDocument();

    expect(screen.getAllByText('Health Distribution')).toHaveLength(1);
    const endingHealth = document.querySelector('.calculator-fight-ending-health') as HTMLElement;
    expect(Array.from(endingHealth.querySelectorAll('.calculator-health-chart h5')).map((heading) => heading.textContent)).toEqual(['Fighter', 'Retaliator']);
    expect(screen.getByRole('table', { name: /Fighter: probability of each Health value/ })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: /Retaliator: probability of each Health value/ })).toBeInTheDocument();
  });

  it('uses expected remaining Health for the bar and removes zero rows', () => {
    render(<CalculatorResults result={shootResult()} tab={tab} />);

    const killMeter = screen.getByRole('meter', { name: /Kill probability: 64\.66%/ });
    expect(killMeter).toHaveAttribute('aria-valuenow', '64.66');
    expect(killMeter.querySelector('.calculator-result-bar-fill')).toHaveStyle({ width: '64.66%' });
    expect(killMeter.querySelector('.calculator-result-bar-label')).toHaveTextContent('Kill probability');
    expect(killMeter.querySelector('.calculator-result-number')).toHaveTextContent('64.66%');
    const healthMeter = screen.getByRole('meter', { name: /Expected health: 0\.87 of 8 Health/ });
    expect(healthMeter).toHaveAttribute('aria-valuenow', '10.9275');
    expect(healthMeter.querySelector('.calculator-result-bar-fill')).toHaveStyle({ width: '10.9275%' });
    expect(healthMeter.querySelector('.calculator-result-bar-label')).toHaveTextContent('Expected health');
    expect(healthMeter.querySelector('.calculator-result-number')).toHaveTextContent('0.87');
    const shootSummary = document.querySelector('.calculator-result-summary--shoot') as HTMLElement;
    expect(within(shootSummary).getByRole('heading', { name: 'Shoot' })).toBeInTheDocument();
    expect(within(shootSummary).getByRole('meter', { name: /Kill probability:/ })).toHaveAttribute('aria-valuetext', '64.66%');
    const sectionsHeading = screen.getByRole('heading', { name: 'Per attack details' });
    expect(sectionsHeading.closest('details')).not.toHaveAttribute('open');
    fireEvent.click(sectionsHeading.closest('summary') as HTMLElement);
    expect(sectionsHeading.closest('details')).toHaveAttribute('open');
    const attack = screen.getByRole('article', { name: '1. Unnamed weapon' });
    const shootTables = within(attack).getAllByRole('table');
    expect(shootTables).toHaveLength(3);
    expect(within(shootTables[0]!).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Metric', 'Additional', 'Alone']);
    expect(within(shootTables[1]!).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Party', 'Avg normals', 'Avg crits']);
    expect(within(shootTables[2]!).getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Metric', 'Any', 'Crit']);
    expect(within(shootTables[0]!).getByRole('row', { name: 'Avg damage +6.13 6.13' })).toBeInTheDocument();
    expect(within(shootTables[0]!).getByRole('row', { name: 'Chance to kill +64.66% 64.66%' })).toBeInTheDocument();
    expect(within(shootTables[1]!).getByRole('row', { name: 'Shooter 2.67 0.67' })).toBeInTheDocument();
    expect(within(shootTables[1]!).getByRole('row', { name: 'Target 0.49 0.49' })).toBeInTheDocument();
    expect(within(shootTables[2]!).getByRole('row', { name: /Deal 1 43%/ })).toBeInTheDocument();
    expect(document.querySelector('.calculator-results .calculator-result-metric-table')).not.toBeInTheDocument();
    expect(document.querySelector('.calculator-shoot-attack-matrix')).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Target dead after' })).not.toBeInTheDocument();

    const healthTable = screen.getByRole('table', { name: /Health Distribution/ });
    expect(within(healthTable).queryByText('2')).not.toBeInTheDocument();
    expect(within(healthTable).getByLabelText('0 Health: 64.66% ending probability').querySelector('.calculator-health-bar-fill')).toHaveStyle({ width: '64.66%' });
  });

  it('keeps number segments and accessible values consistent across Shoot summaries', () => {
    const result = shootResult();
    if (result.display?.mode !== 'shoot') throw new Error('Expected shooting fixture.');
    result.display.killProbability = 0.3305;
    result.display.health = [[0, 0.3305], [1, 0.1122], [2, 0.1009], [4, 0.1078], [5, 0.1675], [8, 0.1811]];
    render(<CalculatorResults result={result} tab={tab} />);

    const summary = document.querySelector('.calculator-result-summary--shoot') as HTMLElement;
    const killMeter = within(summary).getByRole('meter', { name: 'Kill probability: 33.05%' });
    const healthMeter = within(summary).getByRole('meter', { name: 'Expected health: 3.03 of 8 Health' });
    const numbers = [killMeter.querySelector('.calculator-result-number')!, healthMeter.querySelector('.calculator-result-number')!];
    expect(numbers.map((number) => number.textContent)).toEqual(['33.05%', '3.03']);
    expect(numbers.map((number) => number.querySelector('.calculator-result-number-integer')?.textContent)).toEqual(['33', '3']);
    expect(numbers.map((number) => number.querySelector('.calculator-result-number-decimal')?.textContent)).toEqual(['.', '.']);
    expect(numbers.map((number) => number.querySelector('.calculator-result-number-fraction')?.textContent)).toEqual(['05', '03']);
    expect(numbers.map((number) => number.querySelector('.calculator-result-number-unit')?.textContent)).toEqual(['%', '']);
    expect(healthMeter.querySelector('.calculator-result-health-icon')).toBeInTheDocument();
    expect(numbers.every((number) => number.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(killMeter).toHaveAttribute('aria-valuetext', '33.05%');
    expect(healthMeter).toHaveAttribute('aria-valuetext', '3.03 average remaining health out of 8 Health');
  });

  it('formats zero and 100 percent with the same two-decimal precision', () => {
    const result = shootResult();
    if (result.display?.mode !== 'shoot') throw new Error('Expected shooting fixture.');
    result.display.killProbability = 1;
    result.display.health = [[0, 1]];
    render(<CalculatorResults result={result} tab={tab} />);

    const meters = screen.getAllByRole('meter');
    const values = meters.map((meter) => meter.querySelector('.calculator-result-number'));
    expect(values.map((value) => value?.textContent)).toEqual(['100.00%', '0.00']);
    expect(values.map((value) => value?.children.length)).toEqual([4, 4]);
    expect(values.map((value) => value?.querySelector('.calculator-result-number-decimal')?.textContent)).toEqual(['.', '.']);
    expect(values.map((value) => value?.querySelector('.calculator-result-number-unit')?.textContent)).toEqual(['%', '']);
  });

  it('preserves sub-hundredth probabilities in the split number renderer', () => {
    const result = shootResult();
    if (result.display?.mode !== 'shoot') throw new Error('Expected shooting fixture.');
    result.display.killProbability = 0.00005;
    render(<CalculatorResults result={result} tab={tab} />);

    const meter = screen.getByRole('meter', { name: 'Kill probability: <0.01%' });
    expect(meter).toHaveAttribute('aria-valuetext', '<0.01%');
    expect(meter.querySelector('.calculator-result-number')).toHaveTextContent('<0.01%');
    expect(meter.querySelector('.calculator-result-number-integer')).toHaveTextContent('<0');
    expect(meter.querySelector('.calculator-result-number-decimal')).toHaveTextContent('.');
  });

  it('renders multiple attack breakdowns in order with independent incremental damage', () => {
    const namedTab = { ...tab, shoot: { ...tab.shoot, attacks: [{ attacker: { weaponName: 'Bolter' } }, { attacker: { weaponName: 'Bolter' } }] } };
    render(<CalculatorResults result={shootResult([
      { attackerNormals: 2, attackerCrits: 0.5, normalSaves: 1.5, criticalSaves: 0.5, anyDamageProbability: 0.55, criticalThroughSavesProbability: 0.2, incrementalDamage: 2.29, additionalKillProbability: 0.2, standaloneExpectedDamage: 2.29, standaloneKillProbability: 0.2, targetDeadAfter: 0.2 },
      { attackerNormals: 1, attackerCrits: 0.25, normalSaves: 0.75, criticalSaves: 0.25, anyDamageProbability: 0.3, criticalThroughSavesProbability: 0.1, incrementalDamage: 0, additionalKillProbability: 0, standaloneExpectedDamage: 2.29, standaloneKillProbability: 0.2, targetDeadAfter: 0.6 },
    ])} tab={namedTab} />);

    unfoldSections('Per attack details');
    const attacks = Array.from(document.querySelectorAll('.calculator-shoot-attack-breakdown'));
    expect(attacks).toHaveLength(2);
    expect(attacks.map((attack) => attack.querySelector('h5')?.textContent)).toEqual(['1. Bolter', '2. Bolter']);
    expect(within(attacks[0] as HTMLElement).getByRole('row', { name: 'Avg damage +2.29 2.29' })).toBeInTheDocument();
    expect(within(attacks[1] as HTMLElement).getByRole('row', { name: 'Avg damage +0 2.29' })).toBeInTheDocument();
    expect(within(attacks[0] as HTMLElement).getByRole('row', { name: 'Chance to kill +20.00% 20.00%' })).toBeInTheDocument();
    expect(within(attacks[1] as HTMLElement).getByRole('row', { name: 'Chance to kill +0.00% 20.00%' })).toBeInTheDocument();
    expect(within(attacks[0] as HTMLElement).getByRole('row', { name: 'Shooter 2 0.5' })).toBeInTheDocument();
    expect(within(attacks[0] as HTMLElement).getByRole('row', { name: 'Target 1.5 0.5' })).toBeInTheDocument();
    expect(within(attacks[1] as HTMLElement).getByRole('row', { name: 'Shooter 1 0.25' })).toBeInTheDocument();
    expect(within(attacks[1] as HTMLElement).getByRole('row', { name: 'Target 0.75 0.25' })).toBeInTheDocument();
    expect(document.querySelectorAll('.calculator-shoot-attack-matrix')).toHaveLength(0);
    expect(screen.getByRole('table', { name: /Health Distribution/ })).toBeInTheDocument();
  });

  it('shows the cumulative probability for the hovered Health value and lower', async () => {
    render(<><CalculatorResults result={shootResult()} tab={tab} /><Tooltip /></>);
    const healthTable = screen.getByRole('table', { name: /Health Distribution/ });
    const row = within(healthTable).getByRole('row', { name: /^1 1 Health: 21\.58% ending probability$/ });

    fireEvent.mouseEnter(row);

    expect(await screen.findByRole('tooltip')).toHaveTextContent('<= 1 health 86.24%');
    expect(row).toHaveClass('calculator-health-row--highlighted');
  });
});
