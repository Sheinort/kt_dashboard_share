import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DEFAULT_UI_SETTINGS } from '../../domain/settings-defaults';
import { isReservedNavigationKey, shortcutConflicts, shortcutFromKeyboardEvent } from '../../domain/settings-shortcut-editor';
import type { ModifierKey, UiSettings } from '../../domain/settings-types';
import { useAppSettings } from './SettingsContext';

const MODIFIERS: Array<{ value: ModifierKey; label: string }> = [
  { value: 'ctrl', label: 'Ctrl' }, { value: 'alt', label: 'Alt' }, { value: 'shift', label: 'Shift' }, { value: 'meta', label: 'Meta' },
];
type ShortcutSection = 'dashboard' | 'calculator';
type ShortcutAction = 'addMatch' | 'openCalculator' | 'newTab';

function modifierLabel(value: ModifierKey): string {
  return MODIFIERS.find((modifier) => modifier.value === value)?.label ?? value;
}

export default function SettingsDialog({ onClose, onKeyboardInteraction, onPointerInteraction }: { onClose: () => void; onKeyboardInteraction?: () => void; onPointerInteraction?: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const { settings, themes, surface, status, error, saveError, updateSettings, retryLoad, retrySave } = useAppSettings();
  const [recording, setRecording] = useState<{ section: ShortcutSection; action: ShortcutAction } | null>(null);
  const [bindingError, setBindingError] = useState('');
  const [narrowViewport, setNarrowViewport] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 459px)').matches);
  const stepperEnabled = settings.stepperButtons ?? narrowViewport;

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(max-width: 459px)');
    const update = () => setNarrowViewport(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = dialog.current;
    if (!node) return;
    if (typeof node.showModal === 'function') node.showModal(); else node.setAttribute('open', '');
    closeButton.current?.focus();
    return () => { node.close?.(); previous?.focus(); };
  }, []);

  const close = () => { setRecording(null); onClose(); };
  const setModifier = (direction: 'stepUpModifier' | 'stepDownModifier', value: ModifierKey) => {
    const other = direction === 'stepUpModifier' ? settings.bindings.common.stepDownModifier : settings.bindings.common.stepUpModifier;
    if (value === other) {
      setBindingError('Increase and decrease gestures must use different modifiers.');
      return;
    }
    setBindingError('');
    updateSettings((current) => ({ ...current, bindings: { ...current.bindings, common: { ...current.bindings.common, [direction]: value } } }));
  };
  const beginRecording = (section: ShortcutSection, action: ShortcutAction) => {
    setBindingError('');
    setRecording({ section, action });
  };
  const changeShortcut = (shortcut: string) => {
    if (!recording) return;
    const next: UiSettings = {
      ...settings,
      bindings: {
        ...settings.bindings,
        [recording.section]: { ...settings.bindings[recording.section], [recording.action]: shortcut },
      },
    };
    if (shortcutConflicts(next)) {
      setBindingError(`“${shortcut}” is already assigned in the ${recording.section} context.`);
      return;
    }
    updateSettings(() => next);
    setBindingError('');
    setRecording(null);
  };

  return createPortal(<dialog ref={dialog} className="settings-dialog" aria-label="Settings" onPointerDown={onPointerInteraction} onCancel={(event) => { event.preventDefault(); close(); }} onClick={(event) => {
    if (event.target !== event.currentTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
  }} onKeyDown={(event) => {
    onKeyboardInteraction?.();
    if (recording) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setRecording(null); return; }
      if (isReservedNavigationKey(event.key)) {
        setBindingError('Escape, Tab, and navigation keys remain available for normal control use.');
        return;
      }
      const shortcut = shortcutFromKeyboardEvent(event.nativeEvent);
      if (!shortcut) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      changeShortcut(shortcut);
      return;
    }
    if (event.key === 'Escape') {
      if (event.target instanceof HTMLElement && event.target.matches('input, textarea, select, [role="combobox"]')) return;
      event.preventDefault(); close(); return;
    }
    if (event.key !== 'Tab') return;
    const nodes = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled), [tabindex="0"]'));
    const first = nodes[0], last = nodes.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }}>
    <header className="settings-dialog-heading">
      <div><h2>Settings</h2><span>Changes save automatically</span></div>
      <button ref={closeButton} type="button" className="settings-close-button" aria-label="Close settings" data-tooltip="Close settings" onClick={close}><span className="settings-close-icon" aria-hidden="true" /></button>
    </header>

    {status === 'loading' && <p role="status" className="settings-status">Loading saved settings…</p>}
    {(status === 'error' || error) && <div className="settings-notice" role="alert"><div><strong>{status === 'ready' ? 'Settings could not be refreshed.' : 'Settings could not be loaded.'}</strong><p>{error}</p>{status === 'ready' && <p>Your current settings are still shown. Retry to check for external changes.</p>}</div><button type="button" onClick={retryLoad}>Retry</button></div>}
    {saveError && <div className="settings-notice settings-notice--error" role="alert"><div><strong>Settings could not be saved.</strong><p>{saveError}</p></div><button type="button" onClick={retrySave}>Retry save</button></div>}

    <div className="settings-dialog-body">
      <section className="settings-section" aria-labelledby="settings-themes-heading">
        <div className="settings-section-heading"><h3 id="settings-themes-heading">Color theme</h3></div>
        {status === 'ready' ? <div className="settings-theme-grid" role="group" aria-label="Color theme presets">
          {themes.map((theme) => <button key={theme.id} type="button" className={`settings-theme-option${settings.themeId === theme.id ? ' settings-theme-option--selected' : ''}`} data-tooltip={theme.name} aria-pressed={settings.themeId === theme.id} onClick={() => updateSettings((current) => ({ ...current, themeId: theme.id }))}>
            <strong>{theme.name}</strong>
            <span className="settings-theme-palette" aria-hidden="true">{theme.preview.map((color, index) => <span key={index} aria-hidden="true" style={{ backgroundColor: color }} />)}</span>
          </button>)}
          {themes.length === 0 && <p className="settings-muted">No valid themes are available.</p>}
        </div> : <p className="settings-muted">Color presets will be available when settings load.</p>}
      </section>

      {surface === 'calculator' && <section className="settings-section settings-toggle-section" aria-labelledby="settings-layout-heading">
        <div className="settings-section-heading"><h3 id="settings-layout-heading">Layout preferences</h3></div>
        <button type="button" role="switch" className="settings-switch-row" aria-checked={settings.rulePresentation === 'list'} data-tooltip={`Show special rules as a ${settings.rulePresentation}`} disabled={status !== 'ready'} onClick={() => updateSettings((current) => ({ ...current, rulePresentation: current.rulePresentation === 'list' ? 'buttons' : 'list' }))}>
          <span><strong>Special rules as a list</strong><small>Switch between a list and buttons</small></span>
          <span className={`settings-switch${settings.rulePresentation === 'list' ? ' settings-switch--on' : ''}`} aria-hidden="true"><span /></span>
        </button>
        <button type="button" role="switch" className="settings-switch-row" aria-checked={stepperEnabled} disabled={status !== 'ready'} onClick={() => updateSettings((current) => ({ ...current, stepperButtons: !stepperEnabled }))}>
          <span><strong>Add increase/decrease buttons</strong><small>On by default in narrow layouts</small></span>
          <span className={`settings-switch${stepperEnabled ? ' settings-switch--on' : ''}`} aria-hidden="true"><span /></span>
        </button>
      </section>}

      <section className="settings-section settings-shortcuts" aria-labelledby="settings-shortcuts-heading">
        <div className="settings-section-heading"><h3 id="settings-shortcuts-heading">Keybindings</h3><p id="settings-shortcuts-help" className="settings-binding-help">Choose a shortcut, then press its replacement</p><p id="settings-common-help" className="settings-binding-help">Hold the modifier and click or middle-click a number or die face.</p></div>
        <div className="settings-shortcut-groups">
          <div className="settings-binding-group" role="group" aria-labelledby="settings-common-heading">
            <h4 id="settings-common-heading">Common controls</h4>
            <ModifierRow label="Increase a value" value={settings.bindings.common.stepUpModifier} disabled={status !== 'ready'} onChange={(value) => setModifier('stepUpModifier', value)} />
            <ModifierRow label="Decrease a value" value={settings.bindings.common.stepDownModifier} disabled={status !== 'ready'} onChange={(value) => setModifier('stepDownModifier', value)} />
          </div>
          {surface === 'dashboard' && <div className="settings-binding-group" role="group" aria-labelledby="settings-dashboard-heading">
            <h4 id="settings-dashboard-heading">Dashboard</h4>
            <ShortcutRow label="Add match" value={settings.bindings.dashboard.addMatch} recording={recording?.section === 'dashboard' && recording.action === 'addMatch'} disabled={status !== 'ready'} onRecord={() => beginRecording('dashboard', 'addMatch')} />
            <ShortcutRow label="Toggle calculator" value={settings.bindings.dashboard.openCalculator} recording={recording?.section === 'dashboard' && recording.action === 'openCalculator'} disabled={status !== 'ready'} onRecord={() => beginRecording('dashboard', 'openCalculator')} />
          </div>}
          {surface === 'calculator' && <div className="settings-binding-group" role="group" aria-labelledby="settings-calculator-heading">
            <h4 id="settings-calculator-heading">Calculator</h4>
            <ShortcutRow label="New calculator tab" value={settings.bindings.calculator.newTab} recording={recording?.section === 'calculator' && recording.action === 'newTab'} disabled={status !== 'ready'} onRecord={() => beginRecording('calculator', 'newTab')} />
          </div>}
        </div>
        {bindingError && <p className="settings-binding-error" role="alert">{bindingError}</p>}
        <div className="settings-default-actions"><button type="button" disabled={status !== 'ready'} onClick={() => { setRecording(null); setBindingError(''); updateSettings((current) => ({ ...current, bindings: DEFAULT_UI_SETTINGS.bindings })); }}>Restore default shortcuts</button></div>
      </section>
    </div>
  </dialog>, document.body);
}

function ModifierRow({ label, value, disabled, onChange }: { label: string; value: ModifierKey; disabled: boolean; onChange: (value: ModifierKey) => void }) {
  return <label className="settings-binding-row">
    <span><strong>{label}</strong></span>
    <span className="settings-modifier-control">
      <select aria-label={`${label} modifier`} aria-describedby="settings-common-help" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as ModifierKey)}>
        {MODIFIERS.map((modifier) => <option value={modifier.value} key={modifier.value}>{modifierLabel(modifier.value)}</option>)}
      </select>
    </span>
  </label>;
}

function ShortcutRow({ label, value, recording, disabled, onRecord }: { label: string; value: string; recording: boolean; disabled: boolean; onRecord: () => void }) {
  return <div className="settings-binding-row">
    <span><strong>{label}</strong></span>
    <button type="button" className={`settings-record-button${recording ? ' settings-record-button--recording' : ''}`} disabled={disabled} aria-label={`${recording ? 'Press a shortcut for' : 'Change shortcut for'} ${label}`} aria-describedby="settings-shortcuts-help" onClick={onRecord}>{recording ? 'Press keys…' : value}</button>
  </div>;
}
