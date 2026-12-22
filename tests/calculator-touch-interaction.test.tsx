// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalculatorValueCombobox } from '../src/app/CalculatorValueCombobox';
import Tooltip from '../src/app/Tooltip';
import { MOBILE_KEYBOARD_DISMISSED, useMobileKeyboardDismiss } from '../src/app/useMobileKeyboardDismiss';

const touch = vi.hoisted(() => ({ mobile: false }));
vi.mock('../src/app/useTouchCalculator', () => ({ useTouchCalculator: () => touch.mobile }));

afterEach(() => { cleanup(); vi.useRealTimers(); touch.mobile = false; });

function pointer(element: HTMLElement, type: string, x = 20, y = 20) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
  Object.defineProperties(event, { pointerType: { value: 'touch' }, pointerId: { value: 7 } });
  fireEvent(element, event);
}

describe('touch calculator interaction', () => {
  it('prevents numeric typing on mobile while retaining dropdown selection', () => {
    touch.mobile = true;
    const onChange = vi.fn();
    render(<CalculatorValueCombobox id="attack" label="Attack dice" inputAriaLabel="Attack dice" value={4} min={1} max={6} onChange={onChange} />);
    const input = screen.getByRole('combobox', { name: 'Attack dice' });
    expect(input).toHaveAttribute('readonly');
    fireEvent.click(input);
    fireEvent.click(screen.getByRole('option', { name: '5' }));
    expect(onChange).toHaveBeenCalledWith(5);
  });

  it('closes a focused mobile search when the visual viewport signals keyboard dismissal', () => {
    touch.mobile = true;
    const viewport = new EventTarget() as VisualViewport;
    Object.defineProperties(viewport, { height: { value: 800, writable: true }, width: { value: 390, writable: true } });
    vi.stubGlobal('visualViewport', viewport);
    const dismissed = vi.fn();
    function Fixture() { useMobileKeyboardDismiss(); return <div className="calculator-profile-combobox"><input aria-label="Profile search" /></div>; }
    render(<Fixture />);
    const search = screen.getByRole('textbox', { name: 'Profile search' });
    search.addEventListener(MOBILE_KEYBOARD_DISMISSED, dismissed);
    act(() => search.focus());
    Object.defineProperty(viewport, 'height', { value: 500, writable: true });
    act(() => viewport.dispatchEvent(new Event('resize')));
    expect(dismissed).not.toHaveBeenCalled();
    Object.defineProperty(viewport, 'height', { value: 800, writable: true });
    act(() => viewport.dispatchEvent(new Event('resize')));
    expect(dismissed).toHaveBeenCalledOnce();
    expect(search).not.toHaveFocus();
    vi.unstubAllGlobals();
  });

  it('keeps numeric typing available on desktop', () => {
    render(<CalculatorValueCombobox id="attack" label="Attack dice" inputAriaLabel="Attack dice" value={4} min={1} max={6} onChange={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: 'Attack dice' })).not.toHaveAttribute('readonly');
  });

  it('shows touch tooltips only on a sustained press and suppresses that press’s click', () => {
    vi.useFakeTimers();
    const onClick = vi.fn();
    render(<main className="calculator-workspace"><button data-tooltip="Attack information" onClick={onClick}>Attack</button><Tooltip /></main>);
    const button = screen.getByRole('button', { name: 'Attack' });
    pointer(button, 'pointerdown');
    act(() => vi.advanceTimersByTime(2999));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    pointer(button, 'pointerup');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    pointer(button, 'pointerdown');
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Attack information');
    pointer(button, 'pointerup');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('shows health probability immediately on touch and dismisses it when scrolling', () => {
    render(<main className="calculator-workspace"><div tabIndex={0} data-tooltip-probability="true" data-tooltip="&lt;= 2 health 50%">Health 2</div><Tooltip /></main>);
    const row = screen.getByText('Health 2');
    pointer(row, 'pointerdown');
    expect(screen.getByRole('tooltip')).toHaveTextContent('50%');
    pointer(row, 'pointermove', 20, 50);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('cancels a pending long press when the user moves to scroll', () => {
    vi.useFakeTimers();
    render(<main className="calculator-workspace"><button data-tooltip="Attack information">Attack</button><Tooltip /></main>);
    const button = screen.getByRole('button', { name: 'Attack' });
    pointer(button, 'pointerdown');
    pointer(button, 'pointermove', 20, 50);
    act(() => vi.advanceTimersByTime(3100));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
});
