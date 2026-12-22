// @vitest-environment jsdom
import { cleanup, fireEvent, renderHook, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useCalculatorToggleShortcut } from '../src/app/useCalculatorToggleShortcut';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  delete document.documentElement.dataset.dashboardOpenCalculator;
  delete document.documentElement.dataset.calculatorNewTab;
});

it('closes the focused embedded calculator with Ctrl+R, including from an input', async () => {
  const toggle = vi.fn(async () => {});
  renderHook(() => useCalculatorToggleShortcut(true, toggle, vi.fn()));
  const input = document.createElement('input');
  document.body.append(input);
  expect(fireEvent.keyDown(input, { key: 'r', ctrlKey: true })).toBe(false);
  await waitFor(() => expect(toggle).toHaveBeenCalledOnce());
  fireEvent.keyDown(input, { key: 'r', ctrlKey: true, repeat: true });
  expect(toggle).toHaveBeenCalledOnce();
});

it('uses the current shared binding without remounting and respects calculator binding conflicts', async () => {
  const toggle = vi.fn(async () => {});
  renderHook(() => useCalculatorToggleShortcut(true, toggle, vi.fn()));
  document.documentElement.dataset.dashboardOpenCalculator = 'Ctrl+Shift+K';
  fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
  expect(toggle).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: 'K', ctrlKey: true, shiftKey: true });
  await waitFor(() => expect(toggle).toHaveBeenCalledOnce());
  document.documentElement.dataset.calculatorNewTab = 'Ctrl+Shift+K';
  fireEvent.keyDown(window, { key: 'K', ctrlKey: true, shiftKey: true });
  expect(toggle).toHaveBeenCalledOnce();
});

it('ignores modal, composing and already handled events', () => {
  const toggle = vi.fn(async () => {});
  renderHook(() => useCalculatorToggleShortcut(true, toggle, vi.fn()));
  fireEvent.keyDown(window, { key: 'r', ctrlKey: true, isComposing: true });
  const handled = new KeyboardEvent('keydown', { key: 'r', ctrlKey: true, cancelable: true });
  handled.preventDefault();
  window.dispatchEvent(handled);
  const dialog = document.createElement('dialog');
  dialog.setAttribute('open', '');
  document.body.append(dialog);
  fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
  expect(toggle).not.toHaveBeenCalled();
});

it('does not install the dashboard binding in browser preview or standalone', () => {
  const toggle = vi.fn(async () => {});
  renderHook(() => useCalculatorToggleShortcut(false, toggle, vi.fn()));
  fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
  expect(toggle).not.toHaveBeenCalled();
});

it('reports failures and removes the listener under StrictMode/unmount', async () => {
  const toggle = vi.fn(async () => { throw new Error('Window close failed'); });
  const onError = vi.fn();
  const hook = renderHook(() => useCalculatorToggleShortcut(true, toggle, onError), { wrapper: StrictMode });
  fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
  await waitFor(() => expect(onError).toHaveBeenCalledWith('Window close failed'));
  expect(toggle).toHaveBeenCalledOnce();
  hook.unmount();
  fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
  expect(toggle).toHaveBeenCalledOnce();
});
