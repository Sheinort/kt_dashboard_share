// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDropdownPlacement } from '../src/app/useDropdownPlacement';

type Rect = { left: number; top: number; width: number; height: number };
let layout: { clip: Rect; anchor: Rect; menu: Rect; options: Rect; fixedControl?: Rect; toolbar?: Rect; summary?: Rect };

function asDOMRect(box: Rect): DOMRect {
  return new DOMRect(box.left, box.top, box.width, box.height);
}

function setClientBox(element: HTMLElement, box: Rect): void {
  Object.defineProperties(element, {
    clientWidth: { configurable: true, value: box.width },
    clientHeight: { configurable: true, value: box.height },
    clientLeft: { configurable: true, value: 0 },
    clientTop: { configurable: true, value: 0 },
  });
}

function PlacementHarness({ constrained = false, contentsWrapper = false, fixedControls = false, topToolbar = false, pinnedSummary = false }: { constrained?: boolean; contentsWrapper?: boolean; fixedControls?: boolean; topToolbar?: boolean; pinnedSummary?: boolean }) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const placement = useDropdownPlacement(true, anchorRef, menuRef, constrained ? '.placement-options' : undefined, 200);
  const anchor = <div ref={anchorRef} className="placement-anchor" style={{ position: 'relative' }}>
    <div ref={node => { menuRef.current = node; if (node) Object.defineProperty(node, 'offsetParent', { configurable: true, get: () => anchorRef.current }); }} className={`placement-menu calculator-dropdown--${placement}`} style={{ position: 'absolute' }}>
      <div className="placement-options" />
    </div>
  </div>;
  return <>
    <div ref={node => { if (node) setClientBox(node, layout.clip); }} className="placement-clip" style={{ overflow: 'hidden', overflowX: 'hidden', overflowY: 'hidden' }}>
      {contentsWrapper
        ? <div className="placement-contents" style={{ display: 'contents', overflow: 'hidden' }}>{anchor}</div>
        : anchor}
    </div>
    {fixedControls && <button type="button" className="app-settings-button" style={{ position: 'fixed' }}>Settings</button>}
    {topToolbar && <div className="calculator-compact-toolbar" style={{ display: 'flex' }} />}
    {pinnedSummary && <div className="calculator-main"><div className="calculator-result-summary" style={{ position: 'sticky' }} /></div>}
  </>;
}

