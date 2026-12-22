import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react';

export type DropdownPlacement = 'bottom' | 'top';

type ClipBounds = { left: number; top: number; right: number; bottom: number };
const CLIPPING_OVERFLOW = new Set(['auto', 'scroll', 'hidden', 'clip']);
const MENU_GAP = 4;
const DEFAULT_MENU_MAX_HEIGHT = 240;

function clippingBounds(element: HTMLElement): ClipBounds {
  const root = document.documentElement;
  const bounds: ClipBounds = {
    left: 0,
    top: 0,
    right: root.clientWidth || window.innerWidth,
    bottom: root.clientHeight || window.innerHeight,
  };

  for (let ancestor = element.parentElement; ancestor && ancestor !== root; ancestor = ancestor.parentElement) {
    const style = window.getComputedStyle(ancestor);
    // display:contents has no clipping box, even if it is present in the DOM tree.
    if (style.display === 'contents') continue;
    const clipX = CLIPPING_OVERFLOW.has(style.overflowX);
    const clipY = CLIPPING_OVERFLOW.has(style.overflowY);
    if (!clipX && !clipY) continue;
    const box = ancestor.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) continue;

    const left = box.left + ancestor.clientLeft;
    const top = box.top + ancestor.clientTop;
    if (clipX) {
      bounds.left = Math.max(bounds.left, left);
      bounds.right = Math.min(bounds.right, left + ancestor.clientWidth);
    }
    if (clipY) {
      bounds.top = Math.max(bounds.top, top);
      bounds.bottom = Math.min(bounds.bottom, top + ancestor.clientHeight);
    }
  }
  return bounds;
}

function reserveFloatingControlRow(bounds: ClipBounds, menu: DOMRect): ClipBounds {
  const toolbar = document.querySelector<HTMLElement>('.calculator-compact-toolbar');
  const style = toolbar && window.getComputedStyle(toolbar);
  const topRow = toolbar && style?.display !== 'none' && style?.visibility !== 'hidden'
    ? toolbar.getBoundingClientRect() : null;
  if (topRow && topRow.width > 0 && topRow.height > 0 && menu.left < topRow.right && menu.right > topRow.left) {
    bounds.top = Math.min(bounds.bottom, Math.max(bounds.top, topRow.bottom + MENU_GAP));
  }
  const summary = document.querySelector<HTMLElement>('.calculator-main .calculator-result-summary');
  const summaryStyle = summary && window.getComputedStyle(summary);
  const summaryBox = summary && summaryStyle?.position === 'sticky' ? summary.getBoundingClientRect() : null;
  if (summaryBox && topRow && summaryBox.top <= topRow.bottom + 1 && summaryBox.width > 0 && menu.left < summaryBox.right && menu.right > summaryBox.left) {
    bounds.top = Math.min(bounds.bottom, Math.max(bounds.top, summaryBox.bottom + MENU_GAP));
  }
  const controls = document.querySelectorAll<HTMLElement>(
    '.app-settings-button, .guided-help-toggle:not(.guided-help-toggle--covered)',
  );
  for (const control of controls) {
    const controlStyle = window.getComputedStyle(control);
    if (controlStyle.display === 'none' || controlStyle.visibility === 'hidden') continue;
    const box = control.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0 || menu.left >= box.right || menu.right <= box.left) continue;
    // The compact toolbar already reserves its top edge; these are its launchers,
    // not a bottom row. Dashboard and desktop controls retain their old behavior.
    if (topRow && topRow.width > 0 && topRow.height > 0 && box.top < topRow.bottom && box.bottom > topRow.top) continue;
    bounds.bottom = Math.min(bounds.bottom, Math.max(bounds.top, box.top - MENU_GAP));
  }
  return bounds;
}

