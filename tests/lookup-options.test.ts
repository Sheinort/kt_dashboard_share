import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import catalog from '../seed/catalog.json';
import { parseLookupOptions } from '../src/domain/lookup-options';

const template = readFileSync(new URL('../src/domain/lookup-options.txt', import.meta.url), 'utf8');

describe('editable lookup options file', () => {
  it('parses all selectable categories and creates stable definitions', () => {
    const options = parseLookupOptions(template);
    expect(options.filter(({ kind }) => kind === 'team').map(({ name }) => name)).toContain('Battleclade');
    expect(options.find(({ kind, name }) => kind === 'team' && name === 'Deathwatch')).toMatchObject({ id: 'team-deathwatch', isOfficial: true });
    expect(options.find(({ kind, name }) => kind === 'map' && name === 'Volkus')).toMatchObject({ id: 'map-volkus', isOfficial: false });
    expect(options.filter(({ kind }) => kind === 'primary').map(({ id }) => id).sort()).toEqual(['critOp', 'killOp', 'tacOp']);
    expect(options.some(({ kind, name }) => kind === 'tacOp' && name === 'Surveillance')).toBe(false);
  });

  it('covers the historical seeded options plus later team additions', () => {
    const options = parseLookupOptions(template);
    for (const [kind, names] of Object.entries(catalog)) {
      const importedNames = new Set(options.filter((option) => option.kind === kind).map(({ name }) => name));
      for (const name of names) {
        if (kind === 'tacOp' && name === 'Surveillance') continue;
        expect(importedNames, `${kind}: ${name}`).toContain(name);
      }
    }
    expect(options.filter(({ kind }) => kind === 'team')).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Battleclade' }), expect.objectContaining({ name: 'Deathwatch' }),
    ]));
  });

  it('adds a new option by adding one line in its section', () => {
    const edited = template.replace('[teams]\n', '[teams]\nMy New Kill Team\n');
    expect(parseLookupOptions(edited)).toContainEqual({
      id: 'team-my-new-kill-team', kind: 'team', name: 'My New Kill Team',
      nameKey: 'my new kill team', isOfficial: true,
    });
  });

  it.each([
    ['duplicate section', template.replace('[teams]', '[teams]\n[teams]')],
    ['duplicate option', template.replace('Battleclade\n', 'Battleclade\n angels of death \n')],
    ['missing category', template.replace('[maps]', '')],
    ['non-fixed primary categories', template.replace('Crit Op\nKill Op\nTac Op', 'Crit Op\nKill Op\nTac Op\nNew Primary')],
    ['colliding generated IDs', template.replace('Battleclade\n', 'A/B\nA-B\n')],
  ])('rejects %s without allowing partial imports', (_label, contents) => {
    expect(() => parseLookupOptions(contents)).toThrow();
  });
});
