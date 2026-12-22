// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';

afterEach(cleanup);

it('shows a custom threshold without a reload configuration button', async () => {
  const load = vi.fn(async () => ({ analytics: { minimumSampleSize: 5, rankingPriorGames: 5 } }));
  render(<App startupRepository={null} configurationRepository={{ load }} />);
  expect(await screen.findByText(/at least 5 games/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Reload configuration' })).not.toBeInTheDocument();
});

it('keeps match history visible on invalid settings and clears the error after correction', async () => {
  const load = vi.fn(async () => ({ analytics: { minimumSampleSize: 3, rankingPriorGames: 5 } }))
    .mockRejectedValueOnce(new Error('config.json: analytics.minimumSampleSize must be positive'));
  const { rerender } = render(<App startupRepository={null} configurationRepository={{ load }} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Best results are unavailable');
  expect(screen.getByRole('heading', { name: 'Match history' })).toBeInTheDocument();
  expect(screen.queryByText(/at least 2 games/)).not.toBeInTheDocument();
  rerender(<App startupRepository={null} configurationRepository={{ load }} />);
  expect(await screen.findByText(/at least 3 games/)).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('keeps only the newest overlapping configuration read', async () => {
  let resolveFirst!: (config: { analytics: { minimumSampleSize: number; rankingPriorGames: number } }) => void;
  let resolveSecond!: (config: { analytics: { minimumSampleSize: number; rankingPriorGames: number } }) => void;
  const load = vi.fn()
    .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
    .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));
  const { rerender } = render(<App startupRepository={null} configurationRepository={{ load }} />);
  rerender(<App startupRepository={null} configurationRepository={{ load }} />);
  expect(load).toHaveBeenCalledTimes(2);
  resolveSecond({ analytics: { minimumSampleSize: 5, rankingPriorGames: 5 } });
  expect(await screen.findByText(/at least 5 games per/)).toBeInTheDocument();
  resolveFirst({ analytics: { minimumSampleSize: 1, rankingPriorGames: 5 } });
  await Promise.resolve();
  expect(screen.getByText(/at least 5 games per/)).toBeInTheDocument();
});


