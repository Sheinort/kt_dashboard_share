import fightIcon from '../assets/icons/sword-clash.svg?no-inline';
import { useRef } from 'react';
import { useWheelStep } from './useWheelStep';
import shootIcon from '../assets/icons/bullets.svg?no-inline';
import checkMarkIcon from '../assets/icons/check-mark.svg?no-inline';
import cancelIcon from '../assets/icons/cancel.svg?no-inline';
import resetIcon from '../assets/icons/anticlockwise-rotation.svg?no-inline';
import saveIcon from '../assets/icons/save.svg?no-inline';
import sightDisabledIcon from '../assets/icons/sight-disabled.svg?no-inline';
import rosaShieldIcon from '../assets/icons/rosa-shield.svg?no-inline';

export type CalculatorToggleIconName = 'shoot' | 'fight' | 'normal' | 'critical' | 'enabled' | 'obscured' | 'shield' | 'save' | 'cancel' | 'reset' | 'duplicate' | 'delete' | 'swap';

export function CalculatorToggleIcon({ name }: { name: CalculatorToggleIconName }) {
  if (name === 'shoot' || name === 'fight') {
    const source = name === 'shoot' ? shootIcon : fightIcon;
    return <span className={`calculator-toggle-icon calculator-toggle-icon--image${name === 'shoot' ? ' calculator-toggle-icon--shoot' : ''}`} aria-hidden="true" style={{ maskImage: `url("${source}")`, WebkitMaskImage: `url("${source}")` }} />;
  }
  if (name === 'enabled' || name === 'save' || name === 'cancel' || name === 'reset') {
    const source = name === 'enabled' ? checkMarkIcon : name === 'save' ? saveIcon : name === 'reset' ? resetIcon : cancelIcon;
    return <span className="calculator-toggle-icon calculator-toggle-icon--image" aria-hidden="true" style={{ maskImage: `url("${source}")`, WebkitMaskImage: `url("${source}")` }} />;
  }
  if (name === 'duplicate' || name === 'delete' || name === 'swap') return <svg className="calculator-toggle-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{name === 'duplicate' ? <><rect x="6" y="6" width="11" height="12" rx="1" /><path d="M13 6V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></> : name === 'delete' ? <path d="M3 5h14M7 5V2h6v3M5 5l1 13h8l1-13M8 8v7M12 8v7" /> : <><path d="M3 7h13m-3-3 3 3-3 3M17 13H4m3-3-3 3 3 3" /></>}</svg>;
  if (name === 'normal') {
    return <svg className="calculator-toggle-icon" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="5" fill="currentColor" /></svg>;
  }
  if (name === 'critical') {
    return <svg className="calculator-toggle-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="m10 2 1.8 5.5H17l-4.2 3.4 1.6 5.6-4.4-3.2-4.4 3.2 1.6-5.6L3 7.5h5.2L10 2Z" fill="currentColor" /></svg>;
  }
  if (name === 'obscured' || name === 'shield') {
    const source = name === 'obscured' ? sightDisabledIcon : rosaShieldIcon;
    return <span className="calculator-toggle-icon calculator-toggle-icon--image" aria-hidden="true" style={{ maskImage: `url("${source}")`, WebkitMaskImage: `url("${source}")` }} />;
  }
  return <svg className="calculator-toggle-icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5Z" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="10" cy="10" r="2" fill="currentColor" /><path d="m3 3 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>;
}

export function CalculatorPillToggle<T extends string>({ value, options, onChange, compact = false, ariaLabel, title }: { value: T; options: readonly { value: T; label: string; shortLabel?: string; icon: CalculatorToggleIconName }[]; onChange: (value: T) => void; compact?: boolean; ariaLabel?: string; title?: string }) {
  const selectedIndex = options.findIndex((option) => option.value === value);
  const currentIndex = selectedIndex === 1 ? 1 : 0;
  const ref = useRef<HTMLButtonElement>(null);
  useWheelStep(ref, () => { const option = options[currentIndex === 0 ? 1 : 0]; if (option) onChange(option.value); });
  const current = options[currentIndex] ?? options[0];
  const next = options[currentIndex === 0 ? 1 : 0] ?? options[0];
  if (!current || !next) return null;
  return <span className="calculator-pill-shell"><button ref={ref} type="button" className={`calculator-pill-toggle${compact ? ' calculator-pill-toggle--compact' : ''}${currentIndex === 0 ? ' calculator-pill-toggle--first' : ' calculator-pill-toggle--second'}`} aria-label={ariaLabel ?? current.label} data-tooltip={title ?? `Switch to ${next.label}`} aria-pressed={currentIndex === 0} onClick={() => onChange(next.value)}>
    <span className="calculator-pill-toggle-color" aria-hidden="true" />
    <span className="calculator-pill-toggle-label calculator-pill-toggle-label--first">{compact ? options[0]?.shortLabel ?? options[0]?.label : options[0]?.label}</span>
    <span className="calculator-pill-toggle-label calculator-pill-toggle-label--second">{compact ? options[1]?.shortLabel ?? options[1]?.label : options[1]?.label}</span>
    <span className="calculator-pill-toggle-knob"><CalculatorToggleIcon name={current.icon} /></span>
  </button></span>;
}

