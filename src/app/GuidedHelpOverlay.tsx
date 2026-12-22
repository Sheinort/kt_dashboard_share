import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { HelpSurface, OutlinePadding } from './GuidedHelp';
import { helpTours } from './help-tour-content';

export type GuidedHelpOverlayProps = { surface: HelpSurface; dialogId: string; onClose: () => void };
type Box = { left: number; top: number; right: number; bottom: number };
type TargetState = 'visible' | 'outside' | 'unavailable';
type Target = { elements: Element[]; box: Box | null; state: TargetState; highlight?: Box | null };
const floatingControls = '.app-settings-button, .guided-help-toggle:not(.guided-help-toggle--covered)';
const pointerFocusClass = 'guided-help-toggle--pointer-focus';
const pointerFocusKeyHandlers = new WeakMap<HTMLButtonElement, (event: KeyboardEvent) => void>();
const outlinePadding = 12;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function clearPointerFocus(launcher: HTMLButtonElement) {
  launcher.classList.remove(pointerFocusClass);
  const handler = pointerFocusKeyHandlers.get(launcher);
  if (handler) {
    launcher.removeEventListener('keydown', handler);
    pointerFocusKeyHandlers.delete(launcher);
  }
}
function markPointerFocus(launcher: HTMLButtonElement) {
  launcher.classList.add(pointerFocusClass);
  if (pointerFocusKeyHandlers.has(launcher)) return;
  const handler = () => clearPointerFocus(launcher);
  pointerFocusKeyHandlers.set(launcher, handler);
  // Keep the restored pointer focus quiet until the user resumes keyboard navigation.
  launcher.addEventListener('keydown', handler, { once: true });
}
function isKeyboardFocused(element: Element): boolean {
  try { return element.matches(':focus-visible'); }
  catch { return false; }
}
function isPointerHovered(element: Element): boolean {
  try { return element.matches(':hover'); }
  catch { return false; }
}

/** A selector may span roots. Never frame the covered launcher or the tour's own explanation. */
function queryTargets(selector: string): Element[] {
  const targets: Element[] = [];
  try {
    let remaining = 80;
    for (const element of document.querySelectorAll(selector)) {
      if (--remaining < 0) break;
      if (element.closest('.guided-help-toggle--covered, [hidden], [aria-hidden="true"]')) continue;
      if (element.closest('.guided-help-dialog') && !element.matches('.guided-help-toggle')) continue;
      targets.push(element);
    }
  } catch { /* Invalid or no-longer-supported selectors are explicitly unavailable. */ }
  return targets;
}
function union(a: Box | null, b: Box): Box {
  return a ? { left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) } : b;
}
function intersect(a: Box, b: Box): Box | null {
  const result = { left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) };
  return result.right > result.left && result.bottom > result.top ? result : null;
}

/** Compact results use display:contents. Union real child bounds with a fixed walk budget. */
function renderedBox(element: Element, budget = { remaining: 80 }, outerBounds = false): Box | null {
  if (--budget.remaining < 0) return null;
  const style = getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || style.opacity === '0') return null;
  if (style.display !== 'contents') {
    const rect = element.getBoundingClientRect();
    if (outerBounds) return rect.right > rect.left && rect.bottom > rect.top
      ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : null;
    // Frame the content, not uneven layout padding or separators on the host.
    const pixels = (value: string) => Number.parseFloat(value) || 0;
    const box = {
      left: rect.left + pixels(style.paddingLeft) + pixels(style.borderLeftWidth),
      top: rect.top + pixels(style.paddingTop) + pixels(style.borderTopWidth),
      right: rect.right - pixels(style.paddingRight) - pixels(style.borderRightWidth),
      bottom: rect.bottom - pixels(style.paddingBottom) - pixels(style.borderBottomWidth),
    };
    return box.right > box.left && box.bottom > box.top ? box : null;
  }
  let box: Box | null = null;
  for (const child of element.children) {
    if (budget.remaining <= 0) break;
    const next = renderedBox(child, budget, outerBounds);
    if (next) box = union(box, next);
  }
  return box;
}
function locate(element: Element, budget: { remaining: number }, outerBounds = false): Pick<Target, 'box' | 'state'> {
  if (!element.isConnected) return { box: null, state: 'unavailable' };
  let box = renderedBox(element, budget, outerBounds);
  if (!box) return { box: null, state: 'unavailable' };
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || style.opacity === '0') return { box: null, state: 'unavailable' };
    const clipX = /auto|scroll|hidden|clip/.test(style.overflowX || style.overflow);
    const clipY = /auto|scroll|hidden|clip/.test(style.overflowY || style.overflow);
    if (style.display !== 'contents' && (clipX || clipY)) {
      const rect = parent.getBoundingClientRect();
      box = intersect(box, { left: clipX ? rect.left : box.left, right: clipX ? rect.right : box.right, top: clipY ? rect.top : box.top, bottom: clipY ? rect.bottom : box.bottom });
      if (!box) return { box: null, state: 'outside' };
    }
  }
  box = intersect(box, { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight });
  return { box, state: box ? 'visible' : 'outside' };
}
function locateTargets(elements: Element[], outerBounds = false): Target {
  const budget = { remaining: 80 };
  let box: Box | null = null;
  let state: TargetState = 'unavailable';
  for (const element of elements) {
    const next = locate(element, budget, outerBounds);
    if (next.box) { box = union(box, next.box); state = 'visible'; }
    else if (next.state === 'outside' && state === 'unavailable') state = 'outside';
  }
  return { elements, box, state };
}

