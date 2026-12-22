// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import type { StorageInfo } from '../src/repositories/startup-repository';

afterEach(cleanup);

const info: StorageInfo = { initializedAt: '2026-09-11T12:00:00.000Z', sqliteVersion: '3.50.0' };

describe('Application startup', () => {
  it('identifies browser preview without claiming that local storage is available', () => {
    render(<App startupRepository={null} />);
    expect(screen.getByRole('status')).toHaveTextContent('Browser preview');
    expect(screen.queryByText('Local storage ready')).not.toBeInTheDocument();
  });

  it('shows loading until the desktop repository connects', async () => {
    let resolveConnection!: (value: StorageInfo) => void;
    const pending = new Promise<StorageInfo>((resolve) => { resolveConnection = resolve; });
    render(<App startupRepository={{ connect: () => pending }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Opening local storage');
    resolveConnection(info);
    expect(await screen.findByText('Local storage ready')).toBeInTheDocument();
  });

  it('displays a connection failure and lets the user retry', async () => {
    const connect = vi.fn(async () => info).mockRejectedValueOnce(new Error('Database locked'));
    render(<App startupRepository={{ connect }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Database locked');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Local storage ready')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(connect).toHaveBeenCalledTimes(2);
  });
});
