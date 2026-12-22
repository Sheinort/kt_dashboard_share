import { groupRuleRows, ruleTileSize, nextRuleInRow, type RuleTileSize } from './calculator-rule-grid';
import { deleteSection, setSectionEnabled } from '../domain/calculator/section-enabled';
import { resetCalculatorSection } from '../domain/calculator/section-reset';
import { nextSectionId } from '../domain/calculator/section-identity';
import { swapFightSides } from '../domain/calculator/fight-swap';
import { weaponDisplayName, originKey } from '../domain/calculator/profile-identity';
import type { ProfileOrigin } from '../domain/calculator/types';
import { MAX_ATTACK_USES, PROTECTION_RULE_IDS, PROTECTION_SEQUENCE_TOOLTIP, previousProtectionRules, protectionRuleId } from '../domain/calculator/attack-uses';
import { Fragment, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createDefaultReduceDamageRule, createDefaultShootTarget, DEFAULT_TARGET_DEFENCE } from '../domain/calculator/defaults';
import { UNSUPPORTED_REFERENCE_RULES } from '../domain/calculator/reference-adapter';
import { CALCULATOR_RULE_OPTIONS, rulesFor, type CalculatorRuleApplicability, type CalculatorRuleOption } from '../domain/calculator/rule-options';
import type { AccurateMode, CalculatorTab, CalculatorTarget, CalculatorWeapon, FightProfile, FightSection, FighterStrategy, PiercingMode, RetaliatorStrategy, RerollState, SelectedRule, ShootAttack, ShootAttacker, ShootTarget } from '../domain/calculator/types';
import { CalculatorProfileCombobox, type CalculatorProfileOption } from './CalculatorProfileCombobox';
import { calculatorTargetDetail, calculatorWeaponDetail, clonePresetRules } from './calculator-preset-formatting';
import { CalculatorToggleIcon, type CalculatorToggleIconName } from './CalculatorToggleIcon';

import { CalculatorValueCombobox } from './CalculatorValueCombobox';
import { LethalRuleControl } from './LethalRuleControl';
import { CalculatorRuleButtonFlow } from './CalculatorRuleButtonFlow';
import { isLegacyLethalRuleId, isLethalRuleId, lethalThresholdFromRules, rulesWithLethalThreshold } from './calculator-lethal-control';
import type { LethalThreshold } from './calculator-lethal-control';
import { useWheelStep } from './useWheelStep';
import { useClickOutside } from './useClickOutside';
import { useDropdownPlacement } from './useDropdownPlacement';
import { useTouchCalculator } from './useTouchCalculator';
import { MOBILE_KEYBOARD_DISMISSED } from './useMobileKeyboardDismiss';
import { useRulePresentation } from './settings/SettingsContext';

const formatNumberValue = (value: number) => String(value);
const formatSkillValue = (value: number) => `${value}+`;
const formatUseCount = (value: number) => `×${value}`;
const ProtectionHistoryContext = createContext<ReadonlyMap<string, ReadonlySet<string>>>(new Map());

function UseCountField({ id, value, onChange }: { id: string; value: number; onChange: (value: number) => void }) {
  return <div className="calculator-use-count" data-tooltip={PROTECTION_SEQUENCE_TOOLTIP}><CalculatorValueCombobox id={id} label="Attack uses" inputAriaLabel="Attack use count" value={value} min={1} max={MAX_ATTACK_USES} formatValue={formatUseCount} onChange={onChange} /></div>;
}

function CompactStat({ id, label, accessibleLabel, value, min, max, disabled = false, onChange }: { id: string; label: string; accessibleLabel: string; value: number; min: number; max: number; disabled?: boolean; onChange: (value: number) => void }) {
  return <div className={`calculator-field calculator-compact-stat${disabled ? ' calculator-compact-stat--disabled' : ''}`} tabIndex={disabled ? 0 : undefined} data-tooltip={disabled ? `${accessibleLabel}: Starting health is set in the first section.` : accessibleLabel}>
    <span>{label}</span>
    <CalculatorValueCombobox id={id} label={label} inputAriaLabel={accessibleLabel} value={value} min={min} max={max} disabled={disabled} compactStepper onChange={onChange} />
  </div>;
}

