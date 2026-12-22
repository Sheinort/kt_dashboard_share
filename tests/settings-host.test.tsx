// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const moduleState = {
  dialogEvaluations: 0,
  moduleGate: null as Promise<void> | null,
  failFirstEvaluation: false,
};
beforeEach(() => {
  vi.doMock('../src/app/settings/SettingsDialog', async () => {
    moduleState.dialogEvaluations += 1;
    if (moduleState.moduleGate) await moduleState.moduleGate;
    if (moduleState.failFirstEvaluation && moduleState.dialogEvaluations === 1) {
      throw new Error('simulated Settings chunk failure');
    }
    const React = await import('react');
    return {
      default: ({ onClose, onKeyboardInteraction, onPointerInteraction }: { onClose: () => void; onKeyboardInteraction: () => void; onPointerInteraction: () => void }) => React.createElement('div', { role: 'dialog', 'aria-label': 'Settings' },
        React.createElement('button', { type: 'button', onClick: onClose }, 'Close settings'),
        React.createElement('button', { type: 'button', onClick: onPointerInteraction }, 'Pointer interaction'),
        React.createElement('button', { type: 'button', onClick: onKeyboardInteraction }, 'Keyboard interaction')),
    };
  });
});

afterEach(() => {
  cleanup();
  vi.doUnmock('../src/app/settings/SettingsDialog');
  vi.resetModules();
  moduleState.dialogEvaluations = 0;
  moduleState.moduleGate = null;
  moduleState.failFirstEvaluation = false;
});

it('renders the prepared component synchronously on the first click, including under StrictMode', async () => {
  const React = await import('react');
  const { default: SettingsHost } = await import('../src/app/settings/SettingsHost');
  render(<React.StrictMode><SettingsHost /></React.StrictMode>);
  const launcher = screen.getByRole('button', { name: 'Settings' });
  await waitFor(() => expect(launcher).toHaveAttribute('aria-busy', 'false'));
  expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument();

  fireEvent.click(launcher, { detail: 1 });
  expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
  expect(moduleState.dialogEvaluations).toBe(1);
  expect(launcher).toHaveClass('app-settings-button--pointer-focus');
  fireEvent.click(screen.getByRole('button', { name: 'Keyboard interaction' }));
  expect(launcher).not.toHaveClass('app-settings-button--pointer-focus');
  fireEvent.click(screen.getByRole('button', { name: 'Pointer interaction' }));
  expect(launcher).toHaveClass('app-settings-button--pointer-focus');
  fireEvent.click(screen.getByRole('button', { name: 'Close settings' }));
  expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument();
});

it('shows loading when clicked before background preparation finishes and opens when ready', async () => {
  let resolveModule!: () => void;
  moduleState.moduleGate = new Promise<void>(resolve => { resolveModule = resolve; });
  const { default: SettingsHost } = await import('../src/app/settings/SettingsHost');
  render(<SettingsHost />);

  fireEvent.click(screen.getByRole('button', { name: 'Settings' }), { detail: 1 });
  expect(screen.getByRole('status')).toHaveTextContent('Loading Settings…');
  expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument();

  resolveModule();
  expect(await screen.findByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('shows a recoverable error and retries a failed background preparation', async () => {
  moduleState.failFirstEvaluation = true;
  const { default: SettingsHost } = await import('../src/app/settings/SettingsHost');
  render(<SettingsHost />);
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }), { detail: 1 });

  const error = await screen.findByRole('alert');
  expect(error).toHaveTextContent('Settings could not be prepared.');
  fireEvent.click(within(error).getByRole('button', { name: 'Retry' }));
  expect(screen.getByRole('status')).toHaveTextContent('Loading Settings…');
  expect(await screen.findByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
  expect(moduleState.dialogEvaluations).toBe(2);
});

it('does not retain stale preparation updates after unmount and can use the shared result on remount', async () => {
  let resolveModule!: () => void;
  moduleState.moduleGate = new Promise<void>(resolve => { resolveModule = resolve; });
  const { default: SettingsHost } = await import('../src/app/settings/SettingsHost');
  const first = render(<SettingsHost />);
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }), { detail: 1 });
  expect(screen.getByRole('status')).toBeInTheDocument();
  first.unmount();

  resolveModule();
  const second = render(<SettingsHost />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Settings' })).toHaveAttribute('aria-busy', 'false'));
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }), { detail: 1 });
  expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
  expect(moduleState.dialogEvaluations).toBe(1);
  second.unmount();
});
