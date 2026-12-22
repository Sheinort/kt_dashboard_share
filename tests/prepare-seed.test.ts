import { describe, expect, it } from 'vitest';
import source from '../seed/workbook-source.json';
import catalog from '../seed/catalog.json';
import pendingMaps from '../seed/maps.json';
import { canonicalName, prepareSeed } from '../scripts/prepare-seed';

// Synthetic map assignments are test data only; never written to the prepared seed.
const testMaps = Object.fromEntries(source.rows.map((row) => [String(row.sourceRow), 'Volkus']));
describe('workbook seed preparation', () => {
  it('reconciles every original score and preserves the source audit', () => {
    const seed = prepareSeed(source, catalog, testMaps);
    expect(seed.matches).toHaveLength(11);
    expect(seed.record).toEqual({ wins: 7, losses: 4, draws: 0 });
    expect(seed.matches[0]?.originalValues.cells).toEqual(source.rows[0]?.cells);
    expect(seed.matches.every((match) => match.input.matchDate === null)).toBe(true);
    expect(seed.lookups.find((lookup) => lookup.name === 'Surveillance')?.active).toBe(false);
    expect(seed.lookups.filter((lookup) => lookup.kind === 'tacOp' && lookup.active)).toHaveLength(12);
  });
  it('requires the user maps before creating a seed', () => {
    expect(() => prepareSeed(source, catalog, { ...pendingMaps, '2': null })).toThrow('Map required');
  });
  it('rejects altered cached totals', () => {
    const altered = structuredClone(source);
    altered.rows[0]!.values[3] = 14;
    expect(() => prepareSeed(altered, catalog, testMaps)).toThrow('Score reconciliation failed');
  });
  it('rejects duplicate source identities', () => {
    const altered = structuredClone(source);
    altered.rows[1]!.sourceRow = altered.rows[0]!.sourceRow;
    expect(() => prepareSeed(altered, catalog, testMaps)).toThrow('Duplicate source row');
  });
  it('rejects unknown lookup values instead of guessing', () => {
    const altered = structuredClone(source);
    altered.rows[0]!.values[1] = 'Unknown faction';
    expect(() => prepareSeed(altered, catalog, testMaps)).toThrow('Unreviewed team');
    expect(() => prepareSeed(source, catalog, { ...testMaps, '2': 'Somewhere' })).toThrow('Unreviewed map');
  });
  it('uses reviewed spelling corrections', () => {
    expect(canonicalName('Exodites')).toBe('Exodite Dragon Masters');
    expect(canonicalName('Spect Squad')).toBe('Spectre Squad');
    expect(canonicalName('Mortyras')).toBe('Martyrs');
  });
});