function SkillStat({ id, label, accessibleLabel, value, min, max, onChange }: { id: string; label: string; accessibleLabel: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return <div className="calculator-field calculator-compact-stat calculator-skill-stat" data-tooltip={accessibleLabel}>
    <span>{label}</span>
    <CalculatorValueCombobox id={id} label={label} inputAriaLabel={accessibleLabel} value={value} min={min} max={max} formatValue={formatSkillValue} compactStepper onChange={onChange} />
  </div>;
}

function DamageStat({ idPrefix, normalDamage, criticalDamage, onNormalDamageChange, onCriticalDamageChange }: { idPrefix: string; normalDamage: number; criticalDamage: number; onNormalDamageChange: (value: number) => void; onCriticalDamageChange: (value: number) => void }) {
  return <div className="calculator-compact-stat calculator-damage-stat" data-tooltip="Normal damage / Critical damage">
    <span>DMG</span>
    <span className="calculator-damage-control">
      <CalculatorValueCombobox id={`${idPrefix}-normal-damage`} label="Normal damage" inputAriaLabel="Normal damage" value={normalDamage} min={0} max={8} compactStepper onChange={onNormalDamageChange} />
      <span aria-hidden="true" className="calculator-damage-divider">
        <svg viewBox="0 0 8 14" focusable="false">
          <path d="M7 1 1 13" />
        </svg>
      </span>
      <CalculatorValueCombobox id={`${idPrefix}-critical-damage`} label="Critical damage" inputAriaLabel="Critical damage" value={criticalDamage} min={0} max={8} compactStepper onChange={onCriticalDamageChange} />
    </span>
  </div>;
}

function CompactStatRow({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`calculator-compact-stat-row${className ? ` ${className}` : ''}`}>{children}</div>;
}

function ToggleField({ id, label, checked, onChange, showLabel = false, icon, className = '' }: { id: string; label: string; checked: boolean; onChange: (checked: boolean) => void; showLabel?: boolean; icon?: CalculatorToggleIconName; className?: string }) {
  const ref = useRef<HTMLLabelElement>(null);
  useWheelStep(ref, () => onChange(!checked));
  const resolvedIcon: CalculatorToggleIconName = icon ?? (label === 'Obscured' ? 'obscured' : 'enabled');
  return <label ref={ref} className={`calculator-checkbox${showLabel ? ' calculator-checkbox--labeled' : ''}${className ? ` ${className}` : ''}`} data-tooltip={label}>
    <input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    <span className="calculator-toggle-visual" aria-hidden="true"><CalculatorToggleIcon name={resolvedIcon} /></span>
    <span className={showLabel ? '' : 'visually-hidden'}>{label}</span>{showLabel && <span className="calculator-switch-indicator" aria-hidden="true" />}
  </label>;
}

function StateButton({ id, label, checked, onChange, icon, className = '', unavailable = false }: { id: string; label: string; checked: boolean; onChange: (checked: boolean) => void; icon: CalculatorToggleIconName; className?: string; unavailable?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  useWheelStep(ref, () => onChange(!checked), unavailable && !checked);
  return <button ref={ref} id={id} type="button" disabled={unavailable && !checked} className={`calculator-state-button${checked ? ' calculator-state-button--active' : ''}${className ? ` ${className}` : ''}`} aria-pressed={checked} aria-label={label} data-tooltip={unavailable ? `${label}: Unavailable in the reference calculator. Clear to calculate.` : `${label}: ${checked ? 'Enabled' : 'Disabled'}`} onClick={() => onChange(!checked)}>
    <span className="calculator-toggle-visual" aria-hidden="true"><CalculatorToggleIcon name={icon} /></span>
    <span>{label}</span>
  </button>;
}

type ModeOption<T extends string> = { value: T; label: string; shortLabel?: string; tooltip?: string };

function CompactModeStat<T extends string>({ id, mode, options, accessibleLabel, tooltipLabel = accessibleLabel, value, min, max, onChange, onModeChange, formatValue = formatNumberValue, className = '' }: { id: string; mode: T; options: readonly ModeOption<T>[]; accessibleLabel: string; tooltipLabel?: string; value: number; min: number; max: number; onChange: (value: number) => void; onModeChange: (mode: T) => void; formatValue?: (value: number) => string; className?: string }) {
  const touchCalculator = useTouchCalculator();
  const selectedIndex = Math.max(options.findIndex((option) => option.value === mode), 0);
  const ref = useRef<HTMLButtonElement>(null);
  useWheelStep(ref, direction => { const next = options[(selectedIndex + direction + options.length) % options.length]; if (next) onModeChange(next.value); });
  const current = options[selectedIndex] ?? options[0];
  const next = options[selectedIndex === 0 ? 1 : 0] ?? options[0];
  if (!current || !next) return null;
  return <div className={`calculator-field calculator-compact-stat calculator-mode-stat calculator-toggle-field${className ? ` ${className}` : ''}`}>
    <button ref={ref} type="button" className="calculator-toggle-field-label" aria-label={current.label} aria-pressed={selectedIndex === 1} data-tooltip={current.tooltip ?? tooltipLabel} onMouseDown={(event) => event.preventDefault()} onClick={() => onModeChange(next.value)}>{current.label}</button>
    <CalculatorValueCombobox id={id} label={current.label} inputAriaLabel={accessibleLabel} value={value} min={min} max={max} formatValue={formatValue} compactStepper={touchCalculator} onChange={onChange} />
  </div>;
}

const MODE_OPTIONS: readonly ModeOption<PiercingMode>[] = [
  { value: 'piercing', label: 'Piercing', tooltip: 'Piercing' },
  { value: 'piercingCrits', label: 'Pierce-Crit', tooltip: 'Piercing Crit' },
];
const ACCURATE_OPTIONS: readonly ModeOption<AccurateMode>[] = [{ value: 'accurate', label: 'Accurate', tooltip: 'Accurate' }, { value: 'criticalAccurate', label: 'Acc-Crit', tooltip: 'Accurate Crit' }];
const RETAINED_SAVE_OPTIONS: readonly ModeOption<'normal' | 'critical'>[] = [{ value: 'normal', label: 'Cover', tooltip: 'Cover' }, { value: 'critical', label: 'Cov-Crit', tooltip: 'Cover Crit' }];

function ReduceDamageStat({ id, rule, onChange }: { id: string; rule: SelectedRule; onChange: (rule: SelectedRule) => void }) {
  const touchCalculator = useTouchCalculator();
  const mode = rule.mode ?? 'all';
  const modes = ['none', 'all', 'normal'] as const;
  const ref = useRef<HTMLButtonElement>(null);
  useWheelStep(ref, direction => onChange({ ...rule, mode: modes[(modes.indexOf(mode) + direction + modes.length) % modes.length] }));
  const label = mode === 'none' ? 'Reduce-Off' : mode === 'normal' ? 'Reduce-Norm' : 'Reduce-All';
  const setParameter = (key: string, value: number) => onChange({ ...rule, parameters: { ...rule.parameters, [key]: value } });
  return <div id={id} className={`calculator-field calculator-compact-stat calculator-mode-stat calculator-rule-mode-stat calculator-rule-mode-stat--${mode}`} data-tooltip="Reduce qualifying base damage by 1 before halving. ⟲ means automatic; a roll value requires that result or higher. Mortal Wounds are unaffected.">
    <button ref={ref} type="button" className="calculator-toggle-field-label" aria-label="Damage reduction mode" data-tooltip={`Damage reduction: ${mode}. Click or scroll to cycle Off, All, Normal.`} onClick={() => onChange({ ...rule, mode: modes[(modes.indexOf(mode) + 1) % modes.length] })}>{label}</button>
    <CalculatorValueCombobox id={`${id}-roll`} label="Reduction roll" inputAriaLabel="Reduce damage roll" value={rule.parameters?.roll ?? 0} min={2} max={6} specialOptions={[{ value: 0, label: 'Automatic' }]} modifierStep="options" formatValue={formatSkillValue} className={`calculator-reduction-roll-control${(rule.parameters?.roll ?? 0) === 0 ? ' calculator-reduction-roll-control--automatic' : ''}`} onChange={value => setParameter('roll', value)} />
    <CalculatorValueCombobox id={`${id}-threshold`} label="Base damage threshold" inputAriaLabel="Reduce damage threshold" value={rule.parameters?.threshold ?? 3} min={2} max={4} formatValue={value => `${value}↑`} compactStepper={touchCalculator} onChange={value => setParameter('threshold', value)} />
  </div>;
}

function RerollMultiSelect({ id, accessibleLabel, value, onChange }: { id: string; accessibleLabel: string; value: RerollState; onChange: (value: RerollState) => void }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const touchCalculator = useTouchCalculator();
  const menuPlacement = useDropdownPlacement(open, containerRef, menuRef, undefined, 240, touchCalculator);
  const selected = [value.basic > 0 ? `Reroll ×${value.basic}` : '', value.balanced ? 'Balanced' : '', value.ceaseless ? 'Ceaseless' : '', value.relentless ? 'Relentless' : '', value.critFishRelentless ? 'Crit Fish Relentless' : ''].filter(Boolean);
  const summary = selected.length ? selected.join(', ') : 'Select rerolls…';
  const toggle = (key: 'balanced' | 'ceaseless' | 'relentless' | 'critFishRelentless') => onChange({ ...value, [key]: !value[key] });
  useClickOutside(containerRef, open, () => setOpen(false));
  return <div ref={containerRef} className="calculator-reroll-select">
    <button id={id} type="button" className="calculator-reroll-trigger" aria-label={accessibleLabel} data-tooltip={summary} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((current) => !current)}>{summary}</button>
    {open && <div ref={menuRef} className={`calculator-reroll-menu calculator-dropdown--${menuPlacement}`} role="listbox" aria-label="Reroll options" aria-multiselectable="true">
      <button type="button" role="option" aria-selected={value.balanced} onClick={() => toggle('balanced')}>Balanced</button>
      <button type="button" role="option" aria-selected={value.ceaseless} onClick={() => toggle('ceaseless')}>Ceaseless</button>
      <button type="button" role="option" aria-selected={value.relentless} onClick={() => toggle('relentless')}>Relentless</button>
      <button type="button" role="option" aria-selected={value.critFishRelentless ?? false} data-tooltip="Crit Fish Relentless: Reroll every rolled die that is not a critical, including normal hits. Each die can be rerolled only once; this takes precedence over other reroll rules. Retained automatic results are kept." onClick={() => toggle('critFishRelentless')}>Crit Fish Relentless</button>
      <div className="calculator-reroll-repeat" role="option" aria-selected={value.basic > 0}><button type="button" disabled={value.basic >= 36} onClick={() => onChange({ ...value, basic: Math.min(36, value.basic + 1) })}>Reroll</button><span>{value.basic > 0 ? `×${value.basic}` : ''}</span>{value.basic > 0 && <button type="button" aria-label="Remove one Reroll" onClick={() => onChange({ ...value, basic: value.basic - 1 })}>−</button>}</div>
      <button type="button" className="calculator-reroll-clear" onClick={() => onChange({ balanced: false, ceaseless: false, relentless: false, critFishRelentless: false, basic: 0 })}>Clear</button>
    </div>}
  </div>;
}

function RerollFields({ idPrefix, label, value, onChange }: { idPrefix: string; label: string; value: RerollState; onChange: (value: RerollState) => void }) {
  return <div className="calculator-setting calculator-reroll-field"><RerollMultiSelect id={`${idPrefix}-rerolls`} accessibleLabel={label} value={value} onChange={onChange} /></div>;
}

const LETHAL_CONTROL_ID = 'lethalThreshold';
const LETHAL_CONTROL_DEFINITION: CalculatorRuleOption = { id: LETHAL_CONTROL_ID, name: 'Lethal threshold', applicability: 'shootAttacker', approved: true };

const SHORT_RULE_LABELS: Readonly<Record<string, string>> = {
  halveFirstReceivedDamage: 'Halve First Damage',
  ignoreFirstNormalDamage: 'Ignore First Normal',
  ignoreAnyDamage: 'Ignore One Damage',
  saveParry: 'Save Parry',
};

function RuleStateButton({ id, name, label, checked, repeated = false, tooltip, size, onChange }: { id: string; name: string; label: string; checked: boolean; repeated?: boolean; tooltip: string; size: RuleTileSize; onChange: (checked: boolean) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useWheelStep(ref, () => onChange(!checked));
  return <button ref={ref} id={id} type="button" className={`calculator-state-button calculator-rule-state-button calculator-rule-state-button--${size}${checked ? ' calculator-state-button--active' : ''}${repeated ? ' calculator-protection-repeat' : ''}`} aria-pressed={checked} aria-label={name} data-tooltip={tooltip} onClick={() => onChange(!checked)}><span>{label}</span></button>;
}

function RuleFields({ idPrefix, applicability, value, onChange, hiddenRuleIds = [] }: { idPrefix: string; applicability: CalculatorRuleApplicability; value: ShootAttack['attacker']['rules']; onChange: (value: ShootAttack['attacker']['rules']) => void; hiddenRuleIds?: string[] }) {
  const definitions = rulesFor(applicability);
  const previous = useContext(ProtectionHistoryContext).get(idPrefix);
  const presentation = useRulePresentation();
  const buttonsPresentation = presentation === 'buttons';
  const ruleTooltip = (id: string, name: string) => {
    const repeated = PROTECTION_RULE_IDS.has(id) && previous?.has(protectionRuleId(id)) === true;
    if (id === 'guidance') return `${name}: After all rerolls, turn one miss into a normal hit if any remain; otherwise turn one normal hit into a critical hit. Guidance runs before other post-roll weapon rules. Obscured prevents it from creating a critical hit.`;
    if (id === 'punishing') return `${name}: After rerolls, if a critical exists before Severe, convert one failed attack die into a normal hit.`;
    if (id === 'severe') return `${name}: After Punishing, turn one normal success into a critical when no critical success exists. The new critical cannot activate Punishing.`;
    if (id === 'puritySeals') return `${name}: After rerolls, if at least two failures remain, discard one and turn another into a normal hit. Applies once per attack after Punishing and before Rending/Severe.`;
    if (id === 'sanctifiersBlaze') return `${name}: Once across the whole shooting sequence, deal D3 additional damage after an attack whose critical hit dealt damage. Saved, ignored, or zero-damage critical hits do not consume it. Repeated uses share this effect.`;

    let description = name;
    if (id === 'halveFirstReceivedDamage') description = applicability === 'fightProfile'
      ? `${name}: Halve the first non-Mortal-Wounds damage instance received across the fight sequence. Damage is rounded up; the effect is consumed only by damage not ignored by Ignore First Normal Damage.`
      : `${name}: Halve the first non-Mortal-Wounds damage instance received across the shooting sequence. Damage is rounded up; the effect is consumed only by damage not ignored by Ignore First Normal Damage.`;
    else if (id === 'ignoreFirstNormalDamage') description = applicability === 'fightProfile'
      ? `${name}: Ignore the first normal strike damage instance received across the fight sequence. It does not consume Halve First Received Damage when it ignores a normal strike.`
      : `${name}: Ignore the first unblocked normal shooting damage instance across the sequence. It does not consume Halve First Received Damage when it ignores a normal instance.`;
    else if (id === 'ignoreAnyDamage') description = applicability === 'fightProfile'
      ? `${name}: Ignore one normal or critical damage instance. The ignore is independent of the normal-only ignore, leaves halving available, and an unused ignore carries forward through the fight sequence.`
      : `${name}: Ignore one normal or critical damage instance. The ignore is independent of the normal-only ignore, leaves halving available, and does not prevent Devastating.`;
    else if (id === 'ignoreFirstCriticalDamage') description = `${name}: Ignore one critical damage instance. The ignore is independent of the normal-only ignore and leaves halving available.`;

    if (!PROTECTION_RULE_IDS.has(id)) return description;
    return `${description} ${repeated ? '↻ Already selected in an earlier enabled attack. ' : ''}${PROTECTION_SEQUENCE_TOOLTIP}`;
  };
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const touchCalculator = useTouchCalculator();
  const menuPlacement = useDropdownPlacement(open, containerRef, menuRef, '.calculator-rule-options', 480, touchCalculator);
  const selected = new Set(value.map((rule) => rule.id));
  const selectableDefinitions = definitions.filter((definition) => {
    if (hiddenRuleIds.includes(definition.id) || isLegacyLethalRuleId(definition.id)) return false;
    if (buttonsPresentation && UNSUPPORTED_REFERENCE_RULES.has(definition.id)) return false;
    // A saved unavailable rule is reported in the recovery row below, not offered as a normal toggle.
    return !(selected.has(definition.id) && UNSUPPORTED_REFERENCE_RULES.has(definition.id));
  });
  const searchTerm = query.trim().toLocaleLowerCase();
  const filteredRules = useMemo(() => selectableDefinitions.filter((definition) => !searchTerm || definition.name.toLocaleLowerCase().includes(searchTerm)), [searchTerm, selectableDefinitions]);
  const supportsLethalControl = applicability !== 'shootTarget' && definitions.some((definition) => isLegacyLethalRuleId(definition.id));
  const showLethalControl = supportsLethalControl && (buttonsPresentation || !searchTerm || ['lethal', 'lethal threshold', 'threshold', 'lethal 3+', 'lethal 4+', 'lethal 5+', 'lethal 6+', '3+', '4+', '5+', '6+'].some((term) => term.includes(searchTerm)));
  const renderedRules = buttonsPresentation ? selectableDefinitions : filteredRules;
  const ruleGroups = groupRuleRows(showLethalControl ? [...renderedRules, LETHAL_CONTROL_DEFINITION] : renderedRules, UNSUPPORTED_REFERENCE_RULES);
  const ruleRows = ruleGroups.flatMap(group => group.rows).map(row => row.filter((rule) => rule.id !== LETHAL_CONTROL_ID)).filter(row => row.length > 0);
  const filteredDefinitions = ruleRows.flat();
  const lethalThreshold = lethalThresholdFromRules(value);
  const selectedSummaries: { key: string; name: string; ruleId: string }[] = [];
  let includedLethalSummary = false;
  for (const rule of value) {
    if (hiddenRuleIds.includes(rule.id)) continue;
    if (isLethalRuleId(rule.id)) {
      const rawThreshold = rule.id === 'lethal' ? rule.parameters?.threshold : undefined;
      const savedThreshold = rawThreshold !== undefined && (rawThreshold < 3 || rawThreshold > 6) ? rawThreshold : lethalThreshold;
      if (!includedLethalSummary) selectedSummaries.push({ key: 'lethal-threshold', name: `Lethal ${savedThreshold}+`, ruleId: 'lethalThreshold' });
      includedLethalSummary = true;
      continue;
    }
    const definition = CALCULATOR_RULE_OPTIONS.find((candidate) => candidate.id === rule.id);
    if (!definition) {
      selectedSummaries.push({ key: rule.id, name: rule.id, ruleId: rule.id });
      continue;
    }
    const parameterValue = definition.parameter ? rule.parameters?.[definition.parameter.key] ?? definition.parameter.defaultValue : undefined;
    selectedSummaries.push({ key: rule.id, name: parameterValue === undefined ? definition.name : `${definition.name} ${parameterValue}+`, ruleId: rule.id });
  }
  const selectedNames = selectedSummaries.map((summaryItem) => `${previous?.has(protectionRuleId(summaryItem.ruleId)) ? "↻ " : ""}${summaryItem.name}`);
  const summary = selectedNames.length ? selectedNames.join(', ') : 'Select special rules…';
  const recoveryRules = value.flatMap((rule) => {
    if (hiddenRuleIds.includes(rule.id)) return [];
    if (isLethalRuleId(rule.id)) {
      const threshold = rule.id === 'lethal' ? rule.parameters?.threshold ?? 6 : lethalThresholdFromRules([rule]);
      const name = `Lethal ${threshold}+`;
      if (!supportsLethalControl) return [{ id: rule.id, name, reason: `Not available for ${applicability}` }];
      if (isLegacyLethalRuleId(rule.id)) return [];
      return threshold >= 3 && threshold <= 6 ? [] : [{ id: rule.id, name, reason: 'Saved Lethal threshold is outside the selectable 3+–6+ range' }];
    }
    const applicable = definitions.find((definition) => definition.id === rule.id);
    if (applicable && !UNSUPPORTED_REFERENCE_RULES.has(rule.id)) return [];
    const known = CALCULATOR_RULE_OPTIONS.find((definition) => definition.id === rule.id);
    const reason = UNSUPPORTED_REFERENCE_RULES.has(rule.id)
      ? 'Unavailable in the reference calculator'
      : known ? `Not available for ${applicability}` : 'Unknown saved rule';
    return [{ id: rule.id, name: known?.name ?? rule.id, reason }];
  });
  useClickOutside(containerRef, open && !buttonsPresentation, () => setOpen(false));
  useEffect(() => {
    setOpen(false);
    setQuery('');
    setHighlightedIndex(0);
  }, [presentation]);
  useEffect(() => {
    if (open && !buttonsPresentation && !touchCalculator) searchRef.current?.focus();
  }, [open, buttonsPresentation, touchCalculator]);
  useEffect(() => {
    if (!open) return;
    const search = searchRef.current;
    const dismiss = () => { setOpen(false); setQuery(''); setHighlightedIndex(0); };
    search?.addEventListener(MOBILE_KEYBOARD_DISMISSED, dismiss);
    return () => search?.removeEventListener(MOBILE_KEYBOARD_DISMISSED, dismiss);
  }, [open]);
  useEffect(() => {
    setHighlightedIndex((current) => Math.min(current, Math.max(filteredDefinitions.length - 1, 0)));
  }, [filteredDefinitions.length]);

  useEffect(() => {
    if (!open || buttonsPresentation || (touchCalculator && document.activeElement !== searchRef.current)) return;
    const option = menuRef.current?.querySelector<HTMLElement>(`[id="${idPrefix}-rule-${filteredDefinitions[highlightedIndex]?.id}"]`);
    const scroller = menuRef.current?.querySelector<HTMLElement>('.calculator-rule-options');
    if (!option || !scroller) return;
    const rect = option.getBoundingClientRect(), bounds = scroller.getBoundingClientRect();
    if (rect.top < bounds.top) scroller.scrollTop -= bounds.top - rect.top;
    else if (rect.bottom > bounds.bottom) scroller.scrollTop += rect.bottom - bounds.bottom;
  }, [open, highlightedIndex, query, buttonsPresentation, touchCalculator]);

  const toggleRule = (definition: (typeof definitions)[number]) => {
    if (selected.has(definition.id)) {
      onChange(value.filter((rule) => rule.id !== definition.id));
      return;
    }
    if (UNSUPPORTED_REFERENCE_RULES.has(definition.id)) return;
    const nextRule: SelectedRule = { id: definition.id, parameters: definition.parameter ? { [definition.parameter.key]: definition.parameter.defaultValue } : undefined };
    if (definition.id === 'reduceDamage') nextRule.mode = 'all';
    onChange([...value, nextRule]);
  };

  const close = () => {
    setOpen(false);
    setQuery('');
    setHighlightedIndex(0);
  };
  const selectHighlighted = () => {
    const definition = filteredDefinitions[highlightedIndex] ?? filteredDefinitions[0];
    if (definition) toggleRule(definition);
  };
  const renderLethalControl = () => <LethalRuleControl id={`${idPrefix}-lethal-threshold`} value={lethalThreshold} onChange={(threshold: LethalThreshold) => onChange(rulesWithLethalThreshold(value, threshold))} />;
  const removeRecoveryRule = (id: string) => onChange(value.filter((rule) => rule.id !== id));

  return <div className={`calculator-rules calculator-rules--${presentation}`} data-rule-presentation={presentation}>
    {buttonsPresentation ? <CalculatorRuleButtonFlow>
      {ruleGroups.map(group => <div className={`calculator-rule-group${group.category === 'Special' ? ' calculator-rule-group--special' : ''}`} role="group" aria-label={`${group.category} rules`} key={group.category}>
        {group.rows.map((row, rowIndex) => <div className="calculator-rule-row" key={rowIndex}>{row.map(definition => {
          if (definition.id === LETHAL_CONTROL_ID) return <LethalRuleControl key={definition.id} id={`${idPrefix}-lethal-threshold`} value={lethalThreshold} onChange={(threshold: LethalThreshold) => onChange(rulesWithLethalThreshold(value, threshold))} />;
          const ruleDefinition = definitions.find((candidate) => candidate.id === definition.id);
          if (!ruleDefinition) return null;
          const repeated = PROTECTION_RULE_IDS.has(definition.id) && previous?.has(protectionRuleId(definition.id)) === true;
          return <RuleStateButton key={definition.id} id={`${idPrefix}-rule-${definition.id}`} name={definition.name} label={SHORT_RULE_LABELS[definition.id] ?? definition.name} checked={selected.has(definition.id)} repeated={repeated} size={ruleTileSize(definition.id)} tooltip={ruleTooltip(definition.id, definition.name)} onChange={() => toggleRule(ruleDefinition)} />;
        })}</div>)}
      </div>)}
    </CalculatorRuleButtonFlow> : <div ref={containerRef} className="calculator-reroll-select calculator-rule-select">
      <button id={`${idPrefix}-rules`} type="button" className="calculator-reroll-trigger calculator-rule-trigger" aria-label="Add a rule" data-tooltip={value.some(rule => PROTECTION_RULE_IDS.has(rule.id)) ? `${summary}. ${PROTECTION_SEQUENCE_TOOLTIP}` : summary} aria-haspopup="listbox" aria-expanded={open} onClick={() => { setOpen((current) => !current); setQuery(''); setHighlightedIndex(0); }}><span className="calculator-rule-summary">{selectedSummaries.length ? selectedSummaries.map((item, index) => <span key={item.key} className={previous?.has(protectionRuleId(item.ruleId)) ? "calculator-protection-repeat" : undefined} data-tooltip={ruleTooltip(item.ruleId, selectedNames[index] ?? item.name)}>{index > 0 ? ", " : ""}{selectedNames[index] ?? item.name}</span>) : summary}</span><svg className="calculator-rule-chevron" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg></button>
      {open && <div ref={menuRef} className={`calculator-reroll-menu calculator-rule-menu calculator-dropdown--${menuPlacement}`} role="listbox" aria-label="Special rules options" aria-multiselectable="true" onKeyDown={(event) => {
        if (event.target === searchRef.current) return;
        if (event.key === 'Escape') close();
        else if (event.key === 'Tab') window.setTimeout(() => { if (!menuRef.current?.contains(document.activeElement)) close(); }, 0);
      }}>
        <div className="calculator-rule-search-field"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="6" /><path d="m13 13 4 4" /></svg><input ref={searchRef} className="calculator-rule-search" type="search" value={query} placeholder="Search special rules" aria-label="Search special rules" aria-autocomplete="list" aria-controls={`${idPrefix}-rules-options`} aria-activedescendant={filteredDefinitions[highlightedIndex] ? `${idPrefix}-rule-${filteredDefinitions[highlightedIndex].id}` : undefined} onChange={(event) => { setQuery(event.target.value); setHighlightedIndex(0); }} onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setHighlightedIndex((current) => {
              const currentRule = filteredDefinitions[current];
              if (!currentRule) return 0;
              const center = (id: string) => {
                const rect = menuRef.current?.querySelector<HTMLElement>(`[id="${idPrefix}-rule-${id}"]`)?.getBoundingClientRect();
                return rect ? rect.left + rect.width / 2 : 0;
              };
              const next = nextRuleInRow(ruleRows, currentRule.id, event.key === 'ArrowDown' ? 1 : -1, center);
              return filteredDefinitions.findIndex(rule => rule.id === next);
            });
          } else if (event.key === 'Enter' || event.key === 'Tab') {
            if (filteredDefinitions.length) selectHighlighted();
            if (event.key === 'Enter') event.preventDefault();
            else window.setTimeout(() => { if (!menuRef.current?.contains(document.activeElement)) close(); }, 0);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            close();
          }
        }} /></div>
        <div id={`${idPrefix}-rules-options`} className="calculator-rule-options">
          {ruleGroups.map(group => <div className={`calculator-rule-group${group.category === 'Special' ? ' calculator-rule-group--special' : ''}`} role="group" aria-label={`${group.category} rules`} key={group.category}>
            <div className="calculator-rule-group-label" aria-hidden="true"><span>{group.category}</span>{group.category === 'Special' && group.rows.flat().every(rule => UNSUPPORTED_REFERENCE_RULES.has(rule.id)) && <span className="calculator-rule-unavailable"><svg viewBox="0 0 16 16"><rect x="3" y="7" width="10" height="7" rx="1" /><path d="M5 7V4a3 3 0 0 1 6 0v3M8 10v1" /></svg>Unavailable</span>}</div>
            {group.rows.map((row, rowIndex) => <div className="calculator-rule-row" key={rowIndex}>{row.map(definition => {
              if (definition.id === LETHAL_CONTROL_ID) return <Fragment key={definition.id}>{renderLethalControl()}</Fragment>;
              const index = filteredDefinitions.indexOf(definition);
              return <button key={definition.id} id={`${idPrefix}-rule-${definition.id}`} type="button" role="option" tabIndex={-1} aria-selected={selected.has(definition.id)} className={[`calculator-rule-tile calculator-rule-tile--${ruleTileSize(definition.id)}`, index === highlightedIndex ? 'calculator-rule-option--highlighted' : '', previous?.has(protectionRuleId(definition.id)) ? 'calculator-protection-repeat' : ''].filter(Boolean).join(' ')} onMouseEnter={() => setHighlightedIndex(index)} onMouseLeave={() => setHighlightedIndex(-1)} onMouseDown={(event) => event.preventDefault()} onClick={() => toggleRule(definition)} disabled={UNSUPPORTED_REFERENCE_RULES.has(definition.id)} data-tooltip={UNSUPPORTED_REFERENCE_RULES.has(definition.id) ? 'Unavailable in the reference calculator.' : ruleTooltip(definition.id, definition.name)}>{previous?.has(protectionRuleId(definition.id)) && <span aria-hidden="true">↻ </span>}{definition.name}{UNSUPPORTED_REFERENCE_RULES.has(definition.id) && <span className="calculator-rule-unavailable-mark" aria-hidden="true"><svg viewBox="0 0 16 16"><rect x="3" y="7" width="10" height="7" rx="1" /><path d="M5 7V4a3 3 0 0 1 6 0v3" /></svg></span>}</button>;
            })}</div>)}
          </div>)}
          {!filteredDefinitions.length && !showLethalControl && <div className="calculator-value-empty">No matching rules</div>}
        </div>
      </div>}
    </div>}
    {recoveryRules.map((rule, index) => <div className="calculator-rule-recovery" role="alert" key={`${rule.id}-${index}`}>
      <span>{rule.reason}: {rule.name}. Remove this saved selection to calculate.</span>
      <button type="button" aria-label={`Remove unavailable rule ${rule.name}`} data-tooltip={`Remove saved rule ${rule.name}`} onClick={() => removeRecoveryRule(rule.id)}>Remove</button>
    </div>)}
    {value.map((rule) => {
      const definition = definitions.find((candidate) => candidate.id === rule.id);
      const parameter = definition?.parameter;
      if (!parameter || hiddenRuleIds.includes(rule.id)) return null;
      const parameterValue = rule.parameters?.[parameter.key] ?? parameter.defaultValue;
      return <CalculatorValueCombobox key={`${rule.id}-${parameter.key}`} id={`${idPrefix}-${rule.id}-${parameter.key}`} label={parameter.label} inputAriaLabel={parameter.label} value={parameterValue} min={parameter.min} max={parameter.max} formatValue={(value) => `${value}+`} modifierStep="options" onChange={(next) => onChange(value.map((candidate) => candidate.id === rule.id ? { ...candidate, parameters: { ...candidate.parameters, [parameter.key]: next } } : candidate))} />;
    })}
  </div>;
}

