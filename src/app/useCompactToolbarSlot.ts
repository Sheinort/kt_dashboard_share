import { useEffect, useState } from 'react';

export const CALCULATOR_TOOLBAR_CHANGED = 'calculator-toolbar-changed';

/** Find the calculator's compact toolbar from either React root. */
export function useCompactToolbarSlot(id: string, enabled: boolean): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!enabled || typeof window.matchMedia !== 'function') { setSlot(null); return; }
    const media = window.matchMedia('(max-width: 1179px)');
    const refresh = () => setSlot(media.matches ? document.getElementById(id) : null);
    refresh();
    media.addEventListener('change', refresh);
    window.addEventListener(CALCULATOR_TOOLBAR_CHANGED, refresh);
    return () => { media.removeEventListener('change', refresh); window.removeEventListener(CALCULATOR_TOOLBAR_CHANGED, refresh); };
  }, [id, enabled]);
  return slot;
}
