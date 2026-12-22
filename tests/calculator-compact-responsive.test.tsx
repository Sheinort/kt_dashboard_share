// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalculatorWorkspace } from '../src/app/CalculatorWorkspace';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('compact calculator navigation', () => {
  it('makes only the compact main scroller keyboard focusable without remounting inputs', () => {
    const listeners = new Set<() => void>();
    const media = { matches: false, media: '(max-width: 959px)', addEventListener: vi.fn((_event: string, listener: () => void) => listeners.add(listener)), removeEventListener: vi.fn((_event: string, listener: () => void) => listeners.delete(listener)) };
    vi.stubGlobal('matchMedia', vi.fn(() => media));
    const view = render(<CalculatorWorkspace />);
    const workspace = screen.getByRole('region', { name: 'Calculator workspace' });
    const attack = screen.getByRole('combobox', { name: 'Attack dice' });
    expect(workspace).not.toHaveAttribute('tabindex');
    expect(document.querySelector('.calculator-compact-active-tab')).toHaveAttribute('title', expect.stringContaining('Shoot'));
    media.matches = true;
    act(() => listeners.forEach(listener => listener()));
    expect(workspace).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('combobox', { name: 'Attack dice' })).toBe(attack);
    expect(attack).toHaveValue('4');
    media.matches = false;
    act(() => listeners.forEach(listener => listener()));
    expect(workspace).not.toHaveAttribute('tabindex');
    view.unmount();
    expect(listeners.size).toBe(0);
  });
});