function paddedHighlight(box: Box | null, desiredPadding: OutlinePadding = outlinePadding): Box | null {
  if (!box) return null;
  if (typeof desiredPadding === 'number') {
    // Preserve the existing uniform inset for tours that request a single value.
    const padding = Math.max(0, Math.min(desiredPadding, box.left - 6, box.top - 6,
      window.innerWidth - 6 - box.right, window.innerHeight - 6 - box.bottom));
    return { left: box.left - padding, top: box.top - padding, right: box.right + padding, bottom: box.bottom + padding };
  }
  // Each axis retains its own breathing room: a nearby vertical edge must not
  // remove useful horizontal padding (or vice versa).
  const horizontal = Math.max(0, Math.min(desiredPadding.horizontal, box.left - 6,
    window.innerWidth - 6 - box.right));
  const vertical = Math.max(0, Math.min(desiredPadding.vertical, box.top - 6,
    window.innerHeight - 6 - box.bottom));
  return { left: box.left - horizontal, top: box.top - vertical,
    right: box.right + horizontal, bottom: box.bottom + vertical };
}

function compactToolbarBounds(): DOMRect | null {
  const toolbar = document.querySelector<HTMLElement>('.calculator-compact-toolbar');
  if (!toolbar) return null;
  const style = getComputedStyle(toolbar);
  if (style.display === 'none' || style.visibility === 'hidden') return null;
  const bounds = toolbar.getBoundingClientRect();
  return bounds.width > 0 && bounds.height > 0 ? bounds : null;
}

