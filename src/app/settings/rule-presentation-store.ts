import { useSyncExternalStore } from 'react';

export type RulePresentation = 'list' | 'buttons';

let currentRulePresentation: RulePresentation = 'list';
const listeners = new Set<() => void>();

export function getRulePresentationSnapshot(): RulePresentation {
  return currentRulePresentation;
}

export function subscribeRulePresentation(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function publishRulePresentation(presentation: RulePresentation): void {
  if (presentation === currentRulePresentation) return;
  currentRulePresentation = presentation;
  for (const listener of listeners) listener();
}

export function useRulePresentationStore(): RulePresentation {
  return useSyncExternalStore(
    subscribeRulePresentation,
    getRulePresentationSnapshot,
    getRulePresentationSnapshot,
  );
}
