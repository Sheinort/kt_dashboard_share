import { useLayoutEffect, type RefObject } from 'react';

/** Consume wheel events only on the hovered control, preserving browser zoom. */
export function useWheelStep<T extends HTMLElement>(ref: RefObject<T | null>, onStep: (direction: 1 | -1) => void, disabled = false) {
  useLayoutEffect(() => {
    const control = ref.current;
    if (!control || disabled) return;
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.deltaY === 0) return;
      event.preventDefault();
      event.stopPropagation();
      onStep(event.deltaY < 0 ? 1 : -1);
    };
    control.addEventListener('wheel', handleWheel, { passive: false });
    return () => control.removeEventListener('wheel', handleWheel);
  });
}
