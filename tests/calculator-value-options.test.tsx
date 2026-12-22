// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalculatorValueCombobox } from '../src/app/CalculatorValueCombobox';
afterEach(cleanup);

describe('mouse wheel number stepping', () => {
  it('steps repeatedly within limits without opening the value menu', () => {
    function Field() {
      const [value, setValue] = useState(1);
      return <CalculatorValueCombobox id="step" label="Uses" inputAriaLabel="Attack use count" value={value} min={1} max={3} formatValue={value => `×${value}`} onChange={setValue} />;
    }
    render(<Field />);
    const input = screen.getByRole('combobox');
    expect(document.querySelector('.calculator-mobile-stepper')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    fireEvent.wheel(input, { deltaY: 100 });
    expect(input).toHaveValue('×1');
    fireEvent.wheel(input, { deltaY: -100 }); fireEvent.wheel(input, { deltaY: -100 });
    expect(input).toHaveValue('×3');
    fireEvent.wheel(input, { deltaY: -100 });
    expect(input).toHaveValue('×3');
    fireEvent.wheel(input, { deltaY: 100 });
    expect(input).toHaveValue('×2');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    fireEvent.focus(input);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.wheel(input, { deltaY: -100 });
    expect(input).toHaveValue('×3');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('steps special values in option order and excludes disabled fields', () => {
    function Field() {
      const [value, setValue] = useState(0);
      return <CalculatorValueCombobox id="special" label="Roll" inputAriaLabel="Reduction roll" value={value} min={2} max={6} specialOptions={[{ value: 0, label: 'Automatic' }]} modifierStep="options" onChange={setValue} />;
    }
    const view = render(<Field />);
    fireEvent.wheel(screen.getByRole('combobox'), { deltaY: -100 });
    expect(screen.getByRole('combobox')).toHaveValue('2');
    fireEvent.wheel(screen.getByRole('combobox'), { deltaY: 100 });
    expect(screen.getByRole('combobox')).toHaveValue('Automatic');
    const onChange = vi.fn();
    view.rerender(<CalculatorValueCombobox id="disabled" label="Health" inputAriaLabel="Health" value={8} min={1} max={20} disabled onChange={onChange} />);
    fireEvent.wheel(screen.getByRole('combobox'), { deltaY: -100 });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('consumes vertical scrolling at the limits but preserves horizontal scrolling and browser zoom', () => {
    const onChange = vi.fn();
    render(<CalculatorValueCombobox id="wheel" label="Number" inputAriaLabel="Number" value={3} min={1} max={3} onChange={onChange} />);
    const input = screen.getByRole('combobox');
    expect(fireEvent.wheel(input, { deltaY: -100, cancelable: true })).toBe(false);
    expect(fireEvent.wheel(input, { deltaX: 100, deltaY: 0, cancelable: true })).toBe(true);
    expect(fireEvent.wheel(input, { deltaY: -100, ctrlKey: true, cancelable: true })).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('large calculator value menus', () => {
  it('does not build a large option array while closed and keeps arbitrary direct selection', () => {
    const formatValue = vi.fn((value: number) => String(value));
    const onChange = vi.fn();
    render(<CalculatorValueCombobox id="large-range" label="Large range" inputAriaLabel="Large range" value={500} min={1} max={9999} formatValue={formatValue} maxMenuOptions={100} onChange={onChange} />);
    const input = screen.getByRole('combobox', { name: 'Large range' });

    expect(formatValue.mock.calls.length).toBeLessThan(5);
    fireEvent.focus(input);
    expect(screen.getAllByRole('option')).toHaveLength(100);
    fireEvent.change(input, { target: { value: '9999' } });
    expect(screen.getByRole('option', { name: '9999' })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith(9999);
    expect(input).toHaveValue('9999');
  });
});
