import { describe, expect, it } from 'vitest';
import { deleteSection } from '../src/domain/calculator/section-enabled';

describe('deleting calculator sections', () => {
  it('hands off to the next survivor and wraps to the first when deleting the last enabled row', () => {
    const rows = [{ id: 'first', enabled: false, useCount: 3 }, { id: 'second', enabled: true, useCount: 2 }, { id: 'third', enabled: false, useCount: 4 }];
    expect(deleteSection(rows, 1)).toEqual([rows[0], { ...rows[2], enabled: true }]);
    expect(deleteSection([{ ...rows[0]!, enabled: false }, rows[2]!, rows[1]!], 2)).toEqual([{ ...rows[0], enabled: true }, rows[2]]);
    expect(rows[0]!.enabled).toBe(false);
    expect(rows[2]!.enabled).toBe(false);
  });

  it('preserves at least one enabled row for every valid selection and deletion up to five rows', () => {
    for (let count = 1; count <= 5; count++) {
      for (let mask = 1; mask < 2 ** count; mask++) {
        const rows = Array.from({ length: count }, (_, index) => ({ id: `row-${index}`, enabled: Boolean(mask & (1 << index)), useCount: index + 1 }));
        for (let index = 0; index < count; index++) {
          const remaining = deleteSection(rows, index);
          expect(remaining.some(row => row.enabled)).toBe(true);
          expect(remaining.map(row => row.id)).toEqual(count === 1 ? ['row-0'] : rows.filter((_, candidate) => candidate !== index).map(row => row.id));
          for (const row of remaining) expect(row.useCount).toBe(rows.find(original => original.id === row.id)!.useCount);
          if (rows.filter((_, candidate) => candidate !== index).some(row => row.enabled)) {
            expect(remaining).toEqual(rows.filter((_, candidate) => candidate !== index));
          }
        }
      }
    }
  });
});
