import type { CalculatorTab } from './types';
import { calculatorAttackUses } from './attack-uses';

/**
 * UI mathematical identity excludes labels, section IDs and disabled inputs.
 * Worker identity additionally uses the validated adapter's normalized request.
 */
export function calculatorInputKey(tab: Pick<CalculatorTab, 'mode' | 'shoot' | 'fight'>): string {
  return `${tab.mode}:${JSON.stringify(tab[tab.mode], (key, value) => key === 'weaponName' || key === 'targetName' ? undefined
    : key === 'attacks' || key === 'fights' ? value.filter((s: {enabled: boolean}) => s.enabled).map(({id: _id, ...s}: {id: string}) => s)
    : sortObjectKeys(value))}`;
}

function sortObjectKeys(value: unknown): unknown {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value;
}

/** Older saved keys used insertion order, which storage validation can change. */
export function normalizeCalculatorInputKey(inputKey: string): string | undefined {
  const separator = inputKey.indexOf(':');
  const mode = inputKey.slice(0, separator);
  if (mode !== 'shoot' && mode !== 'fight') return undefined;
  try {
    return `${mode}:${JSON.stringify(JSON.parse(inputKey.slice(separator + 1)), (_key, value) => sortObjectKeys(value))}`;
  } catch {
    return undefined;
  }
}

export function calculatorSourceIndices(tab: Pick<CalculatorTab, 'mode' | 'shoot' | 'fight'>): number[] {
  return calculatorAttackUses(tab).map(use => use.sourceIndex);
}
