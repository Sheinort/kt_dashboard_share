type ShortcutEvent = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

export function configuredShortcutMatchesEvent(shortcut: string, event: ShortcutEvent): boolean {
  const parts = shortcut.toLowerCase().split('+');
  const key = parts.pop();
  const pressed = event.key === ' ' ? 'space' : event.key === '+' ? 'plus' : event.key.toLowerCase();
  return !!key && parts.length > 0 && key === pressed
    && event.ctrlKey === parts.includes('ctrl')
    && event.altKey === parts.includes('alt')
    && event.shiftKey === parts.includes('shift')
    && event.metaKey === parts.includes('meta');
}

export function isTextEditingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches('input,textarea,select'));
}
