import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { useClickOutside } from './useClickOutside';
import { useDropdownPlacement } from './useDropdownPlacement';

export type CalculatorProfileDetail = {
  stats: string;
  modifiers?: string;
};

export type CalculatorProfileOption<T> = {
  id: string;
  name: string;
  value: T;
  detail?: CalculatorProfileDetail;
};

type CalculatorProfileComboboxProps<T> = {
  id: string;
  label: string;
  selectedName?: string;
  options: CalculatorProfileOption<T>[];
  placeholder?: string;
  disabled?: boolean;
  onSelect: (option: CalculatorProfileOption<T>) => void;
  onRename?: (option: CalculatorProfileOption<T>) => void;
  onDelete?: (option: CalculatorProfileOption<T>) => void;
};

const optionIdPart = (value: string): string => value.replace(/[^a-zA-Z0-9_-]/g, '-');

export function CalculatorProfileCombobox<T>({ id, label, selectedName = '', options, placeholder = 'Search saved profiles…', disabled = false, onSelect, onRename, onDelete }: CalculatorProfileComboboxProps<T>) {
  const listboxId = `${id}-options`;
  const instanceId = useId().replace(/:/g, '');
  const [query, setQuery] = useState(selectedName);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const [filterActive, setFilterActive] = useState(false);
  const [openActionsId, setOpenActionsId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const actionsMenuRef = useRef<HTMLDivElement>(null);
  const actionsTriggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuPlacement = useDropdownPlacement(open, containerRef, menuRef);

  useEffect(() => {
    setQuery(selectedName);
    setFilterActive(false);
  }, [selectedName]);

  useClickOutside(containerRef, open || openActionsId !== null, () => {
    setOpen(false);
    setOpenActionsId(null);
  });

  // Mobile browsers can suppress the compatibility mousedown when a tap
  // dismisses the keyboard. Close on the actual outside touch instead.
  useEffect(() => {
    if (!open && openActionsId === null) return;
    const onTouchStart = (event: TouchEvent) => {
      if (!(event.target instanceof Node) || containerRef.current?.contains(event.target)) return;
      const focused = document.activeElement;
      if (focused instanceof HTMLInputElement && containerRef.current?.contains(focused)) focused.blur();
      setOpen(false);
      setOpenActionsId(null);
    };
    document.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    return () => document.removeEventListener('touchstart', onTouchStart, true);
  }, [open, openActionsId]);

  const filtered = useMemo(() => {
    const term = filterActive ? query.trim().toLocaleLowerCase() : '';
    return [...options]
      .filter((option) => {
        if (!term) return true;
        const detailText = option.detail ? `${option.detail.stats} ${option.detail.modifiers ?? ''}` : '';
        return `${option.name} ${detailText}`.toLocaleLowerCase().includes(term);
      })
      .sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }) || left.id.localeCompare(right.id));
  }, [filterActive, options, query]);

  useEffect(() => {
    if (highlighted < filtered.length) return;
    setHighlighted(Math.max(filtered.length - 1, 0));
  }, [filtered.length, highlighted]);

  useEffect(() => {
    if (!openActionsId) return;
    actionsMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }, [openActionsId]);

  const choose = (option: CalculatorProfileOption<T>, releaseFocus = true) => {
    setQuery(option.name);
    setOpen(false);
    setOpenActionsId(null);
    setHighlighted(0);
    setFilterActive(false);
    onSelect(option);
    if (releaseFocus) containerRef.current?.querySelector('input')?.blur();
  };

  const openOptions = (event?: React.FocusEvent<HTMLInputElement>) => {
    if (disabled) return;
    setOpen(true);
    setOpenActionsId(null);
    setHighlighted(0);
    if (query === selectedName) {
      setFilterActive(false);
      event?.currentTarget.select();
    }
  };

  const closeActions = () => {
    setOpenActionsId(null);
    actionsTriggerRef.current?.focus();
  };

  const handleActionsKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const menuItems = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    const currentIndex = menuItems.findIndex((item) => item === document.activeElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeActions();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      if (!menuItems.length) return;
      const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? menuItems.length - 1 : (currentIndex + (event.key === 'ArrowDown' ? 1 : -1) + menuItems.length) % menuItems.length;
      menuItems[nextIndex]?.focus();
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (!open) {
        openOptions();
        return;
      }
      setHighlighted((current) => event.key === 'ArrowDown' ? Math.min(current + 1, Math.max(filtered.length - 1, 0)) : Math.max(current - 1, 0));
      return;
    }
    if (event.key === 'Enter' && open) {
      event.preventDefault();
      event.stopPropagation();
      const option = filtered[highlighted] ?? filtered[0];
      if (option) choose(option);
      return;
    }
    if (event.key === 'Tab' && open) {
      const option = filtered[highlighted] ?? filtered[0];
      if (option) choose(option, false);
      return;
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setFilterActive(false);
      setQuery(selectedName);
    }
  };

  return <div ref={containerRef} className={`calculator-profile-combobox${disabled ? ' calculator-profile-combobox--disabled' : ''}`}>
    <input
      id={id}
      role="combobox"
      aria-label={label}
      aria-autocomplete="list"
      aria-controls={listboxId}
      aria-expanded={disabled ? false : open}
      aria-activedescendant={!disabled && open && filtered[highlighted] ? `${instanceId}-${optionIdPart(filtered[highlighted].id)}` : undefined}
      autoComplete="off"
      placeholder={placeholder}
      value={query}
      type="text"
      disabled={disabled}
      onFocus={openOptions}
      onClick={() => openOptions()}
      onChange={(event) => { setQuery(event.target.value); setFilterActive(true); setOpen(true); setHighlighted(0); }}
      onKeyDown={handleKeyDown}
      onBlur={() => { window.setTimeout(() => setOpen(false), 0); }}
    />
    {!disabled && open && <div ref={menuRef} id={listboxId} className={`calculator-profile-menu calculator-dropdown--${menuPlacement}`} role="listbox" aria-label={`${label} saved profiles`}>
      {filtered.length ? filtered.map((option, index) => {
        const optionId = `${instanceId}-${optionIdPart(option.id)}`;
        const actionsOpen = openActionsId === option.id;
        return <div
          id={optionId}
          key={option.id}
          className={`calculator-profile-option${index === highlighted ? ' calculator-profile-option--highlighted' : ''}`}
          role="option"
          aria-label={option.name}
          aria-selected={index === highlighted}
          onMouseDown={(event) => { if (!(event.target instanceof HTMLButtonElement)) event.preventDefault(); }}
          onMouseEnter={() => setHighlighted(index)}
          onClick={() => choose(option)}
        >
          <div className="calculator-profile-option-content">
            <span className="calculator-profile-option-first-line"><span className="calculator-profile-option-name">{option.name}</span><span className="calculator-profile-option-stats">{option.detail?.stats}</span></span>
            {option.detail?.modifiers && <span className="calculator-profile-option-modifiers">{option.detail.modifiers}</span>}
          </div>
          {onRename && onDelete && <span className="calculator-profile-option-actions">
            <button
              ref={actionsOpen ? actionsTriggerRef : undefined}
              type="button"
              className="calculator-profile-actions-trigger"
              aria-label={`Actions for ${option.name}`}
              aria-haspopup="menu"
              aria-expanded={actionsOpen}
              onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
              onClick={(event) => { event.stopPropagation(); actionsTriggerRef.current = event.currentTarget; setOpenActionsId((current) => current === option.id ? null : option.id); }}
              onKeyDown={(event) => { if (event.key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); setOpenActionsId(option.id); } else if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
            >⋮</button>
            {actionsOpen && <div ref={actionsMenuRef} className="calculator-profile-actions-menu" role="menu" aria-label={`Actions for ${option.name}`} onClick={(event) => event.stopPropagation()} onKeyDown={handleActionsKeyDown}>
              <button type="button" role="menuitem" onClick={() => { closeActions(); onRename(option); }}>Rename</button>
              <button type="button" role="menuitem" onClick={() => { closeActions(); onDelete(option); }}>Delete</button>
            </div>}
          </span>}
        </div>;
      }) : <div className="calculator-profile-empty">No matching saved profiles</div>}
    </div>}
  </div>;
}