function ProfileTitle({ title, titleId }: { title: string; titleId: string }) {
  return <div className="calculator-profile-title"><h4 id={titleId}>{title}</h4></div>;
}

const cloneRules = (rules: ShootAttack['attacker']['rules']) => clonePresetRules(rules);
type SaveProfileCallback<T> = (name: string, profile: T, operativeHealth?: number) => boolean | Promise<boolean>;

function cloneShootAttacker(profile: ShootAttacker, name: string): ShootAttacker {
  return { ...profile, weaponName: name, rerolls: { ...profile.rerolls }, rules: cloneRules(profile.rules) };
}

function cloneShootTarget(profile: ShootTarget, name: string): ShootTarget {
  return { ...createDefaultShootTarget(), ...profile, targetName: name, defence: DEFAULT_TARGET_DEFENCE, obscured: false, rerolls: { ...profile.rerolls }, rules: cloneRules(profile.rules) };
}

function cloneFightProfile(profile: FightProfile, name: string): FightProfile {
  return { ...profile, weaponName: name, rerolls: { ...profile.rerolls }, rules: cloneRules(profile.rules) };
}

function weaponOptions(weapons: CalculatorWeapon[], mode: 'shoot' | 'fight'): CalculatorProfileOption<CalculatorWeapon>[] {
  return weapons.filter((weapon) => weapon.mode === mode).map((weapon) => ({ id: weapon.id, name: weapon.name, value: weapon, detail: calculatorWeaponDetail(weapon) }));
}