function parsedPixelValue(value: string): number | undefined {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function clearMeasuredStyles(menu: HTMLElement, options: HTMLElement | null): void {
  menu.style.maxHeight = '';
  menu.style.overflowY = '';
  menu.style.width = '';
  menu.style.maxWidth = '';
  menu.style.minWidth = '';
  menu.style.boxSizing = '';
  menu.style.left = '';
  menu.style.right = '';
  if (options) options.style.maxHeight = '';
}

/**
 * Keeps an in-flow popup inside the viewport, clipping ancestors, and the fixed
 * calculator control row when their horizontal ranges overlap. The menu remains
 * locally positioned; only its side and local dimensions change.
 */
export function useDropdownPlacement(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  menuRef: RefObject<HTMLElement | null>,
  constrainOptions?: string,
  maxOptionsHeight = 240,
  forceBottom = false,
): DropdownPlacement {
  const [placement, setPlacement] = useState<DropdownPlacement>('bottom');

  const measure = useCallback(() => {
    const anchorElement = anchorRef.current;
    const menuElement = menuRef.current;
    if (!open || !anchorElement || !menuElement) return;

    const options = constrainOptions ? menuElement.querySelector<HTMLElement>(constrainOptions) : null;
    clearMeasuredStyles(menuElement, options);
    // On compact touch screens, the Special Rules menu is in the main flow.
    // It must grow naturally rather than acquiring its own scroll viewport.
    if (forceBottom && constrainOptions) {
      setPlacement(current => current === 'bottom' ? current : 'bottom');
      return;
    }

    const anchor = anchorElement.getBoundingClientRect();
    const menu = menuElement.getBoundingClientRect();
    const bounds = reserveFloatingControlRow(clippingBounds(anchorElement), menu);
    const roomBelow = Math.max(0, bounds.bottom - anchor.bottom - MENU_GAP);
    const roomAbove = Math.max(0, anchor.top - bounds.top - MENU_GAP);
    const menuStyle = window.getComputedStyle(menuElement);
    const declaredMaxHeight = parsedPixelValue(menuStyle.maxHeight);
    const borderHeight = (parsedPixelValue(menuStyle.borderTopWidth) ?? 0) + (parsedPixelValue(menuStyle.borderBottomWidth) ?? 0);

    let desiredHeight: number;
    let maxHeight: number;
    let optionsChrome = 0;
    let desiredOptionsHeight = 0;
    if (options) {
      const optionsBox = options.getBoundingClientRect();
      const optionsStyle = window.getComputedStyle(options);
      const optionsBorderHeight = (parsedPixelValue(optionsStyle.borderTopWidth) ?? 0) + (parsedPixelValue(optionsStyle.borderBottomWidth) ?? 0);
      optionsChrome = Math.max(0, menu.height - optionsBox.height);
      desiredOptionsHeight = Math.min(maxOptionsHeight, Math.max(optionsBox.height, options.scrollHeight + optionsBorderHeight));
      desiredHeight = optionsChrome + desiredOptionsHeight;
      maxHeight = Math.min(declaredMaxHeight ?? (optionsChrome + maxOptionsHeight), optionsChrome + maxOptionsHeight);
    } else {
      const naturalHeight = Math.max(menu.height, menuElement.scrollHeight + borderHeight);
      maxHeight = declaredMaxHeight ?? DEFAULT_MENU_MAX_HEIGHT;
      desiredHeight = Math.min(naturalHeight, maxHeight);
    }

    const next: DropdownPlacement = forceBottom || desiredHeight <= roomBelow || roomBelow >= roomAbove ? 'bottom' : 'top';
    const availableHeight = next === 'top' ? roomAbove : roomBelow;
    const constrainedHeight = Math.max(0, Math.min(maxHeight, availableHeight));
    menuElement.style.maxHeight = `${constrainedHeight}px`;
    // A nested scrolling rule list must chain directly to the page at its
    // boundary; a second scrollable menu wrapper would intercept that chain.
    menuElement.style.overflowY = options ? 'hidden' : 'auto';
    if (options) {
      options.style.maxHeight = `${Math.max(0, Math.min(maxOptionsHeight, constrainedHeight - optionsChrome, desiredOptionsHeight))}px`;
    }
    setPlacement(current => current === next ? current : next);

    const availableWidth = Math.max(0, bounds.right - bounds.left);
    const clampedWidth = Math.min(menu.width, availableWidth);
    const clampedLeft = Math.min(Math.max(menu.left, bounds.left), bounds.right - clampedWidth);
    if (clampedWidth < menu.width - 0.5 || clampedLeft > menu.left + 0.5 || clampedLeft < menu.left - 0.5) {
      const offsetParent = menuElement.offsetParent as HTMLElement | null;
      const localOrigin = offsetParent
        ? offsetParent.getBoundingClientRect().left + offsetParent.clientLeft - offsetParent.scrollLeft
        : 0;
      menuElement.style.boxSizing = 'border-box';
      menuElement.style.width = `${clampedWidth}px`;
      menuElement.style.maxWidth = `${availableWidth}px`;
      menuElement.style.minWidth = '0px';
      menuElement.style.left = `${clampedLeft - localOrigin}px`;
      menuElement.style.right = 'auto';
    }
  }, [anchorRef, constrainOptions, forceBottom, maxOptionsHeight, menuRef, open]);

  useLayoutEffect(() => {
    measure();
  });

  useEffect(() => {
    if (!open) {
      setPlacement('bottom');
      return;
    }
    const onScroll = (event: Event) => {
      // Scrolling the popup itself does not move its anchor. Remeasuring here
      // resets its constrained height and can snap mobile menus back to the top.
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      measure();
    };
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [measure, open]);

  return placement;
}
