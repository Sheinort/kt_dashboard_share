import type { CalculatorTab } from './types';

export function nextSectionId(prefix: string, sections: readonly { id: string }[]) {
  const ids = new Set(sections.map(section => section.id));
  let number = 1;
  while (ids.has(`${prefix}-${number}`)) number++;
  return `${prefix}-${number}`;
}

/** Repair historic count-based collisions without dropping a section's data. */
export function repairSectionIds<T extends CalculatorTab>(tab: T): T {
  const origins = { ...tab.profileOrigins };
  let repaired = false;
  const fix = <S extends { id: string }>(mode: 'shoot' | 'fight', sections: S[]) => {
    const seen = new Set<string>();
    return sections.map(section => {
      if (!seen.has(section.id)) { seen.add(section.id); return section; }
      const id = nextSectionId(mode === 'shoot' ? 'attack' : 'fight', [...sections, ...Array.from(seen, id => ({ id }))]);
      seen.add(id); repaired = true;
      for (const side of mode === 'shoot' ? ['attacker'] : ['fighter', 'retaliator']) {
        const key = `${mode}:${section.id}:${side}`;
        if (origins[key]) origins[`${mode}:${id}:${side}`] = structuredClone(origins[key]);
      }
      return { ...section, id };
    });
  };
  const attacks = fix('shoot', tab.shoot.attacks), fights = fix('fight', tab.fight.fights);
  return repaired ? { ...tab, shoot: { ...tab.shoot, attacks }, fight: { ...tab.fight, fights }, ...(tab.profileOrigins ? { profileOrigins: origins } : {}) } : tab;
}
