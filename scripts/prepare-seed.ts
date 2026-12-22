import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { calculateMatchScore, matchInputSchema } from '../src/domain/match.ts';
import { lookupIdForName, lookupKindSchema, lookupNameKey } from '../src/domain/lookups.ts';
import { seedSql } from './seed-sql.ts';

const aliases: Record<string, string> = {
  'XV26 Stealth BattleSuits': 'XV26 Stealth Battlesuits', Incidiants: 'Celestian Insidiants',
  Ravenerers: 'Raveners', 'Hernkyn Yaegris': 'Hernkyn Yaegirs', 'Spect Squad': 'Spectre Squad',
  Exodites: 'Exodite Dragon Masters', Volkuz: 'Volkus', Transmition: 'Transmission',
  'Steal Inteligence': 'Steal Intelligence', Retrival: 'Retrieval',
  'Scout Enemy Movements': 'Scout Enemy Movement', Banner: 'Plant Banner',
  Mortyras: 'Martyrs', 'Sweep&Clear': 'Sweep & Clear',
};
export const canonicalName = (name: string) => aliases[name] ?? name;
const sourceSchema = z.object({
  sourceLabel: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/), sheet: z.literal('Match History'),
  rows: z.array(z.object({ sourceRow: z.number().int().min(2),
    cells: z.record(z.string(), z.unknown()), values: z.array(z.unknown()).length(12) })).length(11),
  lookups: z.record(z.string(), z.array(z.object({ cell: z.string(), value: z.string() }))),
});
const catalogSchema = z.record(z.string(), z.array(z.string()));
export function prepareSeed(raw: unknown, rawCatalog: unknown, maps: Record<string, string | null>) {
  const source = sourceSchema.parse(raw);
  const catalog = catalogSchema.parse(rawCatalog);
  const resolve = (kind: string, rawName: unknown) => {
    const name = canonicalName(z.string().parse(rawName));
    if (!catalog[kind]?.includes(name)) throw new Error(`Unreviewed ${kind}: ${String(rawName)}`);
    return lookupIdForName(lookupKindSchema.parse(kind), name);
  };
  for (const [kind, entries] of Object.entries(source.lookups)) {
    for (const entry of entries) resolve(kind, entry.value);
  }
  const seen = new Set<number>();
  const matches = source.rows.map((row) => {
    if (seen.has(row.sourceRow)) throw new Error(`Duplicate source row ${row.sourceRow}`);
    seen.add(row.sourceRow);
    const v = row.values;
    if (v[7] === 'Surveillance') throw new Error(`Legacy Tac Op requires review at row ${row.sourceRow}`);
    const map = maps[String(row.sourceRow)];
    if (!map) throw new Error(`Map required for workbook row ${row.sourceRow}`);
    const input = matchInputSchema.parse({ matchDate: null, opponentName: null, notes: '',
      yourTeamId: resolve('team', v[1]), opponentTeamId: resolve('team', v[2]),
      mapId: resolve('map', map), critOpId: resolve('critOp', v[5]), tacOpId: resolve('tacOp', v[7]),
      critOpScore: v[6], tacOpScore: v[8], killOpScore: v[9], opponentScore: v[4],
      primaryCategory: resolve('primary', v[10]),
    });
    const score = calculateMatchScore(input);
    if (score.result !== v[0] || score.yourScore !== v[3] || score.primaryScore !== v[11]) {
      throw new Error(`Score reconciliation failed at workbook row ${row.sourceRow}`);
    }
    return { id: `workbook-v1-row-${row.sourceRow}`, sourceRow: row.sourceRow, input, score,
      originalValues: { cells: row.cells, values: row.values, suppliedMap: map } };
  });
  if (Object.keys(maps).some((key) => !seen.has(Number(key)))) throw new Error('Unexpected map row');
  const record = { wins: 0, losses: 0, draws: 0 };
  for (const match of matches) record[match.score.result === 'WIN' ? 'wins' : match.score.result === 'LOSS' ? 'losses' : 'draws']++;
  if (record.wins !== 7 || record.losses !== 4 || record.draws !== 0) throw new Error('Workbook record mismatch');
  const lookups = Object.entries(catalog).flatMap(([kind, names]) => names.map((name) => ({
    id: resolve(kind, name), kind, name, nameKey: lookupNameKey(name), active: name !== 'Surveillance',
    isOfficial: kind !== 'map',
  })));
  return { batchId: 'workbook-v1', sourceLabel: source.sourceLabel, sha256: source.sha256,
    record, lookups, aliases, matches };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as unknown;
  try {
    const result = prepareSeed(read('seed/workbook-source.json'), read('seed/catalog.json'),
      z.record(z.string(), z.string().nullable()).parse(read('seed/maps.json')));
    writeFileSync('seed/prepared-seed.json', `${JSON.stringify(result, null, 2)}\n`);
    writeFileSync('src-tauri/migrations/0003_workbook_seed.sql', seedSql(result));
    console.log(`Validated ${result.matches.length} matches: ${JSON.stringify(result.record)}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
