// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { CalculatorPillToggle } from '../src/app/CalculatorToggleIcon';

const css = readFileSync('src/app/dashboard.css', 'utf8');
const analyticsPanel = readFileSync('src/app/AnalyticsPanel.tsx', 'utf8');
afterEach(cleanup);
function findRule(rules: CSSRuleList, selector: string): CSSStyleRule | undefined {
  for (const entry of Array.from(rules)) {
    if (entry.type === CSSRule.STYLE_RULE && (entry as CSSStyleRule).selectorText === selector) return entry as CSSStyleRule;
    if ('cssRules' in entry) {
      const nested = findRule((entry as CSSGroupingRule).cssRules, selector);
      if (nested) return nested;
    }
  }
  return undefined;
}
function rule(selector: string, mediaQuery?: string): CSSStyleDeclaration {
  const element = document.createElement('style');
  element.textContent = css;
  document.head.append(element);
  try {
    const stylesheetRules = element.sheet?.cssRules;
    const sourceRules = mediaQuery
      ? Array.from(stylesheetRules ?? []).find((entry): entry is CSSMediaRule => entry.type === CSSRule.MEDIA_RULE && (entry as CSSMediaRule).conditionText.includes(mediaQuery))?.cssRules
      : stylesheetRules;
    const match = sourceRules && findRule(sourceRules, selector);
    if (!match) throw new Error(`Missing rule ${selector}${mediaQuery ? ` in ${mediaQuery}` : ''}`);
    return match.style;
  } finally { element.remove(); }
}

it('reserves scrollbar lanes for dashboard analytics and page scrolling', () => {
  expect(rule('.analytics-panel').getPropertyValue('scrollbar-gutter')).toBe('stable');
  expect(rule(':root').getPropertyValue('scrollbar-gutter')).toBe('stable');
});
it('spans Notes across all form columns and gives the form close action a visible border', () => {
  expect(rule('.form-field--wide').getPropertyValue('grid-column')).toBe('1 / -1');
  expect(rule('.form-heading > .icon-button').getPropertyValue('border-color')).toBe('var(--ui-control-border)');
});
it('raises dashboard text roles without shrinking or loosening the dense layout', () => {
  expect(rule('.history-search input').getPropertyValue('font-size')).toBe('12px');
  expect(rule('.history-search input').getPropertyValue('min-height')).toBe('34px');
  expect(rule('.team-filter select').getPropertyValue('font-size')).toBe('12px');
  expect(rule('.match-row').getPropertyValue('font-size')).toBe('13px');
  expect(rule('.match-row').getPropertyValue('min-width')).toBe('950px');
  expect(rule('.match-header').getPropertyValue('font-size')).toBe('11px');
  expect(rule('.result').getPropertyValue('font-size')).toBe('11px');
  expect(rule('.operation-metric-name').getPropertyValue('font-size')).toBe('11px');
  expect(rule('.operation-metric-track strong, .operation-metric-track small').getPropertyValue('font-size')).toBe('11px');
  expect(rule('.activity-months').getPropertyValue('font-size')).toBe('11px');
  expect(rule('.best-result-score small').getPropertyValue('font-size')).toBe('11px');
  expect(rule('.team-table-header').getPropertyValue('font-size')).toBe('11px');
  expect(rule('.matchup-header').getPropertyValue('font-size')).toBe('11px');
  expect(rule('.form-field').getPropertyValue('font-size')).toBe('13px');
  expect(rule('.autocomplete-option').getPropertyValue('font-size')).toBe('13px');
  expect(rule('.section-label', 'max-width: 480px').getPropertyValue('font-size')).toBe('12px');
  expect(rule('.section-label', 'max-width: 480px').getPropertyValue('white-space')).toBe('normal');
  expect(rule('.history-title', 'max-width: 480px').getPropertyValue('flex-wrap')).toBe('wrap');
});
it('keeps history operation scores beside their names while allowing long names to truncate', () => {
  expect(rule('.history-op-cell').getPropertyValue('align-items')).toBe('center');
  expect(rule('.history-op-cell').getPropertyValue('gap')).toBe('6px');
  expect(rule('.history-op-cell > span').getPropertyValue('flex')).toBe('0 1 auto');
  expect(rule('.history-op-cell > span').getPropertyValue('min-width')).toBe('0px');
  expect(rule('.history-op-cell > span').getPropertyValue('text-overflow')).toBe('ellipsis');
  expect(rule('.history-op-cell > b').getPropertyValue('flex')).toBe('0 0 auto');
  expect(rule('.history-op-cell > b').getPropertyValue('text-align')).toBe('center');
  expect(rule('.history-op-cell > b').getPropertyValue('font-variant-numeric')).toBe('tabular-nums');
});
it('uses 11px for the smallest team-performance chart labels and annotations', () => {
  expect(analyticsPanel.match(/tick=\{\{ fill: 'var\(--c11\)', fontSize: 11 \}\}/g)).toHaveLength(2);
  expect(analyticsPanel.match(/<LabelList[^>]*fontSize=\{11\}/g)).toHaveLength(2);
});
it('keeps an informative hover label on the Shoot/Fight mode toggle', () => {
  function Mode() {
    const [value, setValue] = useState<'shoot' | 'fight'>('shoot');
    return <CalculatorPillToggle value={value} options={[{ value: 'shoot', label: 'Shoot', icon: 'shoot' }, { value: 'fight', label: 'Fight', icon: 'fight' }]} onChange={setValue} />;
  }
  render(<Mode />);
  const shoot = screen.getByRole('button', { name: 'Shoot' });
  expect(shoot).toHaveAttribute('data-tooltip', 'Switch to Fight');
  fireEvent.click(shoot);
  expect(screen.getByRole('button', { name: 'Fight' })).toHaveAttribute('data-tooltip', 'Switch to Shoot');
});
