// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CalculatorWorkspace } from '../src/app/CalculatorWorkspace';
import { FightCalculatorForm, ShootCalculatorForm } from '../src/app/CalculatorForms';
import { createDefaultCalculatorTab, createDefaultFightSection, createDefaultShootAttack } from '../src/domain/calculator/defaults';
import type { CalculatorTab } from '../src/domain/calculator/types';

const structureCss = readFileSync('src/app/calculator-structure.css', 'utf8');
const verticalPositionCss = structureCss.slice(
  structureCss.indexOf('/* Wide-only vertical distribution.'),
  structureCss.indexOf('@media (max-width: 1242px)'),
);
afterEach(cleanup);

function StatefulForm({ initial }: { initial: CalculatorTab }) {
  const [tab, setTab] = useState(initial);
  return tab.mode === 'shoot'
    ? <ShootCalculatorForm tab={tab} onChange={setTab} />
    : <FightCalculatorForm tab={tab} onChange={setTab} />;
}

describe('dynamic wide calculator vertical positioning', () => {
  it.each(['shoot', 'fight'] as const)('counts every displayed %s card, not enabled rows or repeated uses', (mode) => {
    const tab = createDefaultCalculatorTab(`count-${mode}`);
    tab.mode = mode;
    if (mode === 'shoot') {
      tab.shoot.attacks[0]!.enabled = false;
      tab.shoot.attacks[0]!.useCount = 5;
      const second = createDefaultShootAttack('second');
      second.enabled = false;
      second.useCount = 4;
      tab.shoot.attacks.push(second);
    } else {
      tab.fight.fights[0]!.enabled = false;
      tab.fight.fights[0]!.useCount = 9;
      const second = createDefaultFightSection('second');
      second.enabled = false;
      second.useCount = 3;
      tab.fight.fights.push(second);
    }

    render(<StatefulForm initial={tab} />);

    const stack = document.querySelector('.calculator-form-stack');
    expect(stack).toHaveAttribute('data-section-count', '2');
    expect(stack?.querySelectorAll('.calculator-sequence-section')).toHaveLength(2);
    expect(stack?.querySelectorAll('.calculator-card--disabled')).toHaveLength(2);
    expect(screen.getAllByRole('combobox', { name: 'Attack use count' }).map(input => (input as HTMLInputElement).value))
      .toEqual(mode === 'shoot' ? ['×5', '×4'] : ['×9', '×3']);
  });

  it.each(['shoot', 'fight'] as const)('updates the %s display count as cards are duplicated, added and deleted', (mode) => {
    const tab = createDefaultCalculatorTab(`mutate-${mode}`);
    tab.mode = mode;
    render(<StatefulForm initial={tab} />);

    const stack = () => document.querySelector('.calculator-form-stack');
    const label = mode === 'shoot' ? 'attack' : 'fight';
    const limit = mode === 'shoot' ? 5 : 3;
    expect(stack()).toHaveAttribute('data-section-count', '1');

    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(stack()).toHaveAttribute('data-section-count', '2');
    fireEvent.click(screen.getByRole('button', { name: `Add ${label} (2/${limit})` }));
    expect(stack()).toHaveAttribute('data-section-count', '3');
    fireEvent.click(screen.getAllByRole('button', { name: /^Delete$/ })[1]!);
    expect(stack()).toHaveAttribute('data-section-count', '2');
  });

  it('uses the active tab and mode arrays when presenting the current card count', async () => {
    render(<CalculatorWorkspace />);
    const stack = () => document.querySelector('.calculator-form-stack');
    await waitFor(() => expect(stack()).toHaveAttribute('data-section-count', '1'));

    fireEvent.click(screen.getByRole('button', { name: 'Add attack (1/5)' }));
    expect(stack()).toHaveAttribute('data-section-count', '2');
    fireEvent.click(screen.getByRole('button', { name: 'Shoot' }));
    expect(stack()).toHaveAttribute('data-section-count', '1');
    fireEvent.click(screen.getByRole('button', { name: 'Add fight (1/3)' }));
    expect(stack()).toHaveAttribute('data-section-count', '2');
    fireEvent.click(screen.getByRole('button', { name: 'Fight' }));
    expect(stack()).toHaveAttribute('data-section-count', '2');

    fireEvent.click(screen.getByRole('button', { name: 'Add calculator tab' }));
    expect(stack()).toHaveAttribute('data-section-count', '1');
    fireEvent.click(screen.getAllByRole('tab')[0]!);
    expect(stack()).toHaveAttribute('data-section-count', '2');
  });

  it('keeps vertical distribution confined to the shared wide-row activation and preserves scroll ownership', () => {
    expect(verticalPositionCss).toContain('@media (width > 1420px)');
    expect(verticalPositionCss).toContain('@container calculator-attack-inputs (min-width: 1140px)');
    expect(verticalPositionCss).toContain('flex: 1 0 auto;\n    flex-direction: column;');
    expect(verticalPositionCss).toContain('flex: 0 0 auto;');
    expect(verticalPositionCss).toContain('[data-section-count="1"])::before { flex: 1 0 0; }');
    expect(verticalPositionCss).toContain('[data-section-count="1"])::after { flex: 9 0 0; }');
    expect(verticalPositionCss).toContain('[data-section-count="2"])::before,');
    expect(verticalPositionCss).toContain('[data-section-count="2"])::after,');
    expect(verticalPositionCss).toContain('::before {\n      content: "";\n      flex: 0 0 0;');
    expect(verticalPositionCss).toContain('::after {\n      content: "";\n      flex: 1 0 0;');
    expect(structureCss).toContain('overflow: hidden auto;');
    expect(structureCss).toContain('scrollbar-gutter: stable;');
    expect(verticalPositionCss).not.toContain('overflow: clip;');
    expect(verticalPositionCss).not.toContain('transform:');
    expect(verticalPositionCss).not.toContain('container:');
    expect(verticalPositionCss).not.toMatch(/\b\d+(?:\.\d+)?(?:dvh|vh)\b/);
  });
});
