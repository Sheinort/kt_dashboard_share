import { useSyncExternalStore } from 'react';

const query = '(pointer: coarse) and (max-width: 959px)';
let media: MediaQueryList | undefined;
function currentMedia(): MediaQueryList | undefined {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
  return media ??= window.matchMedia(query);
}
function subscribe(listener: () => void): () => void {
  const list = currentMedia();
  list?.addEventListener('change', listener);
  return () => list?.removeEventListener('change', listener);
}
function snapshot(): boolean { return currentMedia()?.matches ?? false; }

/** Touch-primary compact browsers should not open a software numeric keyboard. */
export function useTouchCalculator(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