/** Prefer an immediately adjacent side; only overlap when no side fits the viewport. */
function placePanel(panel: HTMLElement, target: Box | null) {
  const margin = 12;
  const toolbar = compactToolbarBounds();
  const topMargin = toolbar ? Math.max(margin, toolbar.bottom + 8) : margin;
  const gap = 12;
  const right = window.innerWidth - margin;
  const styles = getComputedStyle(panel);
  const pixelToken = (name: string, fallback: number) => {
    const value = Number.parseFloat(styles.getPropertyValue(name));
    return Number.isFinite(value) ? value : fallback;
  };
  const floatingEdge = pixelToken('--ui-floating-edge', margin);
  const floatingHeight = pixelToken('--ui-floating-control-height', 34);
  // Keep the panel above the floating Help row, with a clear lane between.
  const bottom = toolbar ? window.innerHeight - margin : window.innerHeight - floatingEdge - floatingHeight - gap;
  panel.style.maxHeight = `${Math.max(0, bottom - topMargin)}px`;
  let bounds = panel.getBoundingClientRect();
  const width = bounds.width;
  let height = bounds.height;
  let left = margin;
  let top = topMargin;
  let placement = 'unavailable';
  if (target) {
    if (target.right + gap + width <= right) {
      left = target.right + gap; top = (target.top + target.bottom - height) / 2; placement = 'right';
    } else if (target.left - gap - width >= margin) {
      left = target.left - gap - width; top = (target.top + target.bottom - height) / 2; placement = 'left';
    } else {
      const below = bottom - target.bottom - gap;
      const above = target.top - gap - topMargin;
      if (Math.max(below, above) >= Math.min(height, 180)) {
        placement = below >= above ? 'below' : 'above';
        panel.style.maxHeight = `${Math.min(height, Math.max(below, above))}px`;
        bounds = panel.getBoundingClientRect();
        height = bounds.height;
        left = (target.left + target.right - width) / 2;
        top = placement === 'below' ? target.bottom + gap : target.top - gap - height;
      } else {
        // Constrained windows still show context rather than covering the entire area.
        panel.style.maxHeight = `${Math.max(0, (bottom - topMargin) * 0.55)}px`;
        bounds = panel.getBoundingClientRect();
        height = bounds.height;
        const candidates = [
          { left: target.right + gap, top: target.top, side: 'right' },
          { left: target.left - width - gap, top: target.top, side: 'left' },
          { left: target.left, top: target.bottom + gap, side: 'below' },
          { left: target.left, top: target.top - height - gap, side: 'above' },
        ].map(candidate => {
          const x = clamp(candidate.left, margin, Math.max(margin, right - width));
          const y = clamp(candidate.top, topMargin, Math.max(topMargin, bottom - height));
          const overlap = intersect({ left: x, top: y, right: x + width, bottom: y + height }, target);
          const area = overlap ? (overlap.right - overlap.left) * (overlap.bottom - overlap.top) : 0;
          return { left: x, top: y, side: candidate.side, score: area + Math.abs(x - candidate.left) + Math.abs(y - candidate.top) };
        });
        const closest = candidates.sort((a, b) => a.score - b.score)[0]!;
        left = closest.left; top = closest.top; placement = closest.side;
      }
    }
  }
  panel.dataset.placement = placement;
  panel.style.left = `${clamp(left, margin, Math.max(margin, right - width))}px`;
  panel.style.top = `${clamp(top, topMargin, Math.max(topMargin, bottom - height))}px`;
}

