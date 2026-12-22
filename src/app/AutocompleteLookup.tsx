import { useEffect, useState } from 'react';
import type React from 'react';
import type { LookupValue } from '../domain/lookups';

export function AutocompleteLookup({ id, value, options, onChange, selectedLabel }: { id: string; value: string; options: LookupValue[]; onChange: (value: string) => void; selectedLabel?: string }) {
  const selected = options.find((option) => option.id === value);
  const displayValue = selected?.name ?? selectedLabel ?? '';
  const [query, setQuery] = useState(displayValue);
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);

  useEffect(() => { setQuery(displayValue); }, [value, options, selectedLabel]);

  const filtered = query.trim() ? options.filter((option) => option.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) : options;
  const choose = (option: LookupValue) => { setQuery(option.name); onChange(option.id); setOpen(false); setHighlighted(0); };
  const handleChange = (next: string) => {
    const direct = options.find((option) => option.id === next || option.name === next);
    if (direct) {
      setQuery(direct.name);
      onChange(direct.id);
      setOpen(false);
      setHighlighted(0);
      return;
    }
    setQuery(next);
    onChange('');
    setOpen(true);
    setHighlighted(0);
  };
  const handleBlur = () => { window.setTimeout(() => { const exact = options.find((option) => option.name.toLocaleLowerCase() === query.trim().toLocaleLowerCase()); if (exact) choose(exact); else { setQuery(displayValue); setOpen(false); } }, 0); };
  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (!open) { setOpen(true); return; }
      setHighlighted((current) => event.key === 'ArrowDown' ? Math.min(current + 1, Math.max(filtered.length - 1, 0)) : Math.max(current - 1, 0));
    } else if (event.key === 'Enter') {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        const option = filtered[highlighted] ?? filtered[0];
        if (option) choose(option);
      }
    } else if (event.key === 'Tab' && open) {
      const option = filtered[highlighted] ?? filtered[0];
      if (option) choose(option);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  return <div className="autocomplete-field"><input id={id} role="combobox" aria-autocomplete="list" aria-controls={`${id}-options`} aria-expanded={open} aria-activedescendant={open && filtered[highlighted] ? `${id}-option-${filtered[highlighted].id}` : undefined} autoComplete="off" data-tooltip={selectedLabel ? `${selectedLabel} (inactive historical value; retained until changed)` : undefined} value={query} onFocus={() => { setOpen(true); setHighlighted(0); }} onChange={(event) => handleChange(event.target.value)} onKeyDown={handleKeyDown} onBlur={handleBlur} aria-invalid={!value} />{open && <div id={`${id}-options`} className="autocomplete-menu" role="listbox">{filtered.length ? filtered.map((option, index) => <button id={`${id}-option-${option.id}`} className={`autocomplete-option${index === highlighted ? ' autocomplete-option--highlighted' : ''}`} type="button" role="option" aria-selected={index === highlighted} key={option.id} onMouseDown={(event) => { event.preventDefault(); choose(option); }}>{option.name}</button>) : <div className="autocomplete-empty">No matching options</div>}</div>}</div>;
}