function useLayoutRects() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('placement-clip')) return asDOMRect(layout.clip);
    if (this.classList.contains('placement-anchor')) return asDOMRect(layout.anchor);
    if (this.classList.contains('placement-menu')) return asDOMRect(layout.menu);
    if (this.classList.contains('placement-options')) return asDOMRect(layout.options);
    if (this.classList.contains('app-settings-button') && layout.fixedControl) return asDOMRect(layout.fixedControl);
    if (this.classList.contains('calculator-compact-toolbar') && layout.toolbar) return asDOMRect(layout.toolbar);
    if (this.classList.contains('calculator-result-summary') && layout.summary) return asDOMRect(layout.summary);
    return new DOMRect();
  });
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('placement-menu')) return layout.menu.height;
    if (this.classList.contains('placement-options')) return layout.options.height;
    return 0;
  });
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('calculator dropdown local placement', () => {
  it('flips toward the larger side and constrains height when neither side fits', () => {
    layout = {
      clip: { left: 100, top: 100, width: 300, height: 85 },
      anchor: { left: 120, top: 145, width: 80, height: 20 },
      menu: { left: 120, top: 169, width: 180, height: 140 },
      options: { left: 120, top: 169, width: 160, height: 100 },
    };
    useLayoutRects();
    const { container } = render(<PlacementHarness />);
    const menu = container.querySelector<HTMLElement>('.placement-menu')!;

    expect(menu).toHaveClass('calculator-dropdown--top');
    expect(menu.style.maxHeight).toBe('41px');
    expect(menu.style.overflowY).toBe('auto');
  });

  it('constrains rule options to the remaining popup height', () => {
    layout = {
      clip: { left: 100, top: 100, width: 300, height: 85 },
      anchor: { left: 120, top: 145, width: 80, height: 20 },
      menu: { left: 120, top: 169, width: 180, height: 140 },
      options: { left: 120, top: 200, width: 160, height: 100 },
    };
    useLayoutRects();
    const { container } = render(<PlacementHarness constrained />);
    const menu = container.querySelector<HTMLElement>('.placement-menu')!;
    const options = container.querySelector<HTMLElement>('.placement-options')!;

    expect(menu).toHaveClass('calculator-dropdown--top');
    expect(menu.style.maxHeight).toBe('41px');
    expect(options.style.maxHeight).toBe('1px');
  });

  it('limits popup width and shifts it inside both-axis clipping bounds', () => {
    layout = {
      clip: { left: 100, top: 100, width: 100, height: 300 },
      anchor: { left: 170, top: 130, width: 20, height: 20 },
      menu: { left: 170, top: 154, width: 160, height: 60 },
      options: { left: 170, top: 154, width: 140, height: 30 },
    };
    useLayoutRects();
    const { container } = render(<PlacementHarness />);
    const menu = container.querySelector<HTMLElement>('.placement-menu')!;

    expect(menu.style.width).toBe('100px');
    expect(menu.style.minWidth).toBe('0px');
    expect(menu.style.left).toBe('-70px');
    expect(menu.style.right).toBe('auto');
  });

  it('reserves the fixed control row when a popup overlaps it horizontally', () => {
    layout = {
      clip: { left: 0, top: 0, width: 500, height: 360 },
      anchor: { left: 300, top: 140, width: 100, height: 20 },
      menu: { left: 300, top: 164, width: 160, height: 180 },
      options: { left: 300, top: 164, width: 140, height: 160 },
      fixedControl: { left: 400, top: 314, width: 50, height: 34 },
    };
    useLayoutRects();
    const { container } = render(<PlacementHarness fixedControls />);
    const menu = container.querySelector<HTMLElement>('.placement-menu')!;

    expect(menu.style.maxHeight).toBe('146px');
  });

  it('reserves the full top toolbar without treating its settings button as a bottom row', () => {
    layout = {
      clip: { left: 0, top: 0, width: 380, height: 360 },
      anchor: { left: 260, top: 180, width: 100, height: 20 },
      menu: { left: 200, top: 204, width: 160, height: 180 },
      options: { left: 200, top: 204, width: 140, height: 160 },
      toolbar: { left: 18, top: 12, width: 344, height: 42 },
      fixedControl: { left: 246, top: 12, width: 38, height: 34 },
    };
    useLayoutRects();
    const { container } = render(<PlacementHarness fixedControls topToolbar />);
    const menu = container.querySelector<HTMLElement>('.placement-menu')!;
    expect(menu).toHaveClass('calculator-dropdown--bottom');
    expect(menu.style.maxHeight).toBe('156px');
  });

  it('keeps dropdowns below a pinned result summary', () => {
    layout = {
      clip: { left: 0, top: 0, width: 380, height: 360 },
      anchor: { left: 60, top: 240, width: 100, height: 20 },
      menu: { left: 60, top: 264, width: 160, height: 180 },
      options: { left: 60, top: 264, width: 140, height: 160 },
      toolbar: { left: 18, top: 12, width: 344, height: 42 },
      summary: { left: 18, top: 54, width: 344, height: 110 },
    };
    useLayoutRects();
    const { container } = render(<PlacementHarness topToolbar pinnedSummary />);
    const menu = container.querySelector<HTMLElement>('.placement-menu')!;
    expect(menu).toHaveClass('calculator-dropdown--bottom');
    expect(menu.style.maxHeight).toBe('96px');
  });

  it('ignores display:contents ancestors as clipping boxes', () => {
    layout = {
      clip: { left: 100, top: 100, width: 300, height: 85 },
      anchor: { left: 120, top: 145, width: 80, height: 20 },
      menu: { left: 120, top: 169, width: 180, height: 140 },
      options: { left: 120, top: 169, width: 160, height: 100 },
    };
    useLayoutRects();
    const { container } = render(<PlacementHarness contentsWrapper />);
    const menu = container.querySelector<HTMLElement>('.placement-menu')!;

    expect(menu.style.maxHeight).toBe('41px');
  });

  it('remeasures on resize and captured scroll, and removes both listeners on unmount', () => {
    layout = {
      clip: { left: 0, top: 0, width: 800, height: 600 },
      anchor: { left: 100, top: 50, width: 100, height: 20 },
      menu: { left: 100, top: 74, width: 160, height: 100 },
      options: { left: 100, top: 74, width: 140, height: 60 },
    };
    useLayoutRects();
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const view = render(<PlacementHarness />);
    const menu = view.container.querySelector<HTMLElement>('.placement-menu')!;
    const listeners = add.mock.calls.filter(([type]) => type === 'resize' || type === 'scroll');
    const resizeListener = listeners.find(([type]) => type === 'resize')?.[1];
    const scrollListener = listeners.find(([type]) => type === 'scroll')?.[1];

    expect(menu).toHaveClass('calculator-dropdown--bottom');
    layout.anchor = { left: 100, top: 550, width: 100, height: 20 };
    act(() => window.dispatchEvent(new Event('resize')));
    expect(menu).toHaveClass('calculator-dropdown--top');
    layout.anchor = { left: 100, top: 50, width: 100, height: 20 };
    act(() => window.dispatchEvent(new Event('scroll')));
    expect(menu).toHaveClass('calculator-dropdown--bottom');

    view.unmount();
    expect(remove).toHaveBeenCalledWith('resize', resizeListener);
    expect(remove).toHaveBeenCalledWith('scroll', scrollListener, true);
  });
});
