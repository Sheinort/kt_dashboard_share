/** Active fields and their open selectors must remain unobstructed by help. */
export function tooltipEntryElements(): HTMLElement[] {
  const focused = document.activeElement;
  const field = focused instanceof HTMLElement && focused.matches('input, textarea, select') ? focused.closest<HTMLElement>('.calculator-value-combobox, .calculator-profile-combobox') ?? focused : null;
  return [...(field ? [field] : []), ...document.querySelectorAll<HTMLElement>('[role="listbox"]')];
}
export function tooltipIsEditing(element: HTMLElement): boolean {
  return tooltipEntryElements().some(entry => entry.contains(element) || element.contains(entry));
}
export const tooltipEntryBounds = () => tooltipEntryElements().map(element => element.getBoundingClientRect());
