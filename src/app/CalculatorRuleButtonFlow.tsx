import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { filledRuleWidths } from './calculator-rule-row-fill';

/** Keep intrinsic wrapping, filling only the small remainder of nearly full rows. */
export function CalculatorRuleButtonFlow({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    let frame = 0;
    let previousWidth = -1;
    const fit = () => {
      const controls = [...host.querySelectorAll<HTMLElement>('.calculator-rule-state-button, .calculator-rule-control-tile')];
      // Always measure intrinsic widths, not the expanded widths from the last resize.
      for (const control of controls) control.style.removeProperty('width');
      const available = host.getBoundingClientRect().width;
      previousWidth = available;
      const gap = Number.parseFloat(getComputedStyle(host).columnGap) || 0;
      const intrinsic = controls.map(control => control.getBoundingClientRect().width);
      const widths = filledRuleWidths(intrinsic, available, gap);
      controls.forEach((control, index) => {
        control.style.width = `${widths[index]}px`;
      });
    };
    fit();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (Math.abs(host.getBoundingClientRect().width - previousWidth) < 0.5) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    observer?.observe(host);
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [children]);
  return <div ref={ref} className="calculator-rule-button-groups" aria-label="Special rules">{children}</div>;
}
