/** Keep at least one enabled section, handing off to the next with wraparound. */
export function setSectionEnabled<T extends { enabled: boolean }>(sections: T[], index: number, enabled: boolean): T[] {
  const section = sections[index];
  if (!section || (!enabled && sections.length === 1)) return sections;
  const handoff = !enabled && section.enabled && sections.filter(candidate => candidate.enabled).length === 1;
  const nextIndex = (index + 1) % sections.length;
  return sections.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, enabled } : handoff && candidateIndex === nextIndex ? { ...candidate, enabled: true } : candidate);
}

/** Deleting the only enabled section hands off to the next survivor, with wraparound. */
export function deleteSection<T extends { enabled: boolean }>(sections: T[], index: number): T[] {
  if (sections.length <= 1 || !sections[index]) return sections;
  const remaining = sections.filter((_, candidate) => candidate !== index);
  if (remaining.some(section => section.enabled)) return remaining;
  const nextIndex = index % remaining.length;
  return remaining.map((section, candidate) => candidate === nextIndex ? { ...section, enabled: true } : section);
}
