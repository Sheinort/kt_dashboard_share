// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalculatorValueCombobox } from '../src/app/CalculatorValueCombobox';

afterEach(() => cleanup());

function Stat({ disabled = false, onChange }: { disabled?: boolean; onChange: (value: number) => void }) {
  const [value, setValue] = useState(3);
  return <CalculatorValueCombobox id="skill" label="WS" inputAriaLabel="Weapon skill" value={value} min={2} max={4} formatValue={number => `${number}+`} disabled={disabled} compactStepper onChange={next => { setValue(next); onChange(next); }} />;
}

describe('compact stat stepper', () => {
  it('steps the actual combobox value, preserves formatting and keeps endpoint buttons available for modifier overrides', () => {
    const onChange = vi.fn();
    const bubbledClick = vi.fn();
    render(<div onClick={bubbledClick}><Stat onChange={onChange} /></div>);
    const input = screen.getByRole('combobox', { name: 'Weapon skill' });
    const minus = screen.getByRole('button', { name: 'Decrease Weapon skill' });
    const plus = screen.getByRole('button', { name: 'Increase Weapon skill' });
    expect(minus.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(input.compareDocumentPosition(plus) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    fireEvent.click(plus);
    expect(input).toHaveValue('4+');
    expect(plus).toBeEnabled();
    fireEvent.click(plus);
    expect(input).toHaveValue('4+');
    expect(onChange).toHaveBeenCalledTimes(1);
    fireEvent.click(minus);
    fireEvent.click(minus);
    expect(input).toHaveValue('2+');
    expect(minus).toBeEnabled();
    expect(onChange.mock.calls.map(([value]) => value)).toEqual([4, 3, 2]);

    // Ctrl/Alt retain the field's configured up/down behavior even when the
    // physical stepper points the other way or is at its normal limit.
    bubbledClick.mockClear();
    fireEvent.click(minus, { ctrlKey: true });
    expect(input).toHaveValue('3+');
    fireEvent.click(plus, { ctrlKey: true });
    expect(input).toHaveValue('4+');
    fireEvent.click(plus, { altKey: true });
    expect(input).toHaveValue('3+');
    expect(bubbledClick).not.toHaveBeenCalled();
  });

  it('uses option-order modifier stepping on compact controls with special values', () => {
    function Roll() {
      const [value, setValue] = useState(0);
      return <CalculatorValueCombobox id="roll" label="Reduction roll" inputAriaLabel="Reduction roll" value={value} min={2} max={6} specialOptions={[{ value: 0, label: 'Automatic' }]} modifierStep="options" compactStepper onChange={setValue} />;
    }
    render(<Roll />);
    const input = screen.getByRole('combobox', { name: 'Reduction roll' });
    fireEvent.click(screen.getByRole('button', { name: 'Decrease Reduction roll' }), { ctrlKey: true });
    expect(input).toHaveValue('2');
    fireEvent.click(screen.getByRole('button', { name: 'Increase Reduction roll' }), { altKey: true });
    expect(input).toHaveValue('Automatic');
  });

  it('commits a later typed value on blur after using a step button', async () => {
    const onChange = vi.fn();
    render(<Stat onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Increase Weapon skill' }));
    const input = screen.getByRole('combobox', { name: 'Weapon skill' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '2+' } });
    fireEvent.blur(input);
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(2));
    expect(input).toHaveValue('2+');
  });

  it('does not edit disabled shared values', () => {
    const onChange = vi.fn();
    render(<Stat disabled onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Decrease Weapon skill' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Increase Weapon skill' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Increase Weapon skill' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
