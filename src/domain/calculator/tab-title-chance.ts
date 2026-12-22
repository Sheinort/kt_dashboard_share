import type { CalculatorMode, CalculatorTab } from './types';
import { calculatorInputKey, normalizeCalculatorInputKey } from './input-key';

export function savedTabChance(tab: CalculatorTab): number | undefined {
  const saved = tab.titleChances?.[tab.mode];
  return saved && normalizeCalculatorInputKey(saved.inputKey) === calculatorInputKey(tab) ? saved.probability : undefined;
}

export function rememberTabChance(tab: CalculatorTab, mode: CalculatorMode, inputKey: string, probability: number): CalculatorTab {
  if (tab.mode !== mode || calculatorInputKey(tab) !== inputKey || !Number.isFinite(probability) || probability < 0 || probability > 1) return tab;
  const saved = tab.titleChances?.[mode];
  if (saved?.inputKey === inputKey && saved.probability === probability) return tab;
  return { ...tab, titleChances: { ...tab.titleChances, [mode]: { inputKey, probability } } };
}