type ShootAttackFieldsProps = { origin?: ProfileOrigin; attack: ShootAttack; index: number; targetHealth: number; weapons: CalculatorWeapon[]; targets: CalculatorTarget[]; onTargetHealthChange: (value: number) => void; onTargetProfileSelect: (target: CalculatorTarget) => void; onRenameWeapon?: (option: CalculatorProfileOption<CalculatorWeapon>) => void; onDeleteWeapon?: (option: CalculatorProfileOption<CalculatorWeapon>) => void; onRenameTarget?: (option: CalculatorProfileOption<CalculatorTarget>) => void; onDeleteTarget?: (option: CalculatorProfileOption<CalculatorTarget>) => void; onChange: (update: (current: ShootAttack) => ShootAttack) => void; firstSectionHeader?: ReactNode; onReset: () => void; onDuplicate: () => void; onDelete: () => void; onToggle: (enabled: boolean) => void; canDelete: boolean; canToggle: boolean };

function ShootAttackFields({ origin, attack, index, targetHealth, weapons, targets, onTargetHealthChange, onTargetProfileSelect, onRenameWeapon, onDeleteWeapon, onRenameTarget, onDeleteTarget, onChange, firstSectionHeader, onReset, onDuplicate, onDelete, onToggle, canDelete, canToggle }: ShootAttackFieldsProps) {
  const [retainedSaveMode, setRetainedSaveMode] = useState<'normal' | 'critical'>(() => attack.target.retainedCriticalSaves > 0 && attack.target.retainedNormalSaves === 0 ? 'critical' : 'normal');
  const updateAttacker = (update: Partial<ShootAttacker>) => onChange((current) => ({ ...current, attacker: { ...current.attacker, ...update } }));
  const updateTarget = (update: Partial<ShootTarget>) => onChange((current) => {
    const target = { ...current.target, ...update };
    if (update.retainedNormalSaves !== undefined) target.retainedCriticalSaves = 0;
    else if (update.retainedCriticalSaves !== undefined) target.retainedNormalSaves = 0;
    return { ...current, target };
  });
  useEffect(() => {
    if (attack.target.retainedCriticalSaves > 0 && attack.target.retainedNormalSaves === 0) setRetainedSaveMode('critical');
    else if (attack.target.retainedNormalSaves > 0 && attack.target.retainedCriticalSaves === 0) setRetainedSaveMode('normal');
  }, [attack.target.retainedCriticalSaves, attack.target.retainedNormalSaves]);
  const prefix = `shoot-attack-${index + 1}`;
  const weaponChoices = weaponOptions(weapons, 'shoot');
  const targetChoices: CalculatorProfileOption<CalculatorTarget>[] = targets.map((target) => ({ id: target.id, name: target.name, value: target, detail: calculatorTargetDetail(target) }));
  const retainedValue = retainedSaveMode === 'normal' ? attack.target.retainedNormalSaves : attack.target.retainedCriticalSaves;
  const ignorePiercing = attack.target.rules.some((rule) => rule.id === 'ignorePiercing');
  const setIgnorePiercing = (checked: boolean) => updateTarget({ rules: checked ? [...attack.target.rules, { id: 'ignorePiercing' }] : attack.target.rules.filter((rule) => rule.id !== 'ignorePiercing') });
  const reduceDamageRule = attack.target.rules.find((rule) => rule.id === 'reduceDamage') ?? createDefaultReduceDamageRule();
  const setReduceDamageRule = (rule: SelectedRule) => updateTarget({ rules: attack.target.rules.some((candidate) => candidate.id === 'reduceDamage') ? attack.target.rules.map((candidate) => candidate.id === 'reduceDamage' ? rule : candidate) : [...attack.target.rules, rule] });
  return <section className={`calculator-sequence-section calculator-shoot-section${attack.enabled ? '' : ' calculator-card--disabled'}`}>
    <div className="calculator-card-heading"><div className="calculator-card-title">{index === 0 && firstSectionHeader ? firstSectionHeader : <h3>Attack {index + 1}</h3>}{canToggle && <ToggleField id={`${prefix}-enabled`} label="Enabled" checked={attack.enabled} onChange={onToggle} className="calculator-section-enabled" />}</div><div className="calculator-section-actions"><UseCountField id={`${prefix}-use-count`} value={attack.useCount} onChange={(useCount) => onChange(current => ({ ...current, useCount }))} /><button type="button" className="calculator-reset-section" aria-label={`Reset ${prefix.startsWith('shoot') ? 'attack' : 'fight'} ${index + 1}`} data-tooltip="Reset this section’s local inputs; preserve shared health and defence settings." onClick={onReset}><CalculatorToggleIcon name="reset" /><span>Reset</span></button><button type="button" onClick={onDuplicate}><CalculatorToggleIcon name="duplicate" /><span>Duplicate</span></button><button type="button" className="calculator-delete-section" disabled={!canDelete} onClick={onDelete}><CalculatorToggleIcon name="delete" /><span className="visually-hidden">Delete</span></button></div></div>
    <div className="calculator-form-columns calculator-profile-columns calculator-shoot-columns">
      <fieldset className="calculator-profile-panel calculator-shooter-profile-panel" aria-labelledby={`${prefix}-shooter-title`}>
        <ProfileTitle title="Shooter" titleId={`${prefix}-shooter-title`} />
        <div className="calculator-profile-search-row calculator-profile-search-row--full-width"><CalculatorProfileCombobox id={`${prefix}-weapon`} label={`${prefix} shooter weapon`} selectedName={weaponDisplayName(attack.attacker, origin)} options={weaponChoices} onSelect={(option) => updateAttacker(cloneShootAttacker(option.value.profile as ShootAttacker, option.name))} onRename={onRenameWeapon} onDelete={onDeleteWeapon} /></div>
        <CompactStatRow className="calculator-profile-row calculator-primary-stat-row calculator-shooter-primary-row">
          <CompactStat id={`${prefix}-attack`} label="A" accessibleLabel="Attack dice" value={attack.attacker.attack} min={1} max={6} onChange={(attackValue) => updateAttacker({ attack: attackValue })} />
          <SkillStat id={`${prefix}-hit`} label="WS" accessibleLabel="Weapon skill" value={attack.attacker.hit} min={2} max={6} onChange={(hit) => updateAttacker({ hit })} />
          <DamageStat idPrefix={prefix} normalDamage={attack.attacker.normalDamage} criticalDamage={attack.attacker.criticalDamage} onNormalDamageChange={(normalDamage) => updateAttacker({ normalDamage })} onCriticalDamageChange={(criticalDamage) => updateAttacker({ criticalDamage })} />
          <CompactStat id={`${prefix}-mortal-wounds`} label="MW" accessibleLabel="Mortal wounds" value={attack.attacker.mortalWounds} min={0} max={6} onChange={(mortalWounds) => updateAttacker({ mortalWounds })} />
        </CompactStatRow>
        <CompactStatRow className="calculator-profile-row calculator-shooter-mode-row">
          <CompactModeStat id={`${prefix}-piercing`} mode={attack.attacker.piercingMode} options={MODE_OPTIONS} accessibleLabel="Piercing" value={attack.attacker.piercing} min={0} max={2} onChange={(piercing) => updateAttacker({ piercing })} onModeChange={(piercingMode) => updateAttacker({ piercingMode })} />
          <CompactModeStat id={`${prefix}-accurate`} mode={attack.attacker.accurateMode} options={ACCURATE_OPTIONS} accessibleLabel="Accurate dice" tooltipLabel="Accurate" value={attack.attacker.accurate} min={0} max={3} onChange={(accurate) => updateAttacker({ accurate })} onModeChange={(accurateMode) => updateAttacker({ accurateMode })} />
        </CompactStatRow>
        <div className="calculator-profile-row calculator-shooter-reroll-row">
          <RerollFields idPrefix={`${prefix}-attacker`} label="Shooter rerolls" value={attack.attacker.rerolls} onChange={(rerolls) => updateAttacker({ rerolls })} />
        </div>
        <RuleFields idPrefix={`${prefix}-shooter`} applicability="shootAttacker" value={attack.attacker.rules} onChange={(rules) => updateAttacker({ rules })} />
      </fieldset>
      <fieldset className="calculator-profile-panel calculator-target-profile-panel" aria-labelledby={`${prefix}-target-title`}>
        <ProfileTitle title="Target" titleId={`${prefix}-target-title`} />
        <div className="calculator-profile-search-row calculator-profile-search-row--full-width"><CalculatorProfileCombobox id={`${prefix}-target`} label={`${prefix} target profile`} selectedName={attack.target.targetName} options={targetChoices} disabled={index > 0} onSelect={(option) => onTargetProfileSelect(option.value)} onRename={onRenameTarget} onDelete={onDeleteTarget} /></div>
        <CompactStatRow className={`calculator-profile-row calculator-target-defense-row${index > 0 ? ' calculator-target-defense-row--without-health' : ''}`}>
          {index === 0 && <CompactStat id={`${prefix}-health`} label="W" accessibleLabel="Health" value={targetHealth} min={1} max={25} onChange={onTargetHealthChange} />}
          <SkillStat id={`${prefix}-save`} label="S" accessibleLabel="Save" value={attack.target.save} min={2} max={6} onChange={(save) => updateTarget({ save })} />
          <StateButton id={`${prefix}-ignore-piercing`} label="Inv" icon="shield" checked={ignorePiercing} onChange={setIgnorePiercing} className="calculator-target-secondary-toggle calculator-target-defense-toggle" />
          <StateButton id={`${prefix}-obscured`} label="Obscured" icon="obscured" checked={attack.target.obscured} onChange={(obscured) => updateTarget({ obscured })} className="calculator-target-primary-toggle calculator-target-defense-toggle" />
        </CompactStatRow>
        <CompactStatRow className="calculator-profile-row calculator-target-options-row calculator-target-reduce-row">
          <CompactModeStat id={`${prefix}-retained-saves`} mode={retainedSaveMode} options={RETAINED_SAVE_OPTIONS} accessibleLabel="Retained saves" tooltipLabel="Cover" value={retainedValue} min={0} max={4} onChange={(value) => updateTarget(retainedSaveMode === 'normal' ? { retainedNormalSaves: value } : { retainedCriticalSaves: value })} onModeChange={(nextMode) => { setRetainedSaveMode(nextMode); updateTarget(nextMode === 'normal' ? { retainedNormalSaves: retainedValue } : { retainedCriticalSaves: retainedValue }); }} className="calculator-cov-mode-stat" />
          <ReduceDamageStat id={`${prefix}-reduce-damage`} rule={reduceDamageRule} onChange={setReduceDamageRule} />
        </CompactStatRow>
        <div className="calculator-profile-row calculator-target-reroll-row">
          <RerollFields idPrefix={`${prefix}-target`} label="Target rerolls" value={attack.target.rerolls} onChange={(rerolls) => updateTarget({ rerolls })} />
        </div>
        <RuleFields idPrefix={`${prefix}-target`} applicability="shootTarget" value={attack.target.rules} onChange={(rules) => updateTarget({ rules })} hiddenRuleIds={['ignorePiercing', 'reduceDamage']} />
      </fieldset>
    </div>
  </section>;
}

