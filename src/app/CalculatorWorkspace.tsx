import CalculatorDialog, { requestCalculatorDialog } from './CalculatorDialog';
import { rememberTabChance, savedTabChance } from '../domain/calculator/tab-title-chance';
import { autoTabName, distinctTabNames, reconcileProfileOrigins, refreshSavedOrigin } from '../domain/calculator/profile-identity';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { createDefaultCalculatorTab, DEFAULT_TARGET_DEFENCE, duplicateCalculatorTab } from '../domain/calculator/defaults';
import type { CalculatorMode, CalculatorTab, CalculatorWorkspace, CalculatorWeapon, CalculatorTarget, FightProfile, SelectedRule, ShootAttacker, ShootTarget } from '../domain/calculator/types';
const GuidedHelp = lazy(() => import('./GuidedHelp'));
const CalculatorResults = lazy(() => import('./CalculatorResults').then(module => ({ default: module.CalculatorResults })));
import { FightCalculatorForm, ShootCalculatorForm } from './CalculatorForms';
import { CalculatorPillToggle, CalculatorToggleIcon } from './CalculatorToggleIcon';
const DiceProbabilityToy = lazy(() => import('./DiceProbabilityToy').then(module => ({ default: module.DiceProbabilityToy })));
import { CalculatorWorkerClient } from '../workers/calculator-client';
import type { CompletedCalculatorResult } from './calculator-result-view-model';
import type { CalculatorRecent } from '../domain/calculator/types';
import type { CalculatorProfileOption } from './CalculatorProfileCombobox';
import type { CalculatorRepository } from '../repositories/calculator-repository';
import { isTauri } from '@tauri-apps/api/core';
import { CALCULATOR_PREWARM_QUERY_PARAMETER, CALCULATOR_STANDALONE_QUERY_PARAMETER, restoreCalculatorWindow, toggleCalculatorWindow } from './calculator-window';
import { calculatorAttackUses } from '../domain/calculator/attack-uses';
import { calculatorInputKey } from '../domain/calculator/input-key';
import { downloadPerformanceTrace, isPerformanceTracingEnabled, performanceMark } from '../infrastructure/performance';
import { useWorkspacePersistence } from './useWorkspacePersistence';
import { useCalculatorToggleShortcut } from './useCalculatorToggleShortcut';
import { useStepperPreference } from './settings/SettingsContext';
import { CALCULATOR_TOOLBAR_CHANGED } from './useCompactToolbarSlot';
import { useTouchCalculator } from './useTouchCalculator';
import { useMobileKeyboardDismiss } from './useMobileKeyboardDismiss';
import { formatExpected, formatProbability } from '../domain/calculator/analytics';
import healthIcon from '../assets/icons/health-normal.svg?no-inline';


const SettingTooltip = lazy(() => import('./SettingTooltip'));
type TabMenuState = { tabId: string } | null;
type CompactPanel = 'tabs' | 'dice' | null;
const MAX_COMPLETED_BYTES = 4_000_000;
const notifyToolbarChanged = () => queueMicrotask(() => window.dispatchEvent(new Event(CALCULATOR_TOOLBAR_CHANGED)));

