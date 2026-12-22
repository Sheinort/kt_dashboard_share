import { useEffect, useState, type ComponentType } from 'react';
import { createPortal } from 'react-dom';
import { useCompactToolbarSlot } from '../useCompactToolbarSlot';
import { useAppSettings } from './SettingsContext';

// Settings is a secondary surface: prepare its deferred dialog in the background,
// then render the component directly rather than introducing a click-time Suspense boundary.
type SettingsDialogModule = typeof import('./SettingsDialog');
type SettingsDialogComponent = SettingsDialogModule['default'];
let settingsDialogModule: Promise<SettingsDialogModule> | null = null;
function prepareSettingsDialog() {
  settingsDialogModule ??= import('./SettingsDialog').catch((error: unknown) => {
    settingsDialogModule = null;
    throw error;
  });
  return settingsDialogModule;
}

export default function SettingsHost() {
  const [SettingsDialog, setSettingsDialog] = useState<ComponentType<Parameters<SettingsDialogComponent>[0]> | null>(null);
  const [open, setOpen] = useState(false);
  const [pointerFocus, setPointerFocus] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { status, error, saveError, surface } = useAppSettings();
  const toolbarSlot = useCompactToolbarSlot('calculator-settings-slot', surface === 'calculator');

  useEffect(() => {
    let current = true;
    void prepareSettingsDialog().then(module => {
      if (current) setSettingsDialog(() => module.default);
    }).catch(() => {
      if (current) setFailed(true);
    });
    return () => { current = false; };
  }, [attempt]);

  const retryPreparation = () => {
    setFailed(false);
    setAttempt(value => value + 1);
  };

  const launcher = <button type="button" className={`app-settings-button${pointerFocus ? ' app-settings-button--pointer-focus' : ''}`} aria-label="Settings" aria-busy={!SettingsDialog && !failed} onKeyDown={() => setPointerFocus(false)} onClick={(event) => { setPointerFocus(event.detail > 0); setOpen(true); }}>
      <span className="app-settings-icon" aria-hidden="true" />
      <span>Settings</span>
      {(status === 'error' || error || saveError) && <span className="app-settings-error-indicator" aria-hidden="true">!</span>}
    </button>;
  return <>
    {toolbarSlot ? createPortal(launcher, toolbarSlot) : launcher}
    {open && !SettingsDialog && <div className={failed ? 'settings-load-error' : 'settings-load-status'} role={failed ? 'alert' : 'status'}>
      {failed ? <><span>Settings could not be prepared.</span> <button type="button" onClick={retryPreparation}>Retry</button></> : 'Loading Settings…'}
    </div>}
    {open && SettingsDialog && <SettingsDialog onClose={() => setOpen(false)} onKeyboardInteraction={() => setPointerFocus(false)} onPointerInteraction={() => setPointerFocus(true)} />}
  </>;
}