export function ShootCalculatorForm({ firstSectionHeader, tab, weapons = [], targets = [], onRenameWeapon, onDeleteWeapon, onRenameTarget, onDeleteTarget, onChange }: { firstSectionHeader?: ReactNode; tab: CalculatorTab; weapons?: CalculatorWeapon[]; targets?: CalculatorTarget[]; onSaveWeapon?: SaveProfileCallback<ShootAttacker>; onSaveTarget?: (name: string, targetHealth: number, profile: ShootTarget) => boolean | Promise<boolean>; onRenameWeapon?: (option: CalculatorProfileOption<CalculatorWeapon>) => void; onDeleteWeapon?: (option: CalculatorProfileOption<CalculatorWeapon>) => void; onRenameTarget?: (option: CalculatorProfileOption<CalculatorTarget>) => void; onDeleteTarget?: (option: CalculatorProfileOption<CalculatorTarget>) => void; onChange: (update: (current: CalculatorTab) => CalculatorTab) => void }) {
  const updateShoot = (update: (current: CalculatorTab['shoot']) => CalculatorTab['shoot']) => onChange((current) => ({ ...current, shoot: update(current.shoot) }));
  const updateAttack = (index: number, update: (attack: ShootAttack) => ShootAttack) => updateShoot((current) => {
    const previous = current.attacks[index];
    if (!previous) return current;
    const next = update(previous);
    const targetChanged = JSON.stringify(previous.target) !== JSON.stringify(next.target);
    return { ...current, attacks: current.attacks.map((attack, candidate) => {
      const updated = candidate === index ? next : attack;
      if (!targetChanged || candidate === index) return updated;
      // Visibility, Inv, and protection grants belong to this row; other defence settings are shared.
      const rules = cloneRules(next.target.rules.filter(rule => rule.id !== 'ignorePiercing' && !PROTECTION_RULE_IDS.has(rule.id)));
      rules.push(...cloneRules(updated.target.rules.filter(rule => rule.id === 'ignorePiercing' || PROTECTION_RULE_IDS.has(rule.id))));
      return { ...updated, target: { ...next.target, obscured: updated.target.obscured, rerolls: { ...next.target.rerolls }, rules } };
    }) };
  });
  const addAttack = () => updateShoot((current) => { const source = current.attacks[current.attacks.length - 1]; if (current.attacks.length >= 5 || !source) return current; return { ...current, attacks: [...current.attacks, { ...cloneAttack(source, nextSectionId('attack', current.attacks)), useCount: 1 }] }; });
  const duplicateAttack = (index: number) => updateShoot((current) => { if (current.attacks.length >= 5) return current; const source = current.attacks[index]; if (!source) return current; const attacks = [...current.attacks]; attacks.splice(index + 1, 0, cloneAttack(source, nextSectionId('attack', current.attacks))); return { ...current, attacks }; });
  const deleteAttack = (index: number) => updateShoot((current) => current.attacks.length <= 1 ? current : { ...current, attacks: deleteSection(current.attacks, index) });
  return <ProtectionHistoryContext.Provider value={new Map(tab.shoot.attacks.map((_, index) => [`shoot-attack-${index + 1}-target`, previousProtectionRules(tab.shoot.attacks.slice(0, index).map(row => ({ enabled: row.enabled, rules: row.target.rules })))] as const))}><div className="calculator-input-alignment"><div className="calculator-form-stack" data-section-count={tab.shoot.attacks.length}>{tab.shoot.attacks.map((attack, index) => <ShootAttackFields firstSectionHeader={firstSectionHeader} onReset={() => onChange(current => resetCalculatorSection(current, 'shoot', attack.id))} origin={tab.profileOrigins?.[originKey('shoot',attack.id,'attacker')]} key={attack.id} attack={attack} index={index} targetHealth={tab.shoot.targetHealth} weapons={weapons} targets={targets} onTargetHealthChange={(targetHealth) => updateShoot((current) => ({ ...current, targetHealth }))} onTargetProfileSelect={(target) => updateShoot((current) => ({ ...current, targetHealth: target.targetHealth, attacks: current.attacks.map((candidate, candidateIndex) => ({ ...candidate, target: { ...cloneShootTarget(target.profile, target.name), rules: candidateIndex === index ? cloneRules(target.profile.rules) : [...cloneRules(target.profile.rules.filter(rule => !PROTECTION_RULE_IDS.has(rule.id))), ...cloneRules(candidate.target.rules.filter(rule => PROTECTION_RULE_IDS.has(rule.id)))] } })) }))} onRenameWeapon={onRenameWeapon} onDeleteWeapon={onDeleteWeapon} onRenameTarget={onRenameTarget} onDeleteTarget={onDeleteTarget} canToggle={tab.shoot.attacks.length > 1} canDelete={tab.shoot.attacks.length > 1} onChange={(update) => updateAttack(index, update)} onDuplicate={() => duplicateAttack(index)} onDelete={() => deleteAttack(index)} onToggle={(enabled) => updateShoot((current) => ({ ...current, attacks: setSectionEnabled(current.attacks, index, enabled) }))} />)}<button type="button" className="calculator-add-section" aria-label={`Add attack (${tab.shoot.attacks.length}/5)`} disabled={tab.shoot.attacks.length >= 5} onClick={addAttack}>+ Add attack ({tab.shoot.attacks.length}/5)</button></div></div></ProtectionHistoryContext.Provider>;
}

