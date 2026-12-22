function normalizedShortcutKey(key: string): string {
  if (key === ' ') return 'Space';
  if (key === '+') return 'Plus';
  return key.length === 1 ? key.toUpperCase() : key;
}

export function shortcutMatchesEvent(shortcut: string, event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): boolean {
  const parts = shortcut.split('+');
  if (parts.length < 2) return false;
  const key = parts.pop();
  const modifiers = parts.map((part) => part.toLowerCase());
  if (!key || modifiers.some((modifier) => !['ctrl', 'alt', 'shift', 'meta'].includes(modifier)) || new Set(modifiers).size !== modifiers.length) return false;
  return normalizedShortcutKey(event.key).toLowerCase() === normalizedShortcutKey(key).toLowerCase()
    && event.ctrlKey === modifiers.includes('ctrl')
    && event.altKey === modifiers.includes('alt')
    && event.shiftKey === modifiers.includes('shift')
    && event.metaKey === modifiers.includes('meta');
}
