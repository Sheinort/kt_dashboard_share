/** Give the wheel button the same activation behavior as the primary button. */
export function installMiddleClick(document: Document): () => void {
  const preventAutoScroll = (event: MouseEvent) => {
    if (event.button === 1) event.preventDefault();
  };
  const activate = (event: MouseEvent) => {
    if (event.button !== 1) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('button, input, select, textarea, a, label, [role="button"], [role="tab"]') : null;
    if (!target || target.matches(':disabled') || target.getAttribute('aria-disabled') === 'true') return;
    const options = { bubbles: true, cancelable: true, button: 0, clientX: event.clientX, clientY: event.clientY, ctrlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey, metaKey: event.metaKey };
    if (target.dispatchEvent(new MouseEvent('mousedown', options))) target.focus();
    target.dispatchEvent(new MouseEvent('mouseup', options));
    target.dispatchEvent(new MouseEvent('click', options));
    if (target instanceof HTMLSelectElement && typeof target.showPicker === 'function') {
      try { target.showPicker(); } catch { /* Hosts without native picker activation keep normal focus/click behavior. */ }
    }
  };
  document.addEventListener('mousedown', preventAutoScroll, true);
  document.addEventListener('auxclick', activate, true);
  return () => {
    document.removeEventListener('mousedown', preventAutoScroll, true);
    document.removeEventListener('auxclick', activate, true);
  };
}