function cloneAttack(source: ShootAttack, id: string): ShootAttack {
  return { ...source, id, attacker: cloneShootAttacker(source.attacker, source.attacker.weaponName), target: { ...source.target, rerolls: { ...source.target.rerolls }, rules: cloneRules(source.target.rules) } };
}

const strategyOptions = [
  { value: 'optimal', label: 'Optimal' },
  { value: 'killPriority', label: 'Kill Priority' },
  { value: 'damagePriority', label: 'Damage Priority' },
  { value: 'mitigationPriority', label: 'Mitigation Priority' },
  { value: 'allStrike', label: 'All Strike' },
  { value: 'parryWhenPossible', label: 'All Parry' },
] as const;

type FightSharedState = { health: number; strategy: FighterStrategy | RetaliatorStrategy; healthLabel: string; strategyLabel: string; onHealthChange: (value: number) => void; onStrategyChange: (value: string) => void };

function FightProfileFields({ origin, idPrefix, title, profile, weapons, operativeHealth, sharedState, sectionEnabled, onSwap, onSelectWeapon, onRenameWeapon, onDeleteWeapon, onChange }: { origin?: ProfileOrigin; idPrefix: string; title: string; profile: FightProfile; weapons: CalculatorWeapon[]; operativeHealth: number; sharedState?: FightSharedState; sectionEnabled: boolean; onSwap: () => void; onSelectWeapon: (weapon: CalculatorWeapon) => void; onRenameWeapon?: (option: CalculatorProfileOption<CalculatorWeapon>) => void; onDeleteWeapon?: (option: CalculatorProfileOption<CalculatorWeapon>) => void; onChange: (update: (current: FightProfile) => FightProfile) => void }) {
  const update = (change: Partial<FightProfile>) => onChange((current) => ({ ...current, ...change }));
  const reduceDamageRule = profile.rules.find((rule) => rule.id === 'reduceDamage') ?? createDefaultReduceDamageRule();
  const setReduceDamageRule = (rule: SelectedRule) => update({ rules: profile.rules.some((candidate) => candidate.id === 'reduceDamage') ? profile.rules.map((candidate) => candidate.id === 'reduceDamage' ? rule : candidate) : [...profile.rules, rule] });
  const choices = weaponOptions(weapons, 'fight');
  const roleClassName = title === 'Fighter' ? 'calculator-fight-profile-panel--fighter' : 'calculator-fight-profile-panel--retaliator';
  const healthLabel = sharedState?.healthLabel ?? `${title} Health`;
  const updateHealth = sharedState?.onHealthChange ?? (() => undefined);
  return <fieldset className={`calculator-profile-panel calculator-fight-profile-panel ${roleClassName}`} aria-labelledby={`${idPrefix}-title`}>
    <ProfileTitle title={title} titleId={`${idPrefix}-title`} />
    <div className="calculator-profile-search-row"><CalculatorProfileCombobox id={`${idPrefix}-weapon`} label={`${title} weapon`} selectedName={weaponDisplayName(profile, origin, operativeHealth)} options={choices} onSelect={(option) => onSelectWeapon(option.value)} onRename={onRenameWeapon} onDelete={onDeleteWeapon} /><button type="button" className="calculator-swap-sides-button" aria-label="Swap Fighter and Retaliator" data-tooltip="Swap Fighter and Retaliator across all fights, including disabled fights." disabled={!sectionEnabled} onClick={onSwap}><CalculatorToggleIcon name="swap" /></button></div>
    <CompactStatRow className="calculator-profile-row calculator-primary-stat-row calculator-fight-primary-row">
      <CompactStat id={`${idPrefix}-health`} label="W" accessibleLabel={healthLabel} value={sharedState?.health ?? operativeHealth} min={1} max={25} disabled={!sharedState} onChange={updateHealth} />
      <CompactStat id={`${idPrefix}-attack`} label="A" accessibleLabel="Attack dice" value={profile.attack} min={1} max={6} onChange={(attack) => update({ attack })} />
      <SkillStat id={`${idPrefix}-hit`} label="WS" accessibleLabel="Weapon skill" value={profile.hit} min={2} max={6} onChange={(hit) => update({ hit })} />
      <DamageStat idPrefix={idPrefix} normalDamage={profile.normalDamage} criticalDamage={profile.criticalDamage} onNormalDamageChange={(normalDamage) => update({ normalDamage })} onCriticalDamageChange={(criticalDamage) => update({ criticalDamage })} />
    </CompactStatRow>
    <div className="calculator-fight-settings">
      {sharedState && <div className="calculator-fight-strategy-row"><label className="calculator-fight-strategy-field" data-tooltip={sharedState.strategyLabel}><span className="visually-hidden">Strategy</span><select aria-label={sharedState.strategyLabel} value={sharedState.strategy} onChange={(event) => sharedState.onStrategyChange(event.target.value)}>{strategyOptions.filter((option) => option.value === sharedState.strategy || (title === 'Fighter' ? option.value !== 'damagePriority' : option.value !== 'killPriority')).map((option) => <option key={option.value} value={option.value} disabled={['killPriority', 'damagePriority', 'mitigationPriority'].includes(option.value)}>{option.label}{['killPriority', 'damagePriority', 'mitigationPriority'].includes(option.value) ? ' (unavailable)' : ''}</option>)}</select></label></div>}
      <div className={`calculator-fight-settings-primary${sharedState ? '' : ' calculator-fight-settings-primary--later'}`}><RerollFields idPrefix={idPrefix} label={`${title} rerolls`} value={profile.rerolls} onChange={(rerolls) => update({ rerolls })} /></div>
      <div className="calculator-fight-settings-reduction"><ReduceDamageStat id={`${idPrefix}-reduce-damage`} rule={reduceDamageRule} onChange={setReduceDamageRule} /></div>
    </div>
    <RuleFields idPrefix={idPrefix} applicability="fightProfile" value={profile.rules} onChange={(rules) => update({ rules })} hiddenRuleIds={['reduceDamage']} />
  </fieldset>;
}

