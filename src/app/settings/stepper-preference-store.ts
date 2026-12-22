import { useSyncExternalStore } from 'react';

// Display-only bridge between the deferred Settings root and calculator root.
let current: boolean | null = null;
const listeners = new Set<() => void>();

export function publishStepperPreference(value: boolean | null): void {
  if (current === value) return;
  current = value;
  for (const listener of listeners) listener();
}

export function useStepperPreferenceStore(): boolean | null {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => current,
    () => current,
  );
}
