import { useEffect } from 'react';

type ElementRef = { current: HTMLElement | null };

export function useClickOutside(ref: ElementRef, enabled: boolean, onOutside: () => void): void {
  useEffect(() => {
    if (!enabled) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (!(event.target instanceof Node) || ref.current?.contains(event.target)) return;
      onOutside();
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [enabled, onOutside, ref]);
}