function FightSectionFields({ origins, fight, index, weapons, operativeHealth, retaliatorHealth, sharedState, onSwap, onSelectFighter, onSelectRetaliator, onRenameWeapon, onDeleteWeapon, onChange, firstSectionHeader, onReset, onDuplicate, onDelete, onToggle, canDelete, canToggle }: { origins?: CalculatorTab['profileOrigins']; fight: FightSection; index: number; weapons: CalculatorWeapon[]; operativeHealth: number; retaliatorHealth: number; sharedState: { fighter: FightSharedState; retaliator: FightSharedState }; onSwap: () => void; onSelectFighter: (weapon: CalculatorWeapon) => void; onSelectRetaliator: (weapon: CalculatorWeapon) => void; onRenameWeapon?: (option: CalculatorProfileOption<CalculatorWeapon>) => void; onDeleteWeapon?: (option: CalculatorProfileOption<CalculatorWeapon>) => void; onChange: (update: (current: FightSection) => FightSection) => void; firstSectionHeader?: ReactNode; onReset: () => void; onDuplicate: () => void; onDelete: () => void; onToggle: (enabled: boolean) => void; canDelete: boolean; canToggle: boolean }) {
  const prefix = `fight-${index + 1}`;
  return <section className={`calculator-sequence-section calculator-fight-section${fight.enabled ? '' : ' calculator-card--disabled'}`}>
    <div className="calculator-card-heading"><div className="calculator-card-title">{index === 0 && firstSectionHeader ? firstSectionHeader : <h3>Attack {index + 1}</h3>}{canToggle && <ToggleField id={`${prefix}-enabled`} label="Enabled" checked={fight.enabled} onChange={onToggle} className="calculator-section-enabled" />}</div><div className="calculator-section-actions"><UseCountField id={`${prefix}-use-count`} value={fight.useCount} onChange={(useCount) => onChange(current => ({ ...current, useCount }))} /><button type="button" className="calculator-reset-section" aria-label={`Reset ${index + 1 === 1 && prefix.startsWith('shoot') || prefix.startsWith('shoot') ? 'attack' : 'fight'} ${index + 1}`} data-tooltip="Reset this section’s local inputs; preserve shared health and defence settings." onClick={onReset}><CalculatorToggleIcon name="reset" /><span>Reset</span></button><button type="button" onClick={onDuplicate}><CalculatorToggleIcon name="duplicate" /><span>Duplicate</span></button><button type="button" className="calculator-delete-section" disabled={!canDelete} onClick={onDelete}><CalculatorToggleIcon name="delete" /><span className="visually-hidden">Delete</span></button></div></div>
    <div className="calculator-form-columns calculator-profile-columns calculator-fight-columns">
      <FightProfileFields origin={origins?.[originKey('fight',fight.id,'fighter')]} idPrefix={`${prefix}-fighter`} title="Fighter" profile={fight.fighter} weapons={weapons} operativeHealth={operativeHealth} sectionEnabled={fight.enabled} sharedState={index === 0 ? sharedState.fighter : undefined} onSwap={onSwap} onSelectWeapon={onSelectFighter} onRenameWeapon={onRenameWeapon} onDeleteWeapon={onDeleteWeapon} onChange={(update) => onChange((current) => ({ ...current, fighter: update(current.fighter) }))} />
      <FightProfileFields origin={origins?.[originKey('fight',fight.id,'retaliator')]} idPrefix={`${prefix}-retaliator`} title="Retaliator" profile={fight.retaliator} weapons={weapons} operativeHealth={retaliatorHealth} sectionEnabled={fight.enabled} sharedState={index === 0 ? sharedState.retaliator : undefined} onSwap={onSwap} onSelectWeapon={onSelectRetaliator} onRenameWeapon={onRenameWeapon} onDeleteWeapon={onDeleteWeapon} onChange={(update) => onChange((current) => ({ ...current, retaliator: update(current.retaliator) }))} />
    </div>
  </section>;
}

