import { tooltipIsEditing, tooltipEntryBounds } from './tooltip-entry';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cursorTooltipPosition, tooltipPosition } from './tooltip-placement';

export type TooltipDescription = { normal: string; steps?: string };
type Active = { element: HTMLElement; label: string; description?: TooltipDescription; cursor?: boolean };

const HOVER_DELAY_MS = 1750;
const TOUCH_LONG_PRESS_DELAY_MS = 3000;

/** Both windows share ownership, placement and rendering; combat help stays lazy. */
export default function Tooltip({ describe }: { describe?: (label: string, element: HTMLElement) => TooltipDescription | undefined }) {
  const id = useId(), popup = useRef<HTMLDivElement>(null);
  const cursor = useRef<{ x: number; y: number } | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [position, setPosition] = useState({ left: 8, top: 8 });
  useEffect(() => {
    const x = Number(document.documentElement.dataset.tooltipX), y = Number(document.documentElement.dataset.tooltipY);
    if (Number.isFinite(x) && Number.isFinite(y)) cursor.current = { x, y };
    let owner: HTMLElement | null = null, hovered: HTMLElement | null = null, keyboardFocus: HTMLElement | null = null;
    let pointer = document.documentElement.dataset.tooltipInput === 'pointer', timer: ReturnType<typeof setTimeout> | undefined;
    let touch: { id: number; x: number; y: number; element: HTMLElement; revealed: boolean } | null = null;
    let suppressMouseUntil = 0, suppressTouchClick: HTMLElement | null = null;
    const close = () => { clearTimeout(timer); owner = null; setActive(null); };
    const target = (event: Event) => event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-setting-tooltip], [data-tooltip]') : null;
    const show = (element: HTMLElement, immediate = false) => {
      clearTimeout(timer); owner = element;
      const reveal = () => {
        if (tooltipIsEditing(element) || !element.isConnected || (hovered !== element && keyboardFocus !== element)) return close();
        const label = element.dataset.settingTooltip ?? element.dataset.tooltip ?? '';
        setActive({ element, label, description: describe?.(label, element), cursor: pointer && !!cursor.current && element.dataset.tooltipProbability === 'true' });
      };
      if (immediate || element.dataset.tooltipProbability === 'true') reveal(); else timer = setTimeout(reveal, HOVER_DELAY_MS);
    };
    const over = (event: Event) => { if (Date.now() < suppressMouseUntil) return; cursor.current = { x: (event as MouseEvent).clientX, y: (event as MouseEvent).clientY }; pointer = true; keyboardFocus = null; const element = target(event); if (!element) { hovered = null; close(); } else if (element !== hovered) { hovered = element; show(element); } };
    const out = (event: Event) => {
      if (Date.now() < suppressMouseUntil) return;
      const related = (event as MouseEvent).relatedTarget;
      if (hovered && related instanceof Node && hovered.contains(related)) return;
      hovered = null;
      if (keyboardFocus) show(keyboardFocus, true); else close();
    };
    const focus = (event: Event) => { const element = target(event); if (element && tooltipIsEditing(element)) return close(); if (!pointer && element) { keyboardFocus = element; show(element, true); } };
    const blur = () => { keyboardFocus = null; if (hovered) show(hovered); else close(); };
    const move = (event: Event) => { if (Date.now() < suppressMouseUntil) return; cursor.current = { x: (event as MouseEvent).clientX, y: (event as MouseEvent).clientY }; if (owner?.dataset.tooltipProbability === 'true' && hovered === owner && popup.current) { const next = cursorTooltipPosition(cursor.current, popup.current.getBoundingClientRect(), { width: innerWidth, height: innerHeight }, tooltipEntryBounds()); if (next) setPosition(next); else close(); } pointer = true; if (keyboardFocus) { keyboardFocus = null; hovered = target(event); if (hovered) show(hovered, true); else close(); } };
    const down = (event: PointerEvent) => {
      pointer = true; keyboardFocus = null; touch = null; suppressTouchClick = null; close();
      if (event.pointerType !== 'touch' || !document.querySelector('.calculator-workspace')) return;
      suppressMouseUntil = Date.now() + 1200;
      const element = target(event);
      if (!element) return;
      hovered = element;
      touch = { id: event.pointerId, x: event.clientX, y: event.clientY, element, revealed: false };
      const revealTouch = () => {
        if (!touch || touch.element !== element || tooltipIsEditing(element) || !element.isConnected) return;
        touch.revealed = true;
        suppressTouchClick = element;
        show(element, true);
      };
      if (element.dataset.tooltipProbability === 'true') revealTouch();
      else timer = setTimeout(revealTouch, TOUCH_LONG_PRESS_DELAY_MS);
    };
    const touchMove = (event: PointerEvent) => {
      if (touch?.id === event.pointerId && Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 10) {
        touch = null; hovered = null; suppressTouchClick = null; close();
      }
    };
    const touchEnd = (event: PointerEvent) => {
      if (!touch || touch.id !== event.pointerId) return;
      suppressMouseUntil = Date.now() + 1200;
      if (!touch.revealed || event.type === 'pointercancel') { hovered = null; suppressTouchClick = null; close(); }
      touch = null;
    };
    const suppressClick = (event: MouseEvent) => {
      if (suppressTouchClick && event.target instanceof Node && suppressTouchClick.contains(event.target)) {
        event.preventDefault(); event.stopPropagation(); suppressTouchClick = null;
      }
    };
    const key = (event: KeyboardEvent) => { pointer = false; if (event.key === 'Escape') { hovered = null; keyboardFocus = null; close(); } };
    const scroll = () => { if (keyboardFocus) setActive(value => value ? { ...value } : null); else { hovered = null; close(); } };
    const refresh = (event: Event) => { const element = target(event); if (element && (element === hovered || element === keyboardFocus)) show(element, !!keyboardFocus); };
    const windowBlur = () => { hovered = null; keyboardFocus = null; close(); };
    const observer = new MutationObserver(() => {
      if (owner && (tooltipIsEditing(owner) || !owner.isConnected)) close();
      else if (owner && activeLabelChanged(owner)) show(owner, true);
    });
    let previousLabel = '';
    const activeLabelChanged = (element: HTMLElement) => {
      const value = element.dataset.settingTooltip ?? element.dataset.tooltip ?? '';
      if (value === previousLabel) return false;
      previousLabel = value; return true;
    };
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-tooltip', 'data-setting-tooltip', 'aria-expanded'] });
    document.addEventListener('mousemove', move); document.addEventListener('mouseover', over); document.addEventListener('mouseout', out);
    document.addEventListener('focusin', focus); document.addEventListener('focusout', blur);
    document.addEventListener('pointerdown', down, true); document.addEventListener('pointermove', touchMove, true);
    document.addEventListener('pointerup', touchEnd, true); document.addEventListener('pointercancel', touchEnd, true);
    document.addEventListener('click', suppressClick, true); window.addEventListener('keydown', key, true);
    document.addEventListener('input', refresh); document.addEventListener('change', refresh);
    window.addEventListener('scroll', scroll, true); window.addEventListener('resize', scroll); window.addEventListener('blur', windowBlur);
    const focused = document.activeElement;
    if (!pointer && focused instanceof HTMLElement && focused.matches('[data-setting-tooltip], [data-tooltip]')) { keyboardFocus = focused; show(focused, true); }
    else {
      const initial = Array.from(document.querySelectorAll<HTMLElement>('[data-tooltip]:hover, [data-setting-tooltip]:hover')).at(-1);
      if (initial) { pointer = true; hovered = initial; show(initial); }
    }
    return () => {
      close(); observer.disconnect();
      document.removeEventListener('mousemove', move); document.removeEventListener('mouseover', over); document.removeEventListener('mouseout', out);
      document.removeEventListener('focusin', focus); document.removeEventListener('focusout', blur);
      document.removeEventListener('pointerdown', down, true); document.removeEventListener('pointermove', touchMove, true);
      document.removeEventListener('pointerup', touchEnd, true); document.removeEventListener('pointercancel', touchEnd, true);
      document.removeEventListener('click', suppressClick, true); window.removeEventListener('keydown', key, true);
      document.removeEventListener('input', refresh); document.removeEventListener('change', refresh);
      window.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', scroll); window.removeEventListener('blur', windowBlur);
    };
  }, [describe]);
  useLayoutEffect(() => {
    if (!active || !popup.current) return;
    const rect = active.element.getBoundingClientRect(), bounds = popup.current.getBoundingClientRect();
    const previous = active.element.getAttribute('aria-describedby');
    active.element.setAttribute('aria-describedby', `${previous ?? ''} ${id}`.trim());
    const next = active.cursor && cursor.current ? cursorTooltipPosition(cursor.current, bounds, { width: innerWidth, height: innerHeight }, tooltipEntryBounds()) : tooltipPosition(rect, bounds, { width: innerWidth, height: innerHeight }, [rect, ...tooltipEntryBounds()]);
    if (next) setPosition(next); else setActive(null);
    return () => { if (previous === null) active.element.removeAttribute('aria-describedby'); else active.element.setAttribute('aria-describedby', previous); };
  }, [active, id]);
  const probability = active?.element.dataset.tooltipProbability ? active.label.match(/^(.*?)(\d+(?:\.\d+)?%)$/) : null;
  return active ? createPortal(<div ref={popup} id={id} role="tooltip" className="setting-tooltip" style={position}><p>{probability ? <>{probability[1]}<strong className="setting-tooltip-probability">{probability[2]}</strong></> : active.label}</p>{active.description && <p>{active.description.normal}</p>}{active.description?.steps && <p><em>{active.description.steps}</em></p>}</div>, document.body) : null;
}
