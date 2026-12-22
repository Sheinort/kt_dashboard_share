// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CalculatorValueCombobox } from '../src/app/CalculatorValueCombobox';
afterEach(() => {cleanup();vi.useRealTimers();});
it('does not reapply a pending numeric blur value after a section reset changes the input', () => {
  vi.useFakeTimers();const onChange=vi.fn();
  const field=(value:number)=><CalculatorValueCombobox id="attack" label="A" inputAriaLabel="Attack dice" value={value} min={1} max={6} onChange={onChange} />;
  const view=render(field(5));fireEvent.blur(screen.getByRole('combobox'));
  view.rerender(field(4));act(()=>vi.runAllTimers());
  expect(onChange).not.toHaveBeenCalled();expect(screen.getByRole('combobox')).toHaveValue('4');
});

it('unfocuses the numeric field after clicking a selector option', () => {
  const onChange=vi.fn();render(<CalculatorValueCombobox id="attack" label="A" inputAriaLabel="Attack dice" value={5} min={1} max={6} onChange={onChange} />);
  const input=screen.getByRole('combobox');act(()=>input.focus());
  fireEvent.click(screen.getByRole('option',{name:'3'}));
  expect(onChange).toHaveBeenCalledWith(3);expect(input).not.toHaveFocus();expect(input).toHaveAttribute('aria-expanded','false');
});