const sharedDefenceRuleIds = new Set(['reduceDamage']);
const defensiveRules = (profile: FightProfile) => profile.rules.filter(rule => sharedDefenceRuleIds.has(rule.id));

function updateFightProfiles(current: CalculatorTab['fight'], index: number, update: (fight: FightSection) => FightSection): CalculatorTab['fight'] {
  const previous = current.fights[index];
  if (!previous) return current;
  const next = update(previous);
  const changedSides = (['fighter', 'retaliator'] as const).filter(side => JSON.stringify(defensiveRules(previous[side])) !== JSON.stringify(defensiveRules(next[side])));
  return { ...current, fights: current.fights.map((fight, candidate) => {
    let updated = candidate === index ? next : fight;
    for (const side of changedSides) {
      updated = { ...updated, [side]: { ...updated[side], rules: [
        ...updated[side].rules.filter(rule => !sharedDefenceRuleIds.has(rule.id)),
        ...defensiveRules(next[side]).map(rule => ({ ...rule, parameters: rule.parameters ? { ...rule.parameters } : undefined })),
      ] } };
    }
    return updated;
  }) };
}

export function FightCalculatorForm({ firstSectionHeader, tab, weapons = [], onRenameWeapon, onDeleteWeapon, onChange }: { firstSectionHeader?: ReactNode; tab: CalculatorTab; weapons?: CalculatorWeapon[]; onSaveWeapon?: SaveProfileCallback<FightProfile>; onRenameWeapon?: (option: CalculatorProfileOption<CalculatorWeapon>) => void; onDeleteWeapon?: (option: CalculatorProfileOption<CalculatorWeapon>) => void; onChange: (update: (current: CalculatorTab) => CalculatorTab) => void }) {
  const updateFightState = (update: (current: CalculatorTab['fight']) => CalculatorTab['fight']) => onChange((current) => ({ ...current, fight: update(current.fight) }));
  const updateFight = (index: number, update: (fight: FightSection) => FightSection) => updateFightState(current => updateFightProfiles(current, index, update));
  const addFight = () => updateFightState((current) => { const source = current.fights[current.fights.length - 1]; if (current.fights.length >= 3 || !source) return current; return { ...current, fights: [...current.fights, { ...cloneFight(source, nextSectionId('fight', current.fights)), useCount: 1 }] }; });
  const duplicateFight = (index: number) => updateFightState((current) => { if (current.fights.length >= 3) return current; const source = current.fights[index]; if (!source) return current; const fights = [...current.fights]; fights.splice(index + 1, 0, cloneFight(source, nextSectionId('fight', current.fights))); return { ...current, fights }; });
  const deleteFight = (index: number) => updateFightState((current) => current.fights.length <= 1 ? current : { ...current, fights: deleteSection(current.fights, index) });
  const selectOperative = (index: number, side: 'fighter' | 'retaliator', weapon: CalculatorWeapon) => {
    if (weapon.mode !== 'fight') return;
    updateFightState((current) => {
      const next = updateFightProfiles(current, index, fight => ({ ...fight, [side]: cloneFightProfile(weapon.profile, weapon.name) }));
      if (index === 0 && side === 'fighter') next.fighterHealth = weapon.operativeHealth;
      if (index === 0 && side === 'retaliator') next.retaliatorHealth = weapon.operativeHealth;
      return next;
    });
  };
  const sharedState = {
    fighter: { health: tab.fight.fighterHealth, strategy: tab.fight.fighterStrategy, healthLabel: 'Fighter Health', strategyLabel: 'Fighter strategy', onHealthChange: (fighterHealth: number) => updateFightState((current) => ({ ...current, fighterHealth })), onStrategyChange: (fighterStrategy: string) => updateFightState((current) => ({ ...current, fighterStrategy: fighterStrategy as FighterStrategy })) },
    retaliator: { health: tab.fight.retaliatorHealth, strategy: tab.fight.retaliatorStrategy, healthLabel: 'Retaliator Health', strategyLabel: 'Retaliator strategy', onHealthChange: (retaliatorHealth: number) => updateFightState((current) => ({ ...current, retaliatorHealth })), onStrategyChange: (retaliatorStrategy: string) => updateFightState((current) => ({ ...current, retaliatorStrategy: retaliatorStrategy as RetaliatorStrategy })) },
  };
  return <ProtectionHistoryContext.Provider value={new Map(tab.fight.fights.flatMap((_, index) => (['fighter', 'retaliator'] as const).map(side => [`fight-${index + 1}-${side}`, previousProtectionRules(tab.fight.fights.slice(0, index).map(row => ({ enabled: row.enabled, rules: row[side].rules })))] as const)))}><div className="calculator-input-alignment"><div className="calculator-form-stack" data-section-count={tab.fight.fights.length}>{tab.fight.fights.map((fight, index) => <FightSectionFields firstSectionHeader={firstSectionHeader} onReset={() => onChange(current => resetCalculatorSection(current, 'fight', fight.id))} origins={tab.profileOrigins} key={fight.id} fight={fight} index={index} weapons={weapons} operativeHealth={tab.fight.fighterHealth} retaliatorHealth={tab.fight.retaliatorHealth} sharedState={sharedState} onSwap={() => onChange(current => swapFightSides(current))} onSelectFighter={(weapon) => selectOperative(index, 'fighter', weapon)} onSelectRetaliator={(weapon) => selectOperative(index, 'retaliator', weapon)} onRenameWeapon={onRenameWeapon} onDeleteWeapon={onDeleteWeapon} canToggle={tab.fight.fights.length > 1} canDelete={tab.fight.fights.length > 1} onChange={(update) => updateFight(index, update)} onDuplicate={() => duplicateFight(index)} onDelete={() => deleteFight(index)} onToggle={(enabled) => updateFightState((current) => ({ ...current, fights: setSectionEnabled(current.fights, index, enabled) }))} />)}<button type="button" className="calculator-add-section" aria-label={`Add fight (${tab.fight.fights.length}/3)`} disabled={tab.fight.fights.length >= 3} onClick={addFight}>+ Add fight ({tab.fight.fights.length}/3)</button></div></div></ProtectionHistoryContext.Provider>;
}

function cloneFight(source: FightSection, id: string): FightSection {
  return { ...source, id, fighter: cloneFightProfile(source.fighter, source.fighter.weaponName), retaliator: cloneFightProfile(source.retaliator, source.retaliator.weaponName) };
}


