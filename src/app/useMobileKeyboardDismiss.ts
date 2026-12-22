import { useEffect } from 'react';
import { useTouchCalculator } from './useTouchCalculator';

export const MOBILE_KEYBOARD_DISMISSED = 'calculator-mobile-keyboard-dismissed';

/** Visual viewport growth after a keyboard-sized shrink is the best available
 * browser signal for an IME being hidden without blurring its input. */
export function useMobileKeyboardDismiss() {
  const touch = useTouchCalculator();
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!touch || !viewport) return;
    let input: HTMLInputElement | null = null;
    let largest = viewport.height, smallest = viewport.height, width = viewport.width;
    const focus = (event: FocusEvent) => {
      const target = event.target;
      input = target instanceof HTMLInputElement && target.matches('.calculator-profile-combobox input, .calculator-rule-search') ? target : null;
      largest = smallest = viewport.height;
      width = viewport.width;
    };
    const resize = () => {
      if (!input || document.activeElement !== input) return;
      if (Math.abs(viewport.width - width) > 20) {
        largest = smallest = viewport.height;
        width = viewport.width;
        return;
      }
      largest = Math.max(largest, viewport.height);
      smallest = Math.min(smallest, viewport.height);
      if (largest - smallest >= 120 && viewport.height - smallest >= 100) {
        const dismissed = input;
        input = null;
        dismissed.dispatchEvent(new Event(MOBILE_KEYBOARD_DISMISSED, { bubbles: true }));
        dismissed.blur();
      }
    };
    document.addEventListener('focusin', focus);
    viewport.addEventListener('resize', resize);
    return () => { document.removeEventListener('focusin', focus); viewport.removeEventListener('resize', resize); };
  }, [touch]);
}
