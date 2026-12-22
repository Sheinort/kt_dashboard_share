import { describe, expect, it, vi } from 'vitest';
import { parseConfiguration } from '../src/domain/configuration';
import defaults from '../src/domain/default-config.json';
import { TauriConfigurationRepository } from '../src/infrastructure/tauri/configuration-repository';

describe('Configuration validation', () => {
  it.each(['{}', '{"analytics":{}}', JSON.stringify(defaults)])('defaults missing settings in %s', (contents) => {
    expect(parseConfiguration(contents)).toEqual({ analytics: { minimumSampleSize: 2, rankingPriorGames: 5 } });
  });
  it.each([1, 2, 5, 100])('accepts a positive whole-number threshold of %i', (minimumSampleSize) => {
    expect(parseConfiguration(JSON.stringify({ analytics: { minimumSampleSize } }))).toEqual({ analytics: { minimumSampleSize, rankingPriorGames: 5 } });
  });
  it.each([0, -1, 1.5, '2', '', null, true, {}, [], Number.MAX_SAFE_INTEGER + 1])('rejects invalid threshold %s without fallback', (minimumSampleSize) => {
    expect(() => parseConfiguration(JSON.stringify({ analytics: { minimumSampleSize } }))).toThrow(/analytics.minimumSampleSize/);
  });
  it.each(['', '{broken', 'null', '[]', '"text"', '{"analytics":null}', '{"analytics":{"minimumSamplesSize":3}}', '{"analytic":{}}'])('reports invalid configuration %s', (contents) => {
    expect(() => parseConfiguration(contents)).toThrow(/configuration/i);
  });
});

describe('Desktop configuration repository', () => {
  it('coalesces concurrent reads but reads edited values on later reload', async () => {
    const read = vi.fn(async () => ({ path: 'config.json', contents: '{"analytics":{"minimumSampleSize":5}}' }));
    const repository = new TauriConfigurationRepository(read);
    const [first, second] = await Promise.all([repository.load(), repository.load()]);
    expect(first).toEqual(second);
    expect(first.analytics.minimumSampleSize).toBe(5);
    expect(read).toHaveBeenCalledTimes(1);
    read.mockResolvedValue({ path: 'config.json', contents: '{"analytics":{"minimumSampleSize":3}}' });
    expect((await repository.load()).analytics.minimumSampleSize).toBe(3);
  });
  it('includes the file path in validation errors and recovers after correction', async () => {
    const read = vi.fn(async () => ({ path: 'C:/app/config.json', contents: '{broken' }));
    const repository = new TauriConfigurationRepository(read);
    await expect(repository.load()).rejects.toThrow('C:/app/config.json');
    read.mockResolvedValue({ path: 'C:/app/config.json', contents: '{}' });
    expect((await repository.load()).analytics.minimumSampleSize).toBe(2);
  });
  it('propagates filesystem failures instead of inventing settings', async () => {
    const repository = new TauriConfigurationRepository(async () => { throw new Error('Permission denied'); });
    await expect(repository.load()).rejects.toThrow('Permission denied');
  });
});

