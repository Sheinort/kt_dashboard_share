import { describe, expect, it } from 'vitest';
import { helpTours } from '../src/app/help-tour-content';

describe('guided help content', () => {
  it('covers the agreed dashboard and calculator areas in order', () => {
    expect(helpTours.dashboard.map(step => step.title)).toEqual([
      'Match history', 'Add match and search', 'Scoring data', 'Calculator and team filter',
      'Game activity', 'Top charts of analytics', 'Team performance', 'Team-specific analytics',
    ]);
    expect(helpTours.calculator.map(step => step.title)).toEqual([
      'Tabs', 'Main calculator', 'Dice probabilities', 'Analytics',
    ]);
  });

  it('does not add Settings or floating Help controls as tour areas or details', () => {
    for (const steps of Object.values(helpTours)) {
      expect(steps.at(-1)?.title).not.toMatch(/help and settings/i);
      for (const step of steps) {
        expect(step.target).not.toMatch(/app-settings-button|guided-help-toggle/);
        for (const detail of step.details) {
          expect(detail.target ?? '').not.toMatch(/app-settings-button|guided-help-toggle/);
        }
      }
    }
  });

  it('covers the live central calculator inputs and explains both modes, profiles and section controls', () => {
    const main = helpTours.calculator.find(step => step.title === 'Main calculator');
    expect(main).toMatchObject({ target: '.calculator-attacks-zone' });
    expect(main?.details.map(detail => detail.title)).toEqual([
      'Shoot and Fight', 'Profiles and rules', 'Manage attacks',
    ]);
    expect(main?.details.map(detail => detail.text).join(' ')).toMatch(/Shoot.*Fight/s);
    expect(main?.details.map(detail => detail.text).join(' ')).toMatch(/Shooter and Target.*Fighter and Retaliator/s);
    expect(main?.details.map(detail => detail.text).join(' ')).toMatch(/Add attack.*Add fight.*reset.*duplicated.*Delete/s);
  });

  it('frames dice content separately from the host used to reveal its compact pane', () => {
    expect(helpTours.calculator.find(step => step.title === 'Dice probabilities')).toMatchObject({
      target: '.calculator-dice-host', contentTarget: '.calculator-dice-probability-toy',
    });
  });

  it('keeps the new dashboard controls and activity as independent areas without repeating them in analytics', () => {
    const controls = helpTours.dashboard.find(step => step.title === 'Add match and search');
    expect(controls).toMatchObject({ target: '.history-search, .add-match-button', targetBounds: 'border-box' });
    expect(controls?.details.map(detail => detail.target)).toEqual(['.add-match-button', '.history-search']);
    expect(controls?.target).not.toContain('.history-title');

    const analyticsControls = helpTours.dashboard.find(step => step.title === 'Calculator and team filter');
    expect(analyticsControls).toMatchObject({ target: '.team-filter, .calculator-button', targetBounds: 'border-box' });
    expect(analyticsControls?.target).not.toMatch(/\.panel-heading|\.analytics-summary/);
    expect(analyticsControls?.details.map(detail => detail.target)).toEqual(['.team-filter', '.calculator-button']);

    const activity = helpTours.dashboard.find(step => step.title === 'Game activity');
    expect(activity).toMatchObject({ target: '.activity-graph' });
    expect(activity?.details.map(detail => detail.target)).toEqual(['.activity-graph']);

    const teamPerformance = helpTours.dashboard.find(step => step.title === 'Team performance');
    expect(teamPerformance).toMatchObject({ target: '.analytics-section--team-performance' });
    expect(teamPerformance?.details[0]?.target).toBe('.analytics-section--team-performance');

    const scoring = helpTours.dashboard.find(step => step.title === 'Scoring data');
    expect(scoring).toMatchObject({
      target: '.scoring-data-section, .scoring-data-section > h2',
      targetBounds: 'border-box',
      outlinePadding: { horizontal: 18, vertical: 18 },
      outlineRightBoundary: '.history-panel',
    });

    const topCharts = helpTours.dashboard.find(step => step.title === 'Top charts of analytics');
    expect(topCharts?.details.map(detail => detail.target)).toEqual([
      '.analytics-section--match-results', '.analytics-section--category-leaders',
    ]);
    const oldDetailTargets = helpTours.dashboard.flatMap(step => step.details.map(detail => detail.target));
    expect(oldDetailTargets.filter(target => target === '.activity-graph')).toHaveLength(1);
    expect(oldDetailTargets.filter(target => target === '.team-filter')).toHaveLength(1);
    expect(oldDetailTargets.filter(target => target === '.calculator-button')).toHaveLength(1);
  });

  it('provides function explanations and target selectors for every area', () => {
    for (const steps of Object.values(helpTours)) {
      for (const step of steps) {
        expect(step.summary.trim().length).toBeGreaterThan(20);
        expect(step.target).toBeTruthy();
        expect(step.details.length).toBeGreaterThan(0);
        for (const detail of step.details) {
          expect(detail.title).toBeTruthy();
          expect(detail.text.trim().length).toBeGreaterThan(20);
          expect(detail.target).toBeTruthy();
        }
      }
    }
  });
});
