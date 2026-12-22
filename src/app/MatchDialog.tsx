import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

export default function MatchDialog({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = dialog.current!;
    if (typeof node.showModal === 'function') node.showModal(); else node.setAttribute('open', '');
    const observer = new MutationObserver(() => { const input = node.querySelector<HTMLInputElement>('input'); if (input && !node.contains(document.activeElement)) input.focus(); });
    observer.observe(node, { childList: true, subtree: true });
    node.querySelector<HTMLInputElement>('input')?.focus();
    return () => { observer.disconnect(); node.close?.(); previous?.focus(); };
  }, []);
  const close = () => { if (dialog.current?.querySelector('[aria-busy="true"]')) return; onClose(); };
  return createPortal(<dialog ref={dialog} className="match-dialog" aria-label="Add match" onCancel={event => { event.preventDefault(); close(); }} onClick={event => { if (event.target !== event.currentTarget) return; const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close(); }} onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    if (event.key !== 'Tab') return;
    const nodes = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled), [tabindex="0"]'));
    const first = nodes[0], last = nodes.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }}>{children}</dialog>, document.body);
}
