// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalculatorWorkspace } from '../src/app/CalculatorWorkspace';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const mount = () => { vi.stubGlobal('Worker', undefined); render(<CalculatorWorkspace />); };

describe('wheel state controls', () => {
  it('cycles reduction modes forward and backward with wrapping and preserves numeric values', () => {
    mount();
    const mode = screen.getByRole('button', { name: 'Damage reduction mode' });
    expect(mode).toHaveTextContent('Reduce-Off');
    expect(fireEvent.wheel(mode, { deltaY: -100, cancelable: true })).toBe(false);
    expect(mode).toHaveTextContent('Reduce-All');
    fireEvent.wheel(mode, { deltaY: -100 }); expect(mode).toHaveTextContent('Reduce-Norm');
    fireEvent.wheel(mode, { deltaY: -100 }); expect(mode).toHaveTextContent('Reduce-Off');
    fireEvent.wheel(mode, { deltaY: 100 }); expect(mode).toHaveTextContent('Reduce-Norm');
    fireEvent.wheel(mode, { deltaY: 100 }); expect(mode).toHaveTextContent('Reduce-All');
    const threshold = screen.getByRole('combobox', { name: 'Reduce damage threshold' });
    expect(threshold).toHaveValue('3↑');
    fireEvent.wheel(threshold, { deltaY: -100 });
    expect(threshold).toHaveValue('4↑');
    expect(mode).toHaveTextContent('Reduce-All');
    expect(fireEvent.wheel(mode, { deltaY: -100, ctrlKey: true, cancelable: true })).toBe(true);
    expect(mode).toHaveTextContent('Reduce-All');
  });
  it('cycles Cover, Accurate, and Piercing labels without changing their number fields', () => {
    mount();
    for (const [first, second] of [['Cover', 'Cov-Crit'], ['Accurate', 'Acc-Crit'], ['Piercing', 'Pierce-Crit']]) {
      const button = screen.getByRole('button', { name: first });
      fireEvent.wheel(button, { deltaY: -100 });
      expect(screen.getByRole('button', { name: second })).toBe(button);
      fireEvent.wheel(button, { deltaY: 100 });
      expect(screen.getByRole('button', { name: first })).toBe(button);
    }
    expect(screen.getByRole('combobox', { name: 'Retained saves' })).toHaveValue('0');
  });
  it('toggles supported state buttons and edits inactive reduction without enabling it', () => {
    mount();
    const obscured = screen.getByRole('button', { name: 'Obscured' });
    fireEvent.wheel(obscured, { deltaY: -100 }); expect(obscured).toHaveAttribute('aria-pressed', 'true');
    fireEvent.wheel(obscured, { deltaY: 100 }); expect(obscured).toHaveAttribute('aria-pressed', 'false');
    const inv = screen.getByRole('button', { name: 'Inv' });
    fireEvent.wheel(inv, { deltaY: -100 }); expect(inv).toHaveAttribute('aria-pressed', 'true');
    fireEvent.wheel(inv, { deltaY: 100 }); expect(inv).toHaveAttribute('aria-pressed', 'false');
    const roll = screen.getByRole('combobox', { name: 'Reduce damage roll' });
    expect(roll).toBeEnabled();
    fireEvent.wheel(roll, { deltaY: -100 }); expect(roll).toHaveValue('2+');
    expect(screen.getByRole('button', { name: 'Damage reduction mode' })).toHaveTextContent('Reduce-Off');
    fireEvent.wheel(screen.getByRole('button', { name: 'Shoot' }), { deltaY: -100 });
    expect(screen.getByRole('button', { name: 'Fight' })).toBeInTheDocument();
    const modes = screen.getAllByRole('button', { name: 'Damage reduction mode' });
    fireEvent.wheel(modes[0]!, { deltaY: -100 });
    expect(modes[0]).toHaveTextContent('Reduce-All');
    expect(modes[1]).toHaveTextContent('Reduce-Off');
  });
});
