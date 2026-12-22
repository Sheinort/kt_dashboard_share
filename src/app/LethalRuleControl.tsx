import { CalculatorValueCombobox } from './CalculatorValueCombobox';
import type { LethalThreshold } from './calculator-lethal-control';

type LethalRuleControlProps = {
  id: string;
  value: LethalThreshold;
  onChange: (value: LethalThreshold) => void;
};

/** A reusable, mode-free Lethal threshold control for the special-rule grid. */
export function LethalRuleControl({ id, value, onChange }: LethalRuleControlProps) {
  const cycleThreshold = () => onChange(value === 3 ? 6 : (value - 1) as LethalThreshold);
  return <div className={`calculator-state-button calculator-rule-control-tile calculator-rule-control-tile--large${value < 6 ? ' calculator-state-button--active' : ''}`} data-lethal-active={value < 6} data-tooltip={value < 6 ? `Lethal ${value}+: Critical hits on ${value} or higher.` : 'Lethal 6+: Normal critical threshold; no Lethal rule selected.'} onClick={(event) => {
      event.stopPropagation();
      // The editable threshold retains its dropdown and keyboard behavior.
      // Only the rule face cycles; choosing an option must not cycle twice.
      if (event.target instanceof Element && event.target.closest('.calculator-value-combobox')) return;
      cycleThreshold();
    }}>
    <div className="calculator-field calculator-compact-stat calculator-mode-stat calculator-lethal-stat">
      <button type="button" className="calculator-lethal-cycle" aria-label="Cycle Lethal threshold" data-tooltip="Cycle Lethal: 6+ → 5+ → 4+ → 3+ → 6+." onClick={(event) => { event.stopPropagation(); cycleThreshold(); }}>Lethal</button>
      <CalculatorValueCombobox id={id} label="Lethal threshold" inputAriaLabel="Lethal threshold" value={value} min={3} max={6} formatValue={(threshold) => `${threshold}+`} modifierStep="options" optionTabIndex={-1} className="calculator-lethal-threshold-combobox" onChange={(threshold) => onChange(threshold as LethalThreshold)} />
    </div>
  </div>;
}
