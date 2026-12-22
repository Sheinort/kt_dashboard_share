// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CalculatorDialog, { requestCalculatorDialog } from '../src/app/CalculatorDialog';
import Tooltip from '../src/app/Tooltip';
afterEach(() => {cleanup(); vi.restoreAllMocks(); vi.useRealTimers();});
it('resolves a trimmed name and cancels a confirmation without accepting it', async () => {
  render(<CalculatorDialog />);
  let saved!: Promise<string | null>;
  act(() => {saved = requestCalculatorDialog('Save target as', '');});
  fireEvent.change(screen.getByRole('textbox', {name:'Name'}), {target:{value:'  Target  '}});
  fireEvent.click(screen.getByRole('button',{name:'Save'}));
  expect(await saved).toBe('Target');
  let confirmed!: Promise<string | null>;
  act(() => {confirmed = requestCalculatorDialog('Delete Target?');});
  fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
  expect(await confirmed).toBeNull();
});
it('suppresses pending hover help while a numeric input is focused', () => {
  vi.useFakeTimers();
  render(<><input aria-label="Attack dice" inputMode="numeric" data-tooltip="Attack dice" /><Tooltip /></>);
  const input=screen.getByRole('textbox');
  fireEvent.mouseOver(input);
  act(() => input.focus());
  act(() => vi.advanceTimersByTime(1750));
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});

it('allows help on another object while a numeric field is being edited', () => {
  vi.useFakeTimers();
  render(<><input aria-label="Attack dice" inputMode="numeric" data-tooltip="Attack dice" /><button data-tooltip="Other setting">Help</button><Tooltip /></>);
  act(() => screen.getByRole('textbox').focus());
  fireEvent.mouseOver(screen.getByRole('button',{name:'Help'}));
  act(() => vi.advanceTimersByTime(1749));
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByRole('tooltip')).toHaveTextContent('Other setting');
});
