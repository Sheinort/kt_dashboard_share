import { lookupIdForName, lookupNameKey, lookupKinds } from './lookups';
import type { LookupKind } from './lookups';

export interface LookupOptionDefinition {
  id: string;
  kind: LookupKind;
  name: string;
  nameKey: string;
  isOfficial: boolean;
}

const sections = {
  teams: 'team',
  tacops: 'tacOp',
  critops: 'critOp',
  maps: 'map',
  primary: 'primary',
} as const satisfies Record<string, LookupKind>;
const requiredKinds = new Set<LookupKind>(lookupKinds);
const primaryNames = ['Crit Op', 'Kill Op', 'Tac Op'];

/** Parse the one-entry-per-line file used to add selectable values to SQLite. */
export function parseLookupOptions(contents: string): LookupOptionDefinition[] {
  const entries = new Map<LookupKind, string[]>();
  let currentKind: LookupKind | undefined;

  for (const [index, rawLine] of contents.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const section = /^\[([^\]]+)\]$/.exec(line);
    if (section) {
      const sectionName = section[1]?.toLowerCase();
      const kind = sectionName ? sections[sectionName as keyof typeof sections] : undefined;
      if (!kind) throw new Error(`Line ${index + 1}: unknown lookup section [${sectionName ?? ''}].`);
      if (entries.has(kind)) throw new Error(`Line ${index + 1}: duplicate [${sectionName}] section.`);
      entries.set(kind, []);
      currentKind = kind;
      continue;
    }
    if (line.startsWith('[') || line.endsWith(']')) throw new Error(`Line ${index + 1}: malformed lookup section.`);
    if (!currentKind) throw new Error(`Line ${index + 1}: add options inside a named section.`);
    const name = line.replace(/\s+/g, ' ');
    if (name.length > 100) throw new Error(`Line ${index + 1}: option names must be 100 characters or fewer.`);
    entries.get(currentKind)!.push(name);
  }

  for (const kind of requiredKinds) {
    if (!entries.has(kind)) throw new Error(`Missing [${Object.entries(sections).find(([, sectionKind]) => sectionKind === kind)?.[0]}] section.`);
    if (!entries.get(kind)!.length) throw new Error(`The ${kind} options section cannot be empty.`);
  }

  const actualPrimary = [...entries.get('primary')!].sort();
  if (actualPrimary.join('\0') !== [...primaryNames].sort().join('\0')) {
    throw new Error('The [primary] section must contain exactly Crit Op, Kill Op, and Tac Op; these scoring categories are fixed.');
  }

  const result: LookupOptionDefinition[] = [];
  for (const kind of lookupKinds) {
    const seenNames = new Set<string>();
    const seenIds = new Set<string>();
    for (const name of entries.get(kind)!) {
      const nameKey = lookupNameKey(name);
      if (!nameKey) throw new Error(`The ${kind} options section contains a blank name.`);
      if (seenNames.has(nameKey)) throw new Error(`Duplicate ${kind} option: ${name}.`);
      seenNames.add(nameKey);
      let id: string;
      try { id = lookupIdForName(kind, name); }
      catch (error) { throw new Error(error instanceof Error ? error.message : String(error)); }
      if (seenIds.has(id)) throw new Error(`The ${kind} option ${name} generates a duplicate lookup ID (${id}).`);
      seenIds.add(id);
      result.push({ id, kind, name, nameKey, isOfficial: kind !== 'map' });
    }
  }
  return result;
}