export default function GuidedHelpOverlay({ surface, dialogId, onClose }: GuidedHelpOverlayProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLElement>(null);
  const textContent = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const navigation = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const originalScroll = useRef(new Map<Element, { left: number; top: number }>());
  const pointerIntent = useRef(false);
  const [index, setIndex] = useState(0);
  const [target, setTarget] = useState<Target>({ elements: [], box: null, state: 'unavailable' });
  const steps = helpTours[surface];
  const step = steps[index];

  useLayoutEffect(() => {
    const node = dialog.current!;
    const windowScroll = { left: window.scrollX, top: window.scrollY };
    const launcher = [...document.querySelectorAll<HTMLButtonElement>('.guided-help-toggle')]
      .find(button => button.getAttribute('aria-controls') === dialogId && !node.contains(button));
    const positions = originalScroll.current;
    if (launcher) {
      // The parent keeps DOM focus restoration; :focus-visible distinguishes a keyboard
      // activation from a pointer activation without suppressing keyboard focus globally.
      const active = document.activeElement;
      pointerIntent.current = active === launcher
        ? !isKeyboardFocused(launcher)
        : isPointerHovered(launcher) && (!(active instanceof Element) || !isKeyboardFocused(active));
      if (pointerIntent.current) markPointerFocus(launcher);
      else clearPointerFocus(launcher);
    }
    const clearPointerFocusOnKeyboard = () => {
      pointerIntent.current = false;
      if (launcher) clearPointerFocus(launcher);
    };
    const markPointerFocusOnPointer = () => {
      pointerIntent.current = true;
      if (launcher) markPointerFocus(launcher);
    };
    node.addEventListener('keydown', clearPointerFocusOnKeyboard);
    node.addEventListener('pointerdown', markPointerFocusOnPointer);
    node.showModal();
    return () => {
      node.removeEventListener('keydown', clearPointerFocusOnKeyboard);
      node.removeEventListener('pointerdown', markPointerFocusOnPointer);
      if (node.open) node.close();
      for (const [element, position] of positions) {
        if (!element.isConnected) continue;
        if (typeof element.scrollTo === 'function') element.scrollTo({ ...position, behavior: 'instant' });
        else { element.scrollLeft = position.left; element.scrollTop = position.top; }
      }
      positions.clear();
      window.scrollTo({ ...windowScroll, behavior: 'instant' });
      queueMicrotask(() => {
        if (!node.open && launcher?.isConnected) {
          // Reapply after the parent's covered-state class update, then retain DOM focus restore.
          if (pointerIntent.current) markPointerFocus(launcher);
          else clearPointerFocus(launcher);
          launcher.focus({ preventScroll: true });
        }
      });
    };
  }, [dialogId]);

  useLayoutEffect(() => {
    if (!step) return;
    const node = dialog.current!;
    const textPanel = panel.current!;
    if (textContent.current) textContent.current.scrollTop = 0;
    const initialHosts = queryTargets(step.target);
    for (const host of initialHosts) {
      for (let ancestor = host.parentElement; ancestor; ancestor = ancestor.parentElement) {
        if (!originalScroll.current.has(ancestor)) originalScroll.current.set(ancestor, { left: ancestor.scrollLeft, top: ancestor.scrollTop });
      }
    }
    // Fixed floating controls need no scrolling, especially across the app and modal roots.
    initialHosts.find(host => getComputedStyle(host).position !== 'fixed')
      ?.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'instant' });
    heading.current?.focus({ preventScroll: true });
    let frame: number | null = null;
    let disposed = false;
    const observed = new Set<Element>();
    const schedule = () => {
      if (frame !== null || disposed) return;
      frame = requestAnimationFrame(() => { frame = null; measure(); });
    };
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    const measure = () => {
      if (disposed) return;
      const hosts = queryTargets(step.target);
      const elements = step.contentTarget ? hosts.flatMap(host => {
        const content = host.querySelector(step.contentTarget!);
        return content ? [content] : [];
      }) : hosts;
      const next = locateTargets(elements, step.targetBounds === 'border-box');
      const boundaryElements = step.outlineRightBoundary ? queryTargets(step.outlineRightBoundary) : [];
      const boundary = boundaryElements.length ? locateTargets(boundaryElements, true).box : null;
      const analytics = surface === 'calculator' && step.target === '.calculator-results-zone';
      const controls = analytics ? locateTargets(queryTargets(floatingControls), true) : null;
      let area = next.box;
      if (area && controls?.box) {
        // Analytics alone stops before the floating controls, retaining the usual 12px
        // outline padding and an additional 8px clear lane above the buttons.
        const toolbar = compactToolbarBounds();
        area = toolbar
          ? intersect(area, { ...area, top: toolbar.bottom + outlinePadding + 8 })
          : intersect(area, { ...area, bottom: controls.box.top - outlinePadding - 8 });
      }
      let highlight = paddedHighlight(area, step.outlinePadding);
      if (highlight && boundary && area) {
        // Preserve the complete target bounds, but let outward right padding stop at
        // an opt-in visual boundary such as the dashboard's history divider.
        const right = Math.max(area.right, Math.min(highlight.right, boundary.right));
        highlight = right > highlight.left ? { ...highlight, right } : null;
      }
      if (analytics && highlight) {
        // The 12px outline normally expands beyond content. When results has a real
        // column box, keep both horizontal edges inside it to clear adjacent gutters.
        // Compact layouts use display:contents; there is no results column boundary
        // there, so preserve the uniform content padding rather than clipping text.
        const region = hosts.find(host => {
          const style = getComputedStyle(host);
          const rect = host.getBoundingClientRect();
          return style.display !== 'contents' && rect.width > 0 && rect.height > 0;
        });
        if (region) {
          const rect = region.getBoundingClientRect();
          const left = Math.max(highlight.left, rect.left + 2);
          const right = Math.min(highlight.right, rect.right - 2);
          highlight = right > left ? { ...highlight, left, right } : null;
        }
      }
      placePanel(textPanel, highlight);
      setTarget({ ...next, highlight });
      const subscriptions = new Set<Element>([textPanel]);
      if (textPanel.firstElementChild) subscriptions.add(textPanel.firstElementChild);
      if (textContent.current) subscriptions.add(textContent.current);
      if (navigation.current) subscriptions.add(navigation.current);
      if (closeButton.current) subscriptions.add(closeButton.current);
      for (const host of [...hosts, ...elements, ...controls?.elements ?? [], ...boundaryElements]) {
        for (let element: Element | null = host; element && element !== document.body; element = element.parentElement) subscriptions.add(element);
      }
      for (const element of observed) if (!subscriptions.has(element)) { resize?.unobserve(element); observed.delete(element); }
      for (const element of subscriptions) if (!observed.has(element)) { resize?.observe(element); observed.add(element); }
    };
    const mutations = new MutationObserver(records => {
      if (records.some(record => !node.contains(record.target)
        || (record.target instanceof Element && record.target.closest('.guided-help-toggle')))) schedule();
    });
    mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'open', 'style'] });
    document.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    measure();
    return () => {
      disposed = true;
      if (frame !== null) cancelAnimationFrame(frame);
      resize?.disconnect();
      mutations.disconnect();
      document.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
    };
  }, [step, surface]);

  const dimRegions: { key: string; style: CSSProperties }[] = target.highlight ? [
    { key: 'top', style: { left: 0, top: 0, width: '100vw', height: target.highlight.top } },
    { key: 'left', style: { left: 0, top: target.highlight.top, width: target.highlight.left, height: target.highlight.bottom - target.highlight.top } },
    { key: 'right', style: { left: target.highlight.right, top: target.highlight.top, width: Math.max(0, window.innerWidth - target.highlight.right), height: target.highlight.bottom - target.highlight.top } },
    { key: 'bottom', style: { left: 0, top: target.highlight.bottom, width: '100vw', height: Math.max(0, window.innerHeight - target.highlight.bottom) } },
  ] : [{ key: 'full', style: { left: 0, top: 0, width: '100vw', height: '100dvh' } }];

  return createPortal(<dialog ref={dialog} id={dialogId} className="guided-help-dialog"
    data-step-target={step?.target} aria-label={`${surface === 'dashboard' ? 'Dashboard' : 'Calculator'} guided help`}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}
    onClose={event => { if (!event.currentTarget.open) onClose(); }}
    onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}
    onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}
    onKeyUp={event => event.stopPropagation()} onKeyPress={event => event.stopPropagation()}>
    <button type="button" className="guided-help-toggle" aria-label="Help" aria-expanded="true" aria-controls={dialogId} onClick={onClose}>
      <span className="guided-help-icon" aria-hidden="true" /><span className="guided-help-label">Help</span>
    </button>
    {dimRegions.map(region => <div key={region.key} className={`guided-help-dim guided-help-dim--${region.key}`} aria-hidden="true" style={region.style} />)}
    {target.highlight && <div className="guided-help-highlight" aria-hidden="true" style={{
      left: target.highlight.left, top: target.highlight.top, width: target.highlight.right - target.highlight.left, height: target.highlight.bottom - target.highlight.top,
    }} />}
    <section ref={panel} className="guided-help-panel" aria-labelledby={`${dialogId}-heading`}>
      <header className="guided-help-heading">
        <h2 ref={heading} id={`${dialogId}-heading`} tabIndex={-1}>{step?.title ?? 'Guided help'}</h2>
        <button ref={closeButton} type="button" className="guided-help-close" aria-label="Close help" onClick={onClose}>
          <span className="guided-help-close-icon" aria-hidden="true" />
        </button>
      </header>
      <div ref={textContent} className="guided-help-text">
        {step ? <>
          <p className="guided-help-summary">{step.summary}</p>
          {target.state !== 'visible' && <p className="guided-help-unavailable">{target.state === 'outside'
            ? 'This area is outside the visible viewport.' : 'This area is unavailable in the current view.'}</p>}
          {step.details.map(detail => <div className="guided-help-detail" key={detail.title}>
            <h3>{detail.title}</h3><p>{detail.text}</p>
          </div>)}
        </> : <p>No guided help is available for this view.</p>}
      </div>
      {step && <footer className="guided-help-footer">
        <nav ref={navigation} className="guided-help-navigation" aria-label="Guided help steps">
          <button type="button" aria-label="Previous step" disabled={index === 0} onClick={() => setIndex(value => Math.max(0, value - 1))}>Previous</button>
          <span className="guided-help-progress" role="status" aria-live="polite">{index + 1} / {steps.length}</span>
          <button type="button" aria-label={index === steps.length - 1 ? 'Finish guided help' : 'Next step'} onClick={() => {
            if (index === steps.length - 1) onClose(); else setIndex(value => value + 1);
          }}>{index === steps.length - 1 ? 'Finish' : 'Next'}</button>
        </nav>
      </footer>}
    </section>
  </dialog>, document.body);
}
