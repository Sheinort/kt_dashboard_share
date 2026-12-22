import type { UiSettings } from './settings-types';

function normalizedShortcutKey(key: string): string {
  if (key === ' ') return 'Space';
  if (key === '+') return 'Plus';
  return key.length === 1 ? key.toUpperCase() : key;
}

const RESERVED_NAVIGATION_KEYS = new Set(['escape', 'esc', 'tab', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'home', 'end', 'pageup', 'pagedown']);

export function isReservedNavigationKey(key: string): boolean {
  return RESERVED_NAVIGATION_KEYS.has(key.toLowerCase());
}

export function parseShortcut(shortcut: string): { key: string; ctrl: boolean; alt: boolean; shift: boolean; meta: boolean } | null {
  const parts = shortcut.split('+');
  if (parts.length < 2 || parts.some((part) => !part || part.trim() !== part)) return null;
  const key = parts.at(-1);
  if (!key || isReservedNavigationKey(key)) return null;
  const modifiers = new Set(parts.slice(0, -1).map((part) => part.toLowerCase()));
  if ([...modifiers].some((modifier) => !['ctrl', 'alt', 'shift', 'meta'].includes(modifier))) return null;
  if (modifiers.size !== parts.length - 1) return null;
  return {
    key: normalizedShortcutKey(key),
    ctrl: modifiers.has('ctrl'),
    alt: modifiers.has('alt'),
    shift: modifiers.has('shift'),
    meta: modifiers.has('meta'),
  };
}

export function shortcutFromKeyboardEvent(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): string | null {
  if (!(event.ctrlKey || event.altKey || event.shiftKey || event.metaKey)) return null;
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key) || isReservedNavigationKey(event.key)) return null;
  const key = normalizedShortcutKey(event.key);
  const modifiers = [
    event.ctrlKey ? 'Ctrl' : '',
    event.altKey ? 'Alt' : '',
    event.shiftKey ? 'Shift' : '',
    event.metaKey ? 'Meta' : '',
  ].filter(Boolean);
  return [...modifiers, key].join('+');
}

export function shortcutConflicts(settings: UiSettings): boolean {
  const common = settings.bindings.common;
  if (common.stepUpModifier === common.stepDownModifier) return true;
  const dashboard = settings.bindings.dashboard;
  const dashAdd = parseShortcut(dashboard.addMatch);
  const dashCalculator = parseShortcut(dashboard.openCalculator);
  const calcNewTab = parseShortcut(settings.bindings.calculator.newTab);
  if (!dashAdd || !dashCalculator || !calcNewTab) return true;
  const same = (left: NonNullable<typeof dashAdd>, right: NonNullable<typeof dashAdd>) => left.key.toLowerCase() === right.key.toLowerCase()
    && left.ctrl === right.ctrl && left.alt === right.alt && left.shift === right.shift && left.meta === right.meta;
  // Dashboard and calculator actions are in separate windows/contexts, so Ctrl+N
  // can remain the default for both.
  return same(dashAdd, dashCalculator);
}
