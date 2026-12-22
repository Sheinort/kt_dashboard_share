import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { useClickOutside } from './useClickOutside';
import { useDropdownPlacement } from './useDropdownPlacement';
import { configuredModifierBindings, modifierIsPressed } from './settings/modifier-gesture';
import { useTouchCalculator } from './useTouchCalculator';
export type CalculatorValueOption = { value: number; label: string };
const EMPTY_CALCULATOR_VALUE_OPTIONS: readonly CalculatorValueOption[] = [];

const formatNumberValue = (value: number) => String(value);

function rangeOption(value: number, min: number, max: number, formatValue: (value: number) => string): CalculatorValueOption | undefined {
  return value >= min && value <= max ? { value, label: formatValue(value) } : undefined;
}

export function CalculatorValueCombobox({ id, label, inputAriaLabel, value, min, max, formatValue = formatNumberValue, specialOptions = EMPTY_CALCULATOR_VALUE_OPTIONS, modifierStep = 'numeric', disabled = false, className = '', maxMenuOptions, optionTabIndex = 0, compactStepper = false, onChange }: { id: string; label: string; inputAriaLabel: string; value: number; min: number; max: number; formatValue?: (value: number) => string; specialOptions?: readonly CalculatorValueOption[]; modifierStep?: 'numeric' | 'options'; disabled?: boolean; className?: string; maxMenuOptions?: number; optionTabIndex?: number; compactStepper?: boolean; onChange: (value: number) => void }) {
  const touchCalculator = useTouchCalculator();
  const currentLabel = specialOptions.find((option) => option.value === value)?.label ?? formatValue(value);
  const latestLabel = useRef(currentLabel);
  latestLabel.current = currentLabel;
  const [query, setQuery] = useState(currentLabel);
  const [open, setOpen] = useState(false);
  const [filterActive, setFilterActive] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const selectionMadeRef = useRef(false);
  const modifierClickHandledRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuPlacement = useDropdownPlacement(open, containerRef, menuRef);
  const filteredOptions = useMemo(() => {
    if (!open) return [];
    const term = filterActive ? query.trim().toLocaleLowerCase() : '';
    const limit = Math.max(0, maxMenuOptions ?? (specialOptions.length + Math.max(0, max - min + 1)));
    if (limit === 0) return [];
    const exact: CalculatorValueOption[] = [];
    const otherMatches: CalculatorValueOption[] = [];
    for (const option of specialOptions) {
      const normalized = option.label.toLocaleLowerCase();
      if (!term || normalized.includes(term)) (normalized === term ? exact : otherMatches).push(option);
    }
    for (let candidate = min; candidate <= max && exact.length + otherMatches.length < limit; candidate += 1) {
      const option = { value: candidate, label: formatValue(candidate) };
      const normalized = option.label.toLocaleLowerCase();
      if (!term || normalized.includes(term)) (normalized === term ? exact : otherMatches).push(option);
    }
    return [...exact, ...otherMatches].slice(0, limit);
  }, [filterActive, formatValue, max, maxMenuOptions, min, open, query, specialOptions]);

  useLayoutEffect(() => {
    setQuery(currentLabel);
    setFilterActive(false);
    setHighlightedIndex(0);
  }, [currentLabel, label]);

  useClickOutside(containerRef, open, () => setOpen(false));

  const choose = (option: CalculatorValueOption | undefined, releaseFocus = false) => {
    if (!option) return;
    selectionMadeRef.current = true;
    setQuery(option.label);
    setOpen(false);
    setFilterActive(false);
    setHighlightedIndex(0);
    onChange(option.value);
    if (releaseFocus) containerRef.current?.querySelector('input')?.blur();
  };

  // Unlike an option selection, a button click can happen without an input
  // blur. Do not leave selectionMadeRef set and swallow a later typed edit.
  const stepCompactValue = (delta: number) => {
    const option = rangeOption(value + delta, min, max, formatValue);
    if (!option || disabled) return;
    setQuery(option.label);
    setOpen(false);
    setFilterActive(false);
    setHighlightedIndex(0);
    onChange(option.value);
  };

  const openOptions = (event?: { currentTarget: HTMLInputElement }) => {
    if (disabled) return;
    setOpen(true);
    setHighlightedIndex(0);
    if (query === currentLabel) {
      setFilterActive(false);
      if (!touchCalculator) event?.currentTarget.select();
    }
  };

  const modifierOption = (delta: number) => {
    if (modifierStep === 'options') {
      const specialIndex = specialOptions.findIndex((option) => option.value === value);
      const currentIndex = specialIndex >= 0 ? specialIndex : specialOptions.length + value - min;
      const nextIndex = currentIndex + (delta > 0 ? 1 : -1);
      return specialOptions[nextIndex] ?? rangeOption(min + nextIndex - specialOptions.length, min, max, formatValue);
    }
    return specialOptions.find((option) => option.value === value + delta) ?? rangeOption(value + delta, min, max, formatValue);
  };

  const handleCompactStepClick = (event: MouseEvent<HTMLButtonElement>, direction: -1 | 1) => {
    if (disabled) return;
    const { stepUpModifier, stepDownModifier } = configuredModifierBindings();
    const modifierDelta = modifierIsPressed(event, stepDownModifier) ? -1 : modifierIsPressed(event, stepUpModifier) ? 1 : 0;
    if (modifierDelta === 0) {
      stepCompactValue(direction);
      return;
    }

    // Match modifier clicks on the input: the configured gesture chooses the
    // direction (and option-order semantics), regardless of which stepper was clicked.
    event.preventDefault();
    event.stopPropagation();
    const next = modifierOption(modifierDelta);
    if (next) {
      setQuery(next.label);
      setOpen(false);
      setFilterActive(false);
      setHighlightedIndex(0);
      onChange(next.value);
    } else {
      setQuery(currentLabel);
      setOpen(false);
      setFilterActive(false);
    }
  };
  // A non-passive listener consumes wheel scrolling only over this number box.
  useLayoutEffect(() => {
    const input = containerRef.current?.querySelector('input');
    if (!input || disabled) return;
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.deltaY === 0) return;
      event.preventDefault();
      event.stopPropagation();
      const next = modifierOption(event.deltaY < 0 ? 1 : -1);
      if (next) choose(next);
    };
    input.addEventListener('wheel', handleWheel, { passive: false });
    return () => input.removeEventListener('wheel', handleWheel);
  });

  const handleClick = (event: MouseEvent<HTMLInputElement>) => {
    if (disabled) return;
    const { stepUpModifier, stepDownModifier } = configuredModifierBindings();
    const delta = modifierIsPressed(event, stepDownModifier) ? -1 : modifierIsPressed(event, stepUpModifier) ? 1 : 0;
    if (delta !== 0) {
      event.preventDefault();
      event.stopPropagation();
      if (modifierClickHandledRef.current) {
        modifierClickHandledRef.current = false;
      } else {
        const next = modifierOption(delta);
        if (next) choose(next);
        else {
          setQuery(currentLabel);
          setOpen(false);
          setFilterActive(false);
        }
      }
      event.currentTarget.blur();
      return;
    }
    openOptions(event);
  };

  const handleMouseDown = (event: MouseEvent<HTMLInputElement>) => {
    if (disabled) return;
    const { stepUpModifier, stepDownModifier } = configuredModifierBindings();
    const delta = modifierIsPressed(event, stepDownModifier) ? -1 : modifierIsPressed(event, stepUpModifier) ? 1 : 0;
    if (delta === 0) return;
    event.preventDefault();
    event.stopPropagation();
    modifierClickHandledRef.current = true;
    const next = modifierOption(delta);
    if (next) choose(next);
    else {
      setQuery(currentLabel);
      setOpen(false);
      setFilterActive(false);
    }
    event.currentTarget.blur();
  };

  const handleBlur = () => {
    window.setTimeout(() => {
      if (selectionMadeRef.current) {
        selectionMadeRef.current = false;
        return;
      }
      if (latestLabel.current !== currentLabel) return;
      const normalizedQuery = query.trim().toLocaleLowerCase();
      const exact = specialOptions.find((option) => option.label.toLocaleLowerCase() === normalizedQuery);
      let rangeExact = exact;
      for (let candidate = min; !rangeExact && candidate <= max; candidate += 1) {
        const option = { value: candidate, label: formatValue(candidate) };
        if (option.label.toLocaleLowerCase() === normalizedQuery) rangeExact = option;
      }
      if (rangeExact) choose(rangeExact);
      else {
        setQuery(currentLabel);
        setOpen(false);
        setFilterActive(false);
      }
    }, 0);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(true);
      if (filteredOptions.length) {
        setHighlightedIndex((current) => event.key === 'ArrowDown'
          ? Math.min(current + 1, filteredOptions.length - 1)
          : Math.max(current - 1, 0));
      }
      return;
    }
    if (event.key === 'Enter') {
      if (!open) return;
      event.preventDefault();
      event.stopPropagation();
      choose(filteredOptions[highlightedIndex] ?? filteredOptions[0], true);
      return;
    }
    if (event.key === 'Tab') {
      if (open) choose(filteredOptions[highlightedIndex] ?? filteredOptions[0]);
      return;
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setQuery(currentLabel);
      setOpen(false);
      setFilterActive(false);
      setHighlightedIndex(0);
    }
  };

  const listboxId = `${id}-options`;
  const activeOption = filteredOptions[highlightedIndex];
  const comboboxClassName = ['calculator-number-control', 'calculator-value-combobox', className, disabled ? 'calculator-value-combobox--disabled' : ''].filter(Boolean).join(' ');
  return <div ref={containerRef} className={comboboxClassName} data-filtering={filterActive} tabIndex={disabled ? 0 : undefined} data-setting-tooltip={disabled ? (id.includes("reduce-damage") ? `${inputAriaLabel}: Damage reduction is Off. Switch mode to enable this setting.` : `${inputAriaLabel}: Starting health is set in the first sequence section.`) : undefined}>
    {compactStepper && <button type="button" className="calculator-compact-step" aria-label={`Decrease ${inputAriaLabel}`} disabled={disabled} onClick={(event) => handleCompactStepClick(event, -1)}>−</button>}
    <input id={id} type="text" onContextMenu={touchCalculator ? event => event.preventDefault() : undefined} inputMode="numeric" autoComplete="off" readOnly={touchCalculator} role="combobox" value={query} aria-label={inputAriaLabel} aria-autocomplete="list" aria-controls={listboxId} aria-expanded={open} aria-activedescendant={open && activeOption ? `${id}-option-${activeOption.value}` : undefined} aria-invalid={filterActive && filteredOptions.length === 0} disabled={disabled} onFocus={openOptions} onMouseDown={handleMouseDown} onClick={handleClick} onChange={(event) => { setQuery(event.target.value); setFilterActive(true); setOpen(true); setHighlightedIndex(0); }} onKeyDown={handleKeyDown} onBlur={handleBlur} data-tooltip={inputAriaLabel || label} />
    {compactStepper && <button type="button" className="calculator-compact-step" aria-label={`Increase ${inputAriaLabel}`} disabled={disabled} onClick={(event) => handleCompactStepClick(event, 1)}>+</button>}
    {open && <div ref={menuRef} id={listboxId} className={`calculator-value-menu calculator-dropdown--${menuPlacement}`} role="listbox" aria-label={`${label} options`}>
      {filteredOptions.length ? filteredOptions.map((option, index) => <button key={option.value} id={`${id}-option-${option.value}`} type="button" role="option" tabIndex={optionTabIndex} aria-selected={option.value === value} className={`calculator-value-option${index === highlightedIndex ? ' calculator-value-option--highlighted' : ''}`} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setHighlightedIndex(index)} onClick={() => choose(option, true)}>{option.label}</button>) : <div className="calculator-value-empty">No matching values</div>}
    </div>}
  </div>;
}


