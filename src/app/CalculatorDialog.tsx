import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
type Request = { title: string; value?: string; resolve: (value: string | null) => void };
export function requestCalculatorDialog(title: string, value?: string): Promise<string | null> {
  return new Promise(resolve => document.dispatchEvent(new CustomEvent<Request>('calculator-dialog', { detail: { title, value, resolve } })));
}
export default function CalculatorDialog() {
  const [request, setRequest] = useState<Request | null>(null);
  const [value, setValue] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const receive = (event: Event) => { const next = (event as CustomEvent<Request>).detail; setValue(next.value ?? ''); setRequest(next); };
    document.addEventListener('calculator-dialog', receive);
    return () => document.removeEventListener('calculator-dialog', receive);
  }, []);
  useEffect(() => {
    if (!request) return;
    const previous = document.activeElement as HTMLElement | null;
    const node = dialog.current!;
    if (typeof node.showModal === 'function') node.showModal(); else node.setAttribute('open', '');
    node.querySelector('input')?.select();
    return () => { node.close?.(); previous?.focus(); };
  }, [request]);
  const finish = (result: string | null) => { request?.resolve(result); setRequest(null); };
  return request ? createPortal(<dialog ref={dialog} className="calculator-dialog" aria-label={request.title} onCancel={event => {event.stopPropagation(); event.preventDefault(); finish(null);}}>
    <form onKeyDown={event => event.stopPropagation()} onSubmit={event => {event.stopPropagation(); event.preventDefault(); finish(request.value === undefined ? 'confirmed' : value.trim());}}>
      <h3>{request.title}</h3>
      {request.value !== undefined && <input aria-label="Name" value={value} onChange={event => setValue(event.target.value)} autoFocus />}
      <div className="calculator-dialog-actions"><button type="button" onClick={() => finish(null)}>Cancel</button><button type="submit" disabled={request.value !== undefined && !value.trim()}>{request.value === undefined ? 'Confirm' : 'Save'}</button></div>
    </form>
  </dialog>, document.body) : null;
}