const nextId = (prefix: string, existing: string[]) => {
  let index = existing.length + 1;
  while (existing.includes(`${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
};

function cloneRules(rules: SelectedRule[]): SelectedRule[] {
  return rules.map((rule) => ({ ...rule, parameters: rule.parameters ? { ...rule.parameters } : undefined }));
}

function sortPresets<T extends { name: string; nameKey: string; id: string }>(items: T[]): T[] {
  return [...items].sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }) || left.id.localeCompare(right.id));
}

export function CalculatorWorkspace({ repository = null }: { repository?: CalculatorRepository | null }) {
  const stepperPreference = useStepperPreference();
  const touchCalculator = useTouchCalculator();
  useMobileKeyboardDismiss();
  useEffect(() => { performanceMark('calculator-first-react-commit'); }, []);
  const persistence = useWorkspacePersistence(repository);
  const { workspace, setWorkspace, latestWorkspace, saveQueue, ready: workspaceLoaded } = persistence;
  const [recent, setRecent] = useState<CalculatorRecent[]>([]);
  const [weapons, setWeapons] = useState<CalculatorWeapon[]>([]);
  const [targets, setTargets] = useState<CalculatorTarget[]>([]);
  const [persistenceError, setPersistenceError] = useState('');
  useCalculatorToggleShortcut(
    isTauri() && new URLSearchParams(window.location.search).get(CALCULATOR_STANDALONE_QUERY_PARAMETER) !== '1',
    toggleCalculatorWindow,
    setPersistenceError,
  );
  const latestRecent = useRef(recent);
  latestRecent.current = recent;
  const [tabMenu, setTabMenu] = useState<TabMenuState>(null);
  const [modeAnimation, setModeAnimation] = useState(false);
  const [compactPanel, setCompactPanel] = useState<CompactPanel>(null);
  const [compactMain, setCompactMain] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 959px)').matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(max-width: 959px)');
    const update = () => setCompactMain(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const [tooltipsRequested, setTooltipsRequested] = useState(false);
  useEffect(() => { if (touchCalculator) setTooltipsRequested(true); }, [touchCalculator]);
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [calculation, setCalculation] = useState<{ status: 'idle' | 'calculating' | 'unavailable' | 'error'; currentInputKey: string | null; requestedInputKey: string | null; result: CompletedCalculatorResult | null; error?: string }>({ status: 'idle', currentInputKey: null, requestedInputKey: null, result: null });
  const completedResults = useRef(new Map<string, { result: CompletedCalculatorResult; bytes: number }>());
  const activeTab = useMemo(() => workspace.tabs.find((tab) => tab.id === workspace.activeTabId) ?? workspace.tabs[0], [workspace.activeTabId, workspace.tabs]);
  const [workerClient, setWorkerClient] = useState<CalculatorWorkerClient | null>(null);
  const [workerStartError, setWorkerStartError] = useState('');
  const [workerGeneration, setWorkerGeneration] = useState(0);
  useEffect(() => {
    setWorkerStartError('');
    if (typeof Worker === 'undefined') return;
    try {
      const client = new CalculatorWorkerClient();
      setWorkerClient(client);
      return () => client.dispose();
    } catch (error) {
      setWorkerClient(null);
      setWorkerStartError(error instanceof Error ? error.message : String(error));
    }
  }, [workerGeneration]);
  const activeInputKey = activeTab ? calculatorInputKey(activeTab) : null;
  const visibleResult = useMemo(() => {
    const result = calculation.result;
    if (!result?.response.display || !activeTab || result.inputKey !== activeInputKey) return result;
    const uses = calculatorAttackUses(activeTab);
    return { ...result, tab: activeTab, response: { ...result.response, display: { ...result.response.display, sections: result.response.display.sections.map((s, i) => ({ ...s, sourceIndex: uses[i]?.sourceIndex, useNumber: uses[i]?.useNumber })) } } } as CompletedCalculatorResult;
  }, [calculation.result, activeTab, activeInputKey]);
  useEffect(() => {
    if (!workspaceLoaded || !activeTab || !activeInputKey) return;
    const inputKey = activeInputKey;
    const cached = completedResults.current.get(inputKey);
    performanceMark('calculator-input-commit', { inputKey });
    if (cached) {
      completedResults.current.delete(inputKey);
      completedResults.current.set(inputKey, cached);
      setCalculation({ status: 'idle', currentInputKey: inputKey, requestedInputKey: inputKey, result: cached.result });
      return;
    }
    if (!workerClient) {
      setCalculation((current) => ({ status: 'unavailable', currentInputKey: current.currentInputKey, requestedInputKey: inputKey, result: current.result }));
      return;
    }
    // Keep the last completed result visible while the worker computes the
    // requested input. CalculatorResults renders a completed result from its
    // own tab snapshot, so it cannot be mistaken for the edited controls.
    setCalculation((current) => ({ status: 'calculating', currentInputKey: current.currentInputKey, requestedInputKey: inputKey, result: current.result, error: undefined }));
    let active = true;
    void workerClient.calculate(activeTab).then((response) => {
      if (!active || !response.ok) return;
      const completed = { response, inputKey, tab: activeTab };
      const bytes = JSON.stringify(completed).length * 2;
      completedResults.current.delete(inputKey);
      if (bytes <= MAX_COMPLETED_BYTES) {
        completedResults.current.set(inputKey, { result: completed, bytes });
      }
      while (completedResults.current.size > 12 || [...completedResults.current.values()].reduce((sum, entry) => sum + entry.bytes, 0) > MAX_COMPLETED_BYTES) {
        const oldest = completedResults.current.keys().next().value!;
        completedResults.current.delete(oldest);
      }
      setCalculation((current) => current.requestedInputKey === inputKey ? { status: 'idle', currentInputKey: inputKey, requestedInputKey: inputKey, result: completed } : current);
    }, (error: unknown) => {
      if (!active) return;
      if (error instanceof Error && error.name === 'AbortError') return;
      setCalculation((current) => current.requestedInputKey === inputKey ? { status: 'error', currentInputKey: current.currentInputKey, requestedInputKey: inputKey, result: current.result, error: error instanceof Error ? error.message : String(error) } : current);
    });
    return () => { active = false; };
  }, [activeInputKey, workerClient, workspaceLoaded]);

  useEffect(() => {
    const result = calculation.result;
    const display = result?.response.display;
    if (calculation.status !== 'idle' || !result || !display) return;
    const probability = display.mode === 'shoot' ? display.killProbability : display.retaliatorDeathProbability;
    setWorkspace(current => {
      const tabs = current.tabs.map(tab => rememberTabChance(tab, display.mode, result.inputKey, probability));
      return tabs.some((tab, i) => tab !== current.tabs[i]) ? { ...current, tabs } : current;
    });
  }, [calculation.result, calculation.status, setWorkspace]);

  const updateWorkspace = (update: (current: CalculatorWorkspace) => CalculatorWorkspace) => setWorkspace((current) => {
    const updated = update(current);
    const next = { ...updated, tabs: distinctTabNames(updated.tabs.map(tab => { const reconciled = reconcileProfileOrigins(tab, current.tabs.find(before => before.id === tab.id) ?? tab, weapons); return reconciled.nameSource === 'auto' ? { ...reconciled, name: autoTabName(reconciled) } : reconciled; })) };
    latestWorkspace.current = next;
    return next;
  });
  const selectTab = (id: string) => { setModeAnimation(false); updateWorkspace((current) => ({ ...current, activeTabId: id })); setTabMenu(null); setCompactPanel(null); };
  const addTab = () => {
    setModeAnimation(false);
    setTabMenu(null);
    setRenamingTabId(null);
    updateWorkspace((current) => {
      const id = nextId('tab', current.tabs.map((tab) => tab.id));
      const tab = createDefaultCalculatorTab(id);
      return { ...current, tabs: [...current.tabs, tab], activeTabId: id };
    });
  };
  const duplicateTab = (source: CalculatorTab) => {
    setModeAnimation(false);
    setTabMenu(null);
    setDraggedTabId(null);
    updateWorkspace((current) => {
      const id = nextId('tab', current.tabs.map((tab) => tab.id));
      const currentSource = current.tabs.find((tab) => tab.id === source.id) ?? source;
      const copy = duplicateCalculatorTab(currentSource, id, `${currentSource.name.split(/\r?\n/)[0]} copy`);
      if (copy.nameSource === 'auto') delete copy.autoNameNumber;
      const sourceIndex = current.tabs.findIndex((tab) => tab.id === source.id);
      const tabs = [...current.tabs];
      tabs.splice(sourceIndex + 1, 0, copy);
      return { ...current, tabs, activeTabId: id };
    });
  };
  const closeTab = (id: string) => { setModeAnimation(false); updateWorkspace((current) => {
    if (current.tabs.length === 1) return current;
    const index = current.tabs.findIndex((tab) => tab.id === id);
    const tabs = current.tabs.filter((tab) => tab.id !== id);
    return { ...current, tabs, activeTabId: current.activeTabId === id ? (tabs[Math.max(index - 1, 0)]?.id ?? tabs[0]?.id ?? current.activeTabId) : current.activeTabId };
  }); };
  const moveTabRelativeToTarget = (sourceId: string, targetId: string) => updateWorkspace((current) => {
    if (sourceId === targetId) return current;
    const sourceIndex = current.tabs.findIndex((tab) => tab.id === sourceId);
    const targetIndex = current.tabs.findIndex((tab) => tab.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0) return current;
    const tabs = [...current.tabs];
    const [moved] = tabs.splice(sourceIndex, 1);
    if (!moved) return current;
    const targetIndexAfterRemoval = tabs.findIndex((tab) => tab.id === targetId);
    const insertionIndex = sourceIndex < targetIndex ? targetIndexAfterRemoval + 1 : targetIndexAfterRemoval;
    tabs.splice(insertionIndex, 0, moved);
    return { ...current, tabs };
  });
  const handleTabPointerDown = (event: ReactPointerEvent<HTMLDivElement>, id: string) => {
    const target = event.target as HTMLElement;
    if (event.button !== 0 || tabMenu || renamingTabId || target.closest('[data-tab-close="true"], .calculator-tab-menu, .calculator-tab-rename')) return;
    setDraggedTabId(id);
  };
  const handleTabPointerEnter = (id: string) => {
    if (draggedTabId && draggedTabId !== id) moveTabRelativeToTarget(draggedTabId, id);
  };
  useEffect(() => {
    const finishTabDrag = () => setDraggedTabId(null);
    window.addEventListener('pointerup', finishTabDrag);
    window.addEventListener('pointercancel', finishTabDrag);
    return () => {
      window.removeEventListener('pointerup', finishTabDrag);
      window.removeEventListener('pointercancel', finishTabDrag);
    };
  }, []);
  const tabLabel = (tab: CalculatorTab) => {
    const inputKey = calculatorInputKey(tab);
    const result = calculation.result?.inputKey === inputKey ? calculation.result : completedResults.current.get(inputKey)?.result;
    const display = result?.response.display;
    const chance = display?.mode === tab.mode ? display.mode === 'shoot' ? display.killProbability : display.retaliatorDeathProbability : undefined;
    return autoTabName(tab, chance ?? savedTabChance(tab), tab.nameSource === 'manual' ? tab.name.split(/\r?\n/)[0] : undefined);
  };
  const beginRename = (tab: CalculatorTab) => { setDraggedTabId(null); setRenamingTabId(tab.id); setRenameValue((tab.nameSource === 'manual' ? tab.name : autoTabName(tab)).split(/\r?\n/)[0]!); setTabMenu(null); };
  const finishRename = () => {
    const name = renameValue.split(/\r?\n/)[0]!.trim();
    if (!renamingTabId || !name) return;
    updateWorkspace((current) => ({ ...current, tabs: current.tabs.map((tab) => tab.id === renamingTabId ? { ...tab, name, nameSource: 'manual' } : tab) }));
    setRenamingTabId(null);
    setRenameValue('');
  };
  const cancelRename = () => { setRenamingTabId(null); setRenameValue(''); };
  const setMode = (mode: CalculatorMode) => { setModeAnimation(true); updateWorkspace((current) => ({ ...current, tabs: current.tabs.map((tab) => tab.id === current.activeTabId ? { ...tab, mode } : tab) })); };
  const updateActiveTab = (update: (current: CalculatorTab) => CalculatorTab) => updateWorkspace((current) => ({ ...current, tabs: current.tabs.map((candidate) => candidate.id === current.activeTabId ? update(candidate) : candidate) }));
  const saveWeapon = async (mode: 'shoot' | 'fight', nameInput: string, profile: ShootAttacker | FightProfile, operativeHealth = 8): Promise<boolean> => {
    const name = nameInput.trim();
    if (!name) return false;
    const nameKey = name.toLocaleLowerCase();
    if (mode === 'fight' && (!Number.isInteger(operativeHealth) || operativeHealth < 1 || operativeHealth > 25)) {
      setPersistenceError('Melee operative wounds must be between 1 and 25.');
      return false;
    }
    const normalizedProfile = mode === 'shoot'
      ? { ...(profile as ShootAttacker), weaponName: name, rerolls: { ...(profile as ShootAttacker).rerolls }, rules: cloneRules((profile as ShootAttacker).rules) }
      : { ...(profile as FightProfile), weaponName: name, rerolls: { ...(profile as FightProfile).rerolls }, rules: cloneRules((profile as FightProfile).rules) };
    const existing = weapons.find((weapon) => weapon.mode === mode && weapon.nameKey === nameKey);
    if (existing && !await requestCalculatorDialog(`Overwrite saved ${mode === 'shoot' ? 'ranged weapon' : 'melee operative'} "${existing.name}"?`)) return false;
    const timestamp = new Date().toISOString();
    if (!repository) {
      const saved: CalculatorWeapon = mode === 'shoot'
        ? existing && existing.mode === 'shoot' ? { ...existing, name, nameKey, profile: normalizedProfile as ShootAttacker, updatedAt: timestamp } : { mode: 'shoot', name, nameKey, profile: normalizedProfile as ShootAttacker, id: `weapon-${Date.now()}`, createdAt: timestamp, updatedAt: timestamp }
        : existing && existing.mode === 'fight' ? { ...existing, name, nameKey, profile: normalizedProfile as FightProfile, operativeHealth, updatedAt: timestamp } : { mode: 'fight', name, nameKey, profile: normalizedProfile as FightProfile, operativeHealth, id: `weapon-${Date.now()}`, createdAt: timestamp, updatedAt: timestamp };
      setWeapons((current) => sortPresets([...current.filter((weapon) => !(weapon.mode === mode && weapon.nameKey === nameKey)), saved]));
      setWorkspace(current => ({ ...current, tabs: current.tabs.map(tab => tab.id === current.activeTabId ? refreshSavedOrigin(tab, saved) : tab) }));
      return true;
    }
    try {
      const weapon = mode === 'shoot'
        ? await (existing && existing.mode === 'shoot' ? repository.weapons.update({ ...existing, name, nameKey, profile: normalizedProfile as ShootAttacker }) : repository.weapons.create({ mode: 'shoot', name, nameKey, profile: normalizedProfile as ShootAttacker }))
        : await (existing && existing.mode === 'fight' ? repository.weapons.update({ ...existing, name, nameKey, profile: normalizedProfile as FightProfile, operativeHealth }) : repository.weapons.create({ mode: 'fight', name, nameKey, profile: normalizedProfile as FightProfile, operativeHealth }));
      setWeapons((current) => sortPresets([...current.filter((candidate) => candidate.id !== weapon.id && !(candidate.mode === weapon.mode && candidate.nameKey === weapon.nameKey)), weapon]));
      setWorkspace(current => ({ ...current, tabs: current.tabs.map(tab => tab.id === current.activeTabId ? refreshSavedOrigin(tab, weapon) : tab) }));
      setPersistenceError('');
      return true;
    } catch (error: unknown) {
      setPersistenceError(error instanceof Error ? error.message : String(error));
      return false;
    }
  };
  const renameWeapon = async (option: CalculatorProfileOption<CalculatorWeapon>) => {
    const weapon = option.value;
    const name = (await requestCalculatorDialog('Rename weapon', weapon.name))?.trim();
    if (!name || name === weapon.name) return;
    const nameKey = name.toLocaleLowerCase();
    if (weapons.some((candidate) => candidate.id !== weapon.id && candidate.mode === weapon.mode && candidate.nameKey === nameKey)) {
      setPersistenceError(`A ${weapon.mode === 'shoot' ? 'ranged weapon' : 'melee operative'} named "${name}" already exists.`);
      return;
    }
    const updated: CalculatorWeapon = weapon.mode === 'shoot'
      ? { ...weapon, name, nameKey, profile: { ...weapon.profile, weaponName: name } }
      : { ...weapon, name, nameKey, profile: { ...weapon.profile, weaponName: name } };
    try {
      const saved = repository ? await repository.weapons.update(updated) : updated;
      setWeapons((current) => sortPresets(current.map((candidate) => candidate.id === weapon.id ? saved : candidate)));
      setPersistenceError('');
    } catch (error: unknown) {
      setPersistenceError(error instanceof Error ? error.message : String(error));
    }
  };
  const deleteWeapon = async (option: CalculatorProfileOption<CalculatorWeapon>) => {
    const weapon = option.value;
    if (!await requestCalculatorDialog(`Delete ${weapon.name}?`)) return;
    try {
      if (repository) await repository.weapons.delete(weapon.id);
      setWeapons((current) => current.filter((candidate) => candidate.id !== weapon.id));
      setPersistenceError('');
    } catch (error: unknown) {
      setPersistenceError(error instanceof Error ? error.message : String(error));
    }
  };
  const renameTarget = async (option: CalculatorProfileOption<CalculatorTarget>) => {
    const target = option.value;
    const name = (await requestCalculatorDialog('Rename target', target.name))?.trim();
    if (!name || name === target.name) return;
    const nameKey = name.toLocaleLowerCase();
    if (targets.some((candidate) => candidate.id !== target.id && candidate.nameKey === nameKey)) {
      setPersistenceError(`A target named "${name}" already exists.`);
      return;
    }
    const updated: CalculatorTarget = { ...target, name, nameKey, profile: { ...target.profile, targetName: name } };
    try {
      const saved = repository ? await repository.targets.update(updated) : updated;
      setTargets((current) => sortPresets(current.map((candidate) => candidate.id === target.id ? saved : candidate)));
      setPersistenceError('');
    } catch (error: unknown) {
      setPersistenceError(error instanceof Error ? error.message : String(error));
    }
  };
  const deleteTarget = async (option: CalculatorProfileOption<CalculatorTarget>) => {
    const target = option.value;
    if (!await requestCalculatorDialog(`Delete ${target.name}?`)) return;
    try {
      if (repository) await repository.targets.delete(target.id);
      setTargets((current) => current.filter((candidate) => candidate.id !== target.id));
      setPersistenceError('');
    } catch (error: unknown) {
      setPersistenceError(error instanceof Error ? error.message : String(error));
    }
  };
  const saveTarget = async (nameInput: string, targetHealth: number, profile: ShootTarget): Promise<boolean> => {
    const name = nameInput.trim();
    if (!name) return false;
    const nameKey = name.toLocaleLowerCase();
    const storedProfile = { ...profile, targetName: name, defence: DEFAULT_TARGET_DEFENCE, obscured: false, rerolls: { ...profile.rerolls }, rules: profile.rules.map((rule) => ({ ...rule, parameters: rule.parameters ? { ...rule.parameters } : undefined })) };
    const existing = targets.find((candidate) => candidate.nameKey === nameKey);
    if (existing && !await requestCalculatorDialog(`Overwrite saved target "${existing.name}"?`)) return false;
    if (!repository) {
      const timestamp = new Date().toISOString();
      const saved: CalculatorTarget = existing ? { ...existing, name, nameKey, targetHealth, profile: storedProfile, updatedAt: timestamp } : { id: `target-${Date.now()}`, name, nameKey, targetHealth, profile: storedProfile, createdAt: timestamp, updatedAt: timestamp };
      setTargets((current) => sortPresets([...current.filter((target) => target.nameKey !== nameKey), saved]));
      return true;
    }
    try {
      const saved = await (existing ? repository.targets.update({ ...existing, name, nameKey, targetHealth, profile: storedProfile }) : repository.targets.create({ name, nameKey, targetHealth, profile: storedProfile }));
      setTargets((current) => sortPresets([...current.filter((target) => target.id !== saved.id && target.nameKey !== saved.nameKey), saved]));
      setPersistenceError('');
      return true;
    } catch (error: unknown) {
      setPersistenceError(error instanceof Error ? error.message : String(error));
      return false;
    }
  };
  useEffect(() => {
    if (!workspaceLoaded || !activeTab || !activeInputKey || calculation.status !== 'idle' || !calculation.result) return;
    const fingerprint = `${activeTab.mode}:${JSON.stringify(activeTab[activeTab.mode])}`;
    const timer = window.setTimeout(() => {
      if (latestRecent.current[0]?.fingerprint === fingerprint) return;
      const input = duplicateCalculatorTab(activeTab, activeTab.id, activeTab.name);
      const append = (entry: CalculatorRecent) => setRecent((current) => [entry, ...current.filter((candidate) => candidate.fingerprint !== fingerprint)].slice(0, 10));
      if (!repository) {
        append({ id: `recent-${Date.now()}`, fingerprint, input, createdAt: new Date().toISOString() });
        return;
      }
      void repository.recent.append({ fingerprint, input }).then((entry) => { append(entry); setPersistenceError(''); }).catch((error: unknown) => setPersistenceError(error instanceof Error ? error.message : String(error)));
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [activeTab, activeInputKey, calculation.result, calculation.status, repository, workspaceLoaded]);

  useEffect(() => {
    if (!repository) return;
    let active = true;
    performanceMark('calculator-recent-read-start');
    performanceMark('calculator-weapons-read-start');
    performanceMark('calculator-targets-read-start');
    void repository.recent.list().then((items) => { if (!active) return; performanceMark('calculator-recent-read-end', { items: items.length }); setRecent(items); }, (error: unknown) => { if (active) { performanceMark('calculator-recent-read-error'); setPersistenceError(error instanceof Error ? error.message : String(error)); } });
    void repository.weapons.list().then((items) => { if (!active) return; performanceMark('calculator-weapons-read-end', { items: items.length }); setWeapons(items); }, (error: unknown) => { if (active) { performanceMark('calculator-weapons-read-error'); setPersistenceError(error instanceof Error ? error.message : String(error)); } });
    void repository.targets.list().then((items) => { if (!active) return; performanceMark('calculator-targets-read-end', { items: items.length }); setTargets(items); }, (error: unknown) => { if (active) { performanceMark('calculator-targets-read-error'); setPersistenceError(error instanceof Error ? error.message : String(error)); } });
    return () => { active = false; };
  }, [repository]);

  useEffect(() => {
    if (!isTauri() || persistence.hydration === 'loading') return;
    let active = true;
    let stop: (() => void) | undefined;
    let geometryTimer: ReturnType<typeof setTimeout> | undefined;
    const onGeometry = (next: CalculatorWorkspace['window']) => {
      latestWorkspace.current = { ...latestWorkspace.current, window: next };
      if (active) setWorkspace((current) => ({ ...current, window: next }));
      if (geometryTimer !== undefined) clearTimeout(geometryTimer);
      geometryTimer = setTimeout(() => { geometryTimer = undefined; void saveQueue?.flush(latestWorkspace.current).catch(() => undefined); }, 750);
    };
    const calculatorQuery = new URLSearchParams(window.location.search);
    const prewarmed = calculatorQuery.get(CALCULATOR_PREWARM_QUERY_PARAMETER) === '1';
    const standalone = calculatorQuery.get(CALCULATOR_STANDALONE_QUERY_PARAMETER) === '1';
    void restoreCalculatorWindow(workspace.window, onGeometry, async (latestWindow) => {
      if (geometryTimer !== undefined) {
        clearTimeout(geometryTimer);
        geometryTimer = undefined;
      }
      const snapshot = { ...latestWorkspace.current, window: latestWindow };
      latestWorkspace.current = snapshot;
      await saveQueue?.flush(snapshot);
    }, { show: !prewarmed, keepAlive: !standalone, onCloseError: (error) => { if (active) setPersistenceError(error instanceof Error ? error.message : String(error)); } }).then((unlisten) => { if (active) stop = unlisten; else unlisten(); }, (error: unknown) => { if (active) setPersistenceError(error instanceof Error ? error.message : String(error)); });
    return () => { active = false; if (geometryTimer !== undefined) clearTimeout(geometryTimer); stop?.(); };
  }, [repository, saveQueue, persistence.hydration]);

  useEffect(() => { latestRecent.current = recent; }, [recent]);

  if (!workspaceLoaded) return <main className="calculator-workspace" data-testid="calculator-app"><CalculatorDialog />
    <section className="calculator-section" aria-label="Workspace recovery" style={{ overflow: 'auto' }}>
      <h1>Calculator workspace</h1>
      {persistence.hydration === 'loading' ? <p role="status">Loading saved workspace before enabling edits…</p> : <>
        <p role="alert">The saved workspace could not be loaded. It has not been changed. {persistence.loadError}</p>
        <button type="button" disabled={persistence.resetting} onClick={persistence.retryLoad}>Retry workspace load</button>
        {repository?.workspace.archiveAndResetWorkspace && <button type="button" disabled={persistence.resetting} onClick={async () => {
          if (await requestCalculatorDialog('Archive the original stored workspace and start a new one? The original data will be retained in the local database for recovery.')) void persistence.resetWorkspace();
        }}>Archive and reset workspace</button>}
      </>}
    </section>
  </main>;
  if (!activeTab) return null;
  const calculationStatus = calculation.status === 'unavailable' ? 'Calculation worker unavailable in this preview.' : calculation.status === 'error' ? `Calculation failed: ${calculation.error}` : '';

  const calculationComplete = calculation.status === 'idle' && calculation.currentInputKey === activeInputKey && calculation.result !== null;
  const calculationBusy = workspaceLoaded && (calculation.status === 'calculating' || (workerClient !== null && calculation.requestedInputKey !== activeInputKey));
  const calculationIndicatorLabel = calculationComplete ? 'Calculation complete' : calculationBusy ? 'Calculating' : calculationStatus || 'Waiting for calculator';
  const compactDisplay = visibleResult?.inputKey === activeInputKey && visibleResult.response.display?.mode === activeTab.mode ? visibleResult.response.display : undefined;
  const compactSummary = compactDisplay?.mode === 'fight'
    ? `${formatProbability(compactDisplay.fighterDeathProbability)} vs ${formatProbability(compactDisplay.retaliatorDeathProbability)}`
    : compactDisplay?.mode === 'shoot' ? `${formatProbability(compactDisplay.killProbability)} ${formatExpected(compactDisplay.health.reduce((sum, [health, chance]) => sum + health * chance, 0))}` : '—';
  const firstSectionHeader = <div className="calculator-first-section-header"><div className={`calculator-mode-toggle${modeAnimation ? ' calculator-mode-toggle--animate' : ''}`} role="group" aria-label="Calculator mode"><CalculatorPillToggle value={activeTab.mode} options={[{ value: 'shoot', label: 'Shoot', icon: 'shoot' }, { value: 'fight', label: 'Fight', icon: 'fight' }]} onChange={setMode} /></div></div>;

  return <main className="calculator-workspace" data-testid="calculator-app" data-stepper-preference={stepperPreference === null ? 'auto' : stepperPreference ? 'on' : 'off'} onPointerDownCapture={() => { document.documentElement.dataset.tooltipInput = 'pointer'; }} onKeyDownCapture={() => { document.documentElement.dataset.tooltipInput = 'keyboard'; }} onPointerOverCapture={event => { document.documentElement.dataset.tooltipInput = 'pointer'; document.documentElement.dataset.tooltipX = String(event.clientX); document.documentElement.dataset.tooltipY = String(event.clientY); setTooltipsRequested(true); }} onFocusCapture={() => setTooltipsRequested(true)} onClick={() => { setTabMenu(null); setCompactPanel(null); }}>
    <Suspense><GuidedHelp /></Suspense>
    {persistence.saveError && <div className="notice notice--error" role="alert">Workspace changes could not be saved: {persistence.saveError} <button type="button" onClick={persistence.retrySave}>Retry workspace save</button></div>}
    {workerStartError && <div className="notice notice--error" role="alert">Calculation worker could not start: {workerStartError} <button type="button" onClick={() => setWorkerGeneration((value) => value + 1)}>Retry calculation worker</button></div>}
    {isPerformanceTracingEnabled() && <button type="button" className="notice" onClick={() => void downloadPerformanceTrace('calculator')}>Export performance trace</button>}
    <span className="visually-hidden" role="status" aria-live="polite" aria-label={calculationIndicatorLabel} data-calculation-state={calculationComplete ? 'complete' : calculationBusy ? 'busy' : 'waiting'}>{calculationIndicatorLabel}</span><CalculatorDialog />{tooltipsRequested && <Suspense fallback={null}><SettingTooltip /></Suspense>}<div className="calculator-layout">
        <nav id="calculator-compact-tabs-panel" className={`calculator-tabs${compactPanel === 'tabs' ? ' calculator-tabs--compact-open' : ''}`} aria-label="Calculator tabs" role="tablist" onPointerDownCapture={(event) => { if (tabMenu && !(event.target as HTMLElement).closest('.calculator-tab-menu')) setTabMenu(null); }} onClick={(event) => event.stopPropagation()}>

          <div className={`calculator-tab-list${draggedTabId ? ' calculator-tab-list--dragging' : ''}`}>
          {workspace.tabs.map((tab) => { const displayName = tabLabel(tab); return <div className={`calculator-tab-wrapper${draggedTabId === tab.id ? ' calculator-tab-wrapper--dragging' : ''}`} data-tab-id={tab.id} key={tab.id} onPointerDown={(event) => handleTabPointerDown(event, tab.id)} onPointerEnter={() => handleTabPointerEnter(tab.id)}>
            {renamingTabId === tab.id ? <form className="calculator-tab-rename" onSubmit={(event) => { event.preventDefault(); finishRename(); }}><input aria-label="Tab name" value={renameValue} data-tooltip="Rename the title. Stats, profile names, and chance update automatically. Enter saves; Escape cancels." onChange={(event) => setRenameValue(event.target.value.split(/\r?\n/)[0]!)} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") { event.preventDefault(); cancelRename(); } }} autoFocus /><button type="submit" disabled={!renameValue.trim()}>Save</button></form> : <><button type="button" role="tab" aria-label={displayName.replaceAll("\n", " ")} aria-selected={tab.id === activeTab.id} className={`calculator-tab${tab.id === activeTab.id ? ' calculator-tab--active' : ''}`} data-tooltip={`${displayName} · ${tab.mode === 'shoot' ? tab.shoot.attacks.filter(attack => attack.enabled).length + ' enabled attacks' : tab.fight.fights.filter(fight => fight.enabled).length + ' enabled fights'}`} onClick={() => selectTab(tab.id)} onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setDraggedTabId(null); setRenamingTabId(null); setTabMenu({ tabId: tab.id }); }} onKeyDown={(event) => { if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) { event.preventDefault(); setDraggedTabId(null); setRenamingTabId(null); setTabMenu({ tabId: tab.id }); } }}><span className="calculator-tab-title"><span className={`calculator-tab-icon calculator-tab-icon--${tab.mode}`} aria-hidden="true"><CalculatorToggleIcon name={tab.mode} /></span><span className="calculator-tab-label">{displayName.split("\n").slice(0, 3).map((line, index) => <span className="calculator-tab-label-line" key={index}>{index > 0 ? "\n" : ""}{index === 0 ? line.split(/(<?\d+(?:\.\d+)?%)$/).map((part, partIndex) => partIndex === 1 ? <span className="calculator-tab-probability" key={partIndex}>{part}</span> : part) : line}</span>)}</span></span></button><button type="button" className="calculator-tab-close" data-tab-close="true" aria-label={`Close ${displayName.replaceAll('\n', ' ')}`} data-tooltip="Close calculator" disabled={workspace.tabs.length === 1} onClick={() => closeTab(tab.id)}><CalculatorToggleIcon name="cancel" /></button></>}
            {tabMenu?.tabId === tab.id && <div className="calculator-tab-menu" role="menu"><button type="button" role="menuitem" onClick={() => beginRename(tab)}>Rename</button><button type="button" role="menuitem" onClick={() => duplicateTab(tab)}>Duplicate</button></div>}
          </div>; })}
          <button type="button" className="calculator-add-tab" aria-label="Add calculator tab" onClick={addTab}>+ <span>New calculator</span></button>
          </div>
      </nav>
      <div id="calculator-compact-dice-panel" className={`calculator-dice-host${compactPanel === 'dice' ? ' calculator-dice-host--compact-open' : ''}`} onClick={(event) => event.stopPropagation()}><Suspense fallback={<div style={{ minHeight: 130 }} />}><DiceProbabilityToy /></Suspense></div>
      <section className="calculator-main" aria-label="Calculator workspace" tabIndex={compactMain ? 0 : undefined}><div className="calculator-compact-toolbar"><button type="button" aria-controls="calculator-compact-tabs-panel" aria-expanded={compactPanel === 'tabs'} onClick={(event) => { event.stopPropagation(); setCompactPanel((current) => current === 'tabs' ? null : 'tabs'); }}>Tabs</button><button type="button" aria-controls="calculator-compact-dice-panel" aria-expanded={compactPanel === 'dice'} onClick={(event) => { event.stopPropagation(); setCompactPanel((current) => current === 'dice' ? null : 'dice'); }} aria-label="Dice Probability"><span className="calculator-dice-label-long">Dice Probability</span><span className="calculator-dice-label-short" aria-hidden="true">Dice</span></button><span className="calculator-compact-active-tab" title={tabLabel(activeTab).replaceAll('\n', ' ')}>{compactSummary}{compactDisplay?.mode === 'shoot' && <> <span className="calculator-toolbar-health" aria-label="expected health" role="img" style={{ maskImage: `url("${healthIcon}")`, WebkitMaskImage: `url("${healthIcon}")` }} /></>}</span><span className="calculator-toolbar-utilities" ref={notifyToolbarChanged}><span id="calculator-settings-slot" /><span id="calculator-help-slot" /></span></div>

        <section className="calculator-section calculator-attacks-zone" aria-label="Attack inputs"><h2 className="visually-hidden">{activeTab.mode === 'shoot' ? 'Shooting calculator' : 'Fighting calculator'}</h2>{persistenceError && <p className="notice notice--error" role="alert">Calculator changes are available in memory, but could not be saved: {persistenceError}</p>}{activeTab.mode === 'shoot' ? <ShootCalculatorForm firstSectionHeader={firstSectionHeader} tab={activeTab} weapons={weapons} targets={targets} onSaveWeapon={(name, profile) => saveWeapon('shoot', name, profile)} onSaveTarget={saveTarget} onRenameWeapon={renameWeapon} onDeleteWeapon={deleteWeapon} onRenameTarget={renameTarget} onDeleteTarget={deleteTarget} onChange={updateActiveTab} /> : <FightCalculatorForm firstSectionHeader={firstSectionHeader} tab={activeTab} weapons={weapons} onSaveWeapon={(name, profile, operativeHealth) => saveWeapon('fight', name, profile, operativeHealth)} onRenameWeapon={renameWeapon} onDeleteWeapon={deleteWeapon} onChange={updateActiveTab} />}</section>
        <aside className="calculator-results-zone" aria-label="Calculator results">{calculationStatus && <div className="calculator-calculation-status" role="status" aria-live="polite">{calculationStatus}</div>}<Suspense fallback={null}><CalculatorResults result={visibleResult} tab={activeTab} /></Suspense></aside>
      </section>
    </div>
  </main>;
}


