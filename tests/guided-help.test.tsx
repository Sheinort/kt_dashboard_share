// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GuidedHelp from '../src/app/GuidedHelp';
import type { HelpStep } from '../src/app/GuidedHelp';
import GuidedHelpOverlay from '../src/app/GuidedHelpOverlay';
import { readFileSync } from 'node:fs';
const guidedHelpStyles = readFileSync('src/app/guided-help.css', 'utf8');

// The launcher prepares its deferred overlay at mount; the overlay imports tour content statically.
const fixture = vi.hoisted(() => ({ dashboard: [] as HelpStep[], calculator: [] as HelpStep[] }));
vi.mock('../src/app/help-tour-content', () => ({ helpTours: fixture }));

const originalMethods = [
  [HTMLDialogElement.prototype, 'showModal'],
  [HTMLDialogElement.prototype, 'close'],
  [Element.prototype, 'scrollIntoView'],
].map(([prototype, name]) => {
  const target = prototype as object;
  const key = name as string;
  return { target, key, descriptor: Object.getOwnPropertyDescriptor(target, key) };
});
const scrollIntoView = vi.fn();
const scrollWindow = vi.fn();
const observe = vi.fn();
const unobserve = vi.fn();
const disconnect = vi.fn();
let resizeCallback: ResizeObserverCallback;
let frames: Map<number, FrameRequestCallback>;
let nextFrame = 0;
let stylesheet: HTMLStyleElement;
const rectangle = (left: number, top: number, width: number, height: number) => new DOMRect(left, top, width, height);

beforeEach(() => {
  fixture.dashboard = [
    { title: 'First area', summary: 'A guide to the real area.', target: '#tour-area', details: [
      { title: 'Real control', text: 'A real control explanation.', target: '#tour-control' },
      { title: 'Unavailable control', text: 'No samples are inserted.', target: '#not-rendered' },
      { title: 'Whole area', text: 'Defaults to the step target.' },
    ] },
    { title: 'Second area', summary: 'Another area.', target: '#second-area', details: [] },
  ];
  fixture.calculator = [
    { title: 'Tabs', target: '.calculator-tabs' },
    { title: 'Main calculator', target: '.calculator-attacks-zone' },
    { title: 'Dice probabilities', target: '.calculator-dice-host', contentTarget: '.calculator-dice-probability-toy' },
    { title: 'Analytics', target: '.calculator-results-zone' },
  ].map(step => ({ ...step, summary: 'Calculator explanation.', details: [] }));
  scrollIntoView.mockReset();
  scrollWindow.mockReset();
  frames = new Map();
  nextFrame = 0;
  vi.stubGlobal('innerWidth', 1024);
  vi.stubGlobal('innerHeight', 768);
  vi.stubGlobal('scrollX', 0);
  vi.stubGlobal('scrollY', 0);
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn((id: number) => frames.delete(id)));
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: ResizeObserverCallback) { resizeCallback = callback; }
    observe = observe;
    unobserve = unobserve;
    disconnect = disconnect;
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
    this.querySelector<HTMLButtonElement>('button')?.focus();
  }) });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    // Browsers queue the close event; a StrictMode close/reopen must ignore this old event.
    queueMicrotask(() => this.dispatchEvent(new Event('close')));
  }) });
  vi.spyOn(window, 'scrollTo').mockImplementation(scrollWindow);
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.box) {
      const [left = 0, top = 0, width = 0, height = 0] = this.dataset.box.split(',').map(Number);
      return rectangle(left, top, width, height);
    }
    if (this.classList.contains('guided-help-toggle')) {
      if (this.classList.contains('guided-help-toggle--covered')) return rectangle(10, innerHeight - 46, 70, 34);
      return rectangle(innerWidth - 82, innerHeight - 46, 70, 34);
    }
    if (this.classList.contains('guided-help-navigation')) {
      return rectangle(722, 396, 220, 48);
    }
    if (this.classList.contains('guided-help-panel')) {
      return rectangle(652, 50, 360, 410);
    }
    return rectangle(0, 0, 0, 0);
  });
  // Vitest does not apply imported CSS. Use the feature stylesheet for fixed-control assertions;
  // the DOMRect fixtures below still stand in for layout, not a rendered responsive smoke check.
  // jsdom gives unstyled nodes nonzero border widths and cannot resolve color vars in border
  // shorthands. Make fixture insets explicit and resolve only those color tokens for CSS checks;
  // preserve floating-position/size variables so anchor assertions accept their real expressions.
  stylesheet = document.createElement('style');
  stylesheet.textContent = '[data-box] { padding: 0; border: 0; }\n' + guidedHelpStyles
    .replaceAll('var(--ui-control-border)', 'GrayText').replaceAll('var(--ui-focus)', 'Highlight');
  document.head.append(stylesheet);
});

afterEach(() => {
  cleanup();
  stylesheet.remove();
  vi.restoreAllMocks();
  for (const { target, key, descriptor } of originalMethods) {
    if (descriptor) Object.defineProperty(target, key, descriptor); else Reflect.deleteProperty(target, key);
  }
  vi.unstubAllGlobals();
});

function dashboardView(children = <><section id="tour-area" data-box="20,60,260,460"><button id="tour-control" data-box="35,120,100,30">App control</button></section>
  <section id="second-area" data-box="400,90,220,300" /></>) {
  return <>{children}<GuidedHelp surface="dashboard" /></>;
}
function mountDashboard(children?: Parameters<typeof dashboardView>[0]) {
  return render(dashboardView(children));
}
function clickPreparedHelp() {
  const launcher = screen.getByRole('button', { name: 'Help' });
  expect(launcher).toBeEnabled();
  expect(launcher).toHaveAttribute('aria-busy', 'false');
  fireEvent.click(launcher);
  // After a prepared launcher is clicked, the actual step must be present synchronously.
  // In particular, there is no findBy/waitFor, Suspense or content-loading stage after the click.
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('heading', { name: /First area|Tabs|Main calculator|Dice probabilities|Analytics/ })).toBeInTheDocument();
  expect(within(dialog).queryByText(/Loading (?:help|tour content)/i)).not.toBeInTheDocument();
  return dialog;
}
async function openHelp() {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Help' })).toBeEnabled());
  return clickPreparedHelp();
}
function advanceToStep(dialog: HTMLElement, title: string) {
  for (let attempts = 0; attempts < 8; attempts++) {
    if (within(dialog).queryByRole('heading', { name: title })) return;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next step' }));
  }
  throw new Error(`Guided help did not reach the “${title}” step.`);
}
function getPanel(dialog: HTMLElement) {
  const panels = dialog.querySelectorAll<HTMLElement>('.guided-help-panel');
  expect(panels).toHaveLength(1);
  return panels[0]!;
}
function getHighlight(dialog: HTMLElement) {
  const highlights = dialog.querySelectorAll<HTMLElement>('.guided-help-highlight');
  expect(highlights).toHaveLength(1);
  expect(highlights[0]).toHaveProperty('tagName', 'DIV');
  return highlights[0]!;
}
function expectBottomRightHelp(button: HTMLElement) {
  expect(button).not.toHaveClass('guided-help-toggle--inline');
  // Allow a fixed toolbar wrapper, but not the full-screen dialog itself, to anchor the button.
  const dialog = button.closest('dialog');
  let anchor: HTMLElement | null = button;
  while (anchor && anchor !== dialog && getComputedStyle(anchor).position !== 'fixed') anchor = anchor.parentElement;
  expect(anchor).not.toBeNull();
  expect(anchor).not.toBe(dialog);
  const style = getComputedStyle(anchor!);
  expect(style.position).toBe('fixed');
  // jsdom may preserve shared floating-control variables rather than resolving them to px.
  // Rendered browser checks, not this fixture, establish the actual viewport offsets.
  const fixedOffset = /^(?:\d+(?:\.\d+)?px|(?:var|calc|min|max|clamp)\(.+\))$/;
  expect(style.right).toMatch(fixedOffset);
  expect(style.bottom).toMatch(fixedOffset);
  expect(['', 'auto']).toContain(style.top);
}
function flushFrame() {
  act(() => {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(callback => callback(0));
  });
}

describe('GuidedHelp', () => {
  it('opens a complete native modal synchronously from enabled Help and keeps Help fixed bottom-right in both views', async () => {
    mountDashboard();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const launcher = screen.getByRole('button', { name: 'Help' });
    expect(launcher).toHaveAttribute('aria-expanded', 'false');
    expect(launcher).toBeDisabled();
    expect(launcher).toHaveAttribute('aria-busy', 'true');
    expectBottomRightHelp(launcher);
    fireEvent.click(launcher);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const dialog = await openHelp();
    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog).toHaveAttribute('open');
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce();
    expect(dialog).toHaveAccessibleName('Dashboard guided help');
    expect(launcher).toHaveAttribute('aria-controls', dialog.id);
    expect(screen.getAllByRole('button', { name: 'Help' })).toHaveLength(1);
    const help = within(dialog).getByRole('button', { name: 'Help' });
    expect(help).toHaveAttribute('aria-expanded', 'true');
    expectBottomRightHelp(help);
    expect(within(dialog).getByRole('heading', { name: 'First area' })).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: 'Previous step' })).toBeDisabled();
    expect(within(dialog).getByRole('status')).toHaveTextContent('1 / 2');
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', inline: 'nearest', behavior: 'instant' });

    fireEvent.click(help);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expectBottomRightHelp(screen.getByRole('button', { name: 'Help' }));
  });

  it('defaults to the calculator tour without an inline prop', async () => {
    render(<><aside className="calculator-tabs" data-box="10,60,160,500" /><GuidedHelp /></>);
    const dialog = await openHelp();
    expect(dialog).toHaveAccessibleName('Calculator guided help');
    expect(within(dialog).getByRole('heading', { name: 'Tabs' })).toHaveFocus();
    expect(within(dialog).getByRole('status')).toHaveTextContent('1 / 4');
    expect(dialog).toHaveAttribute('data-step-target', '.calculator-tabs');
  });

  it('lets the overlay consume surface, dialogId and onClose directly with static content', () => {
    const onClose = vi.fn();
    render(<GuidedHelpOverlay surface="dashboard" dialogId="custom-help-dialog" onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Dashboard guided help' });
    expect(dialog).toHaveAttribute('id', 'custom-help-dialog');
    expect(dialog).toHaveAttribute('open');
    expect(within(dialog).getByRole('heading', { name: 'First area' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Help' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('uses one plain explanation panel with a pinned icon-only Close control and whole-area highlight', async () => {
    mountDashboard();
    const dialog = await openHelp();
    const panel = getPanel(dialog);
    for (const detail of fixture.dashboard[0]!.details) {
      const heading = within(panel).getByRole('heading', { name: detail.title });
      expect(heading).toBeInTheDocument();
      expect(within(panel).getByText(detail.text).tagName).toBe('P');
      // Plain grouping wrappers are fine, but the explanation panel is the only enclosing box.
      for (let wrapper = heading.parentElement; wrapper && wrapper !== panel; wrapper = wrapper.parentElement) {
        const style = getComputedStyle(wrapper);
        expect(['', 'none']).toContain(style.borderTopStyle);
        expect(['', 'transparent', 'rgba(0, 0, 0, 0)']).toContain(style.backgroundColor);
      }
    }
    expect(within(panel).getByText('A guide to the real area.').tagName).toBe('P');
    expect(panel.querySelector('ul, ol, li')).toBeNull();
    expect(within(panel).queryByRole('listitem')).not.toBeInTheDocument();
    expect(panel.querySelector('input, select, textarea')).toBeNull();
    expect(within(dialog).queryByText(/This control is (?:unavailable|outside)/i)).not.toBeInTheDocument();
    expect(document.getElementById('not-rendered')).toBeNull();
    expect(getHighlight(dialog)).toHaveStyle({ left: '8px', top: '48px', width: '284px', height: '484px' });
    expect(dialog.querySelector('svg, .guided-help-connectors, .guided-help-detail-arrow')).toBeNull();
    expect(dialog.textContent).not.toMatch(/[\u2190-\u21ff\u2794-\u27bf\u2900-\u297f\u2b05-\u2b07]/u);
    const close = within(dialog).getByRole('button', { name: 'Close help' });
    expect(close).toHaveClass('guided-help-close');
    expect(close).toHaveAttribute('type', 'button');
    expect(close.textContent?.trim()).toBe('');
    expect(close.querySelector('.guided-help-close-icon')).toHaveAttribute('aria-hidden', 'true');
    const headingRow = panel.querySelector<HTMLElement>('.guided-help-heading')!;
    const navigation = within(dialog).getByRole('navigation');
    const title = within(panel).getByRole('heading', { name: 'First area' });
    expect(headingRow).toContainElement(close);
    expect(headingRow).toContainElement(title);
    expect(close.compareDocumentPosition(navigation) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(getComputedStyle(headingRow).display).toBe('flex');
    expect(getComputedStyle(title).flexGrow).toBe('1');
    expect(getComputedStyle(title).minWidth).toBe('0px');
    expect(getComputedStyle(close).position).toBe('static');
    expect(getComputedStyle(close).flexBasis).toBe('30px');
    expect(getComputedStyle(close).width).toBe('30px');
    expect(getComputedStyle(close).height).toBe('30px');
    expect(close.tabIndex).toBe(0);
    close.focus();
    expect(close).toHaveFocus();
    expect(guidedHelpStyles).toContain('.guided-help-close:focus-visible,');
    expect(getComputedStyle(navigation).position).toBe('static');
    expect(getComputedStyle(within(navigation).getByRole('button', { name: 'Next step' })).borderTopWidth).toBe('2px');
    expect(panel).toContainElement(close);
    expect(panel).toContainElement(navigation);
    expect(headingRow).not.toBe(panel.querySelector('.guided-help-text'));
    expect(getComputedStyle(document.querySelector('.guided-help-footer')!).gap).toBe('8px');
    expect(getComputedStyle(panel).display).toBe('flex');
    expect(getComputedStyle(panel.querySelector('.guided-help-text')!).overflow).toBe('auto');
    expect(guidedHelpStyles).toContain('top: 12px;');
    expect(guidedHelpStyles).not.toContain('left: 50vw;');
    expect(guidedHelpStyles).toContain('background: var(--c94);');
    expect(guidedHelpStyles).toContain('background: transparent;');
    expect(guidedHelpStyles).toContain('var(--ui-focus)');
    expect(guidedHelpStyles).toContain('border: 3px solid var(--ui-focus);');
    expect(guidedHelpStyles).toContain('.guided-help-toggle--pointer-focus:focus:not(:disabled) {');
    expect(guidedHelpStyles).toContain('border-color: var(--ui-control-border);\n  background: var(--ui-control-fill);');
    expect(within(dialog).queryByText(/^[×✕✖]$/)).not.toBeInTheDocument();
  });

  it('dims only the four areas outside the highlight and keeps the card and floating Help undimmed', async () => {
    mountDashboard();
    const dialog = await openHelp();
    const regions = dialog.querySelectorAll<HTMLElement>('.guided-help-dim');
    expect(regions).toHaveLength(4);
    expect(dialog.querySelector('.guided-help-dim--full')).toBeNull();
    expect(dialog.querySelector('.guided-help-dim--top')).toHaveStyle({ left: '0px', top: '0px', width: '1024px', height: '48px' });
    expect(dialog.querySelector('.guided-help-dim--left')).toHaveStyle({ left: '0px', top: '48px', width: '8px', height: '484px' });
    expect(dialog.querySelector('.guided-help-dim--right')).toHaveStyle({ left: '292px', top: '48px', width: '732px', height: '484px' });
    expect(dialog.querySelector('.guided-help-dim--bottom')).toHaveStyle({ left: '0px', top: '532px', width: '1024px', height: '236px' });
    expect(Array.from(regions).every(region => region.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(Array.from(regions).every(region => getComputedStyle(region).pointerEvents === 'none')).toBe(true);
    expect(getComputedStyle(getPanel(dialog)).zIndex).toBe('3');
    expect(getComputedStyle(within(dialog).getByRole('button', { name: 'Help' })).zIndex).toBe('4');
    expect(guidedHelpStyles).toContain('.guided-help-dialog::backdrop { background: transparent; }');
    expect(guidedHelpStyles).toContain('background: var(--c94);');
    expect(guidedHelpStyles).not.toContain('.guided-help-dialog::backdrop { background: var(--c94);');
  });

  it('suppresses restored pointer focus without losing keyboard focus or the latest modal input modality', async () => {
    mountDashboard();
    const launcher = await waitFor(() => {
      const button = screen.getByRole('button', { name: 'Help' });
      expect(button).toBeEnabled();
      return button;
    });
    const nativeMatches = Element.prototype.matches;
    launcher.focus();
    vi.spyOn(launcher, 'matches').mockImplementation(selector => selector === ':focus-visible'
      ? false : nativeMatches.call(launcher, selector));
    fireEvent.click(launcher, { detail: 1 });

    const dialog = screen.getByRole('dialog');
    expect(launcher).toHaveClass('guided-help-toggle--pointer-focus');
    expect(within(dialog).getByRole('heading', { name: 'First area' })).toHaveFocus();

    // Keyboard use clears pointer suppression; a later pointer action wins again before close.
    fireEvent.keyDown(within(dialog).getByRole('heading', { name: 'First area' }), { key: 'Tab' });
    expect(launcher).not.toHaveClass('guided-help-toggle--pointer-focus');
    fireEvent.pointerDown(within(dialog).getByRole('button', { name: 'Close help' }), { pointerType: 'mouse' });
    expect(launcher).toHaveClass('guided-help-toggle--pointer-focus');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close help' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(launcher).toHaveFocus());
    expect(launcher).toHaveClass('guided-help-toggle--pointer-focus');

    // The restored launcher remains genuinely focusable, and keyboard input restores its ring.
    fireEvent.keyDown(launcher, { key: 'Tab' });
    expect(launcher).not.toHaveClass('guided-help-toggle--pointer-focus');
  });

  it('preserves keyboard focus indication when Help was opened from keyboard focus', async () => {
    mountDashboard();
    const launcher = await waitFor(() => {
      const button = screen.getByRole('button', { name: 'Help' });
      expect(button).toBeEnabled();
      return button;
    });
    const nativeMatches = Element.prototype.matches;
    launcher.focus();
    vi.spyOn(launcher, 'matches').mockImplementation(selector => selector === ':focus-visible'
      ? true : nativeMatches.call(launcher, selector));
    fireEvent.click(launcher);
    const dialog = screen.getByRole('dialog');
    expect(launcher).not.toHaveClass('guided-help-toggle--pointer-focus');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close help' }));
    await waitFor(() => expect(launcher).toHaveFocus());
    expect(launcher).not.toHaveClass('guided-help-toggle--pointer-focus');
  });

  it('positions the panel beside the main area rather than at a fixed far edge', async () => {
    mountDashboard();
    const dialog = await openHelp();
    // Content is (20, 60, 260, 460); the outline adds 12px uniformly, ending at x=292.
    // The 360 × 410 panel sits another 12px right, centered at the outline's y=290.
    expect(getPanel(dialog)).toHaveAttribute('data-placement', 'right');
    expect(getPanel(dialog)).toHaveStyle({ left: '304px', top: '85px' });
    expect(getHighlight(dialog)).toHaveStyle({ left: '8px', top: '48px', width: '284px', height: '484px' });
  });

  it('frames Add match and search border boxes before adding uniform outline padding', async () => {
    fixture.dashboard = [{
      title: 'First area', summary: 'Record a new game or narrow match history.',
      target: '.history-search, .add-match-button', targetBounds: 'border-box', details: [],
    }];
    render(<><label className="history-search" data-box="120,100,280,42" style={{
      padding: '8px 19px 6px 11px', borderStyle: 'solid', borderWidth: '2px 7px 4px 3px',
    }}><input aria-label="Search" /></label>
      <button className="add-match-button" data-box="420,120,150,42" style={{
        padding: '5px 31px 7px 9px', borderStyle: 'solid', borderWidth: '2px 11px 4px 3px',
      }}>Add match</button><GuidedHelp surface="dashboard" /></>);
    const dialog = await openHelp();
    const button = screen.getByRole('button', { name: 'Add match' });
    const highlight = getHighlight(dialog);
    const buttonRect = button.getBoundingClientRect();

    // The right edge follows the button's complete border box (570px), not its
    // content edge after asymmetric padding/border are subtracted, plus 12px.
    expect(buttonRect.right).toBe(570);
    expect(Number.parseFloat(highlight.style.left)).toBe(108);
    expect(Number.parseFloat(highlight.style.left) + Number.parseFloat(highlight.style.width)).toBe(buttonRect.right + 12);
    expect(highlight).toHaveStyle({ left: '108px', top: '88px', width: '474px', height: '86px' });
  });

  it('frames the team filter and Calculator border boxes without including the Analytics title or summary', async () => {
    fixture.dashboard = [{
      title: 'First area', summary: 'Focus match history on a team or open the calculator.',
      target: '.team-filter, .calculator-button', targetBounds: 'border-box', details: [],
    }];
    render(<><div className="panel-heading" data-box="20,50,600,32"><h2>Analytics</h2>
      <span className="analytics-summary" data-box="20,90,500,20">All matches shown</span></div>
      <label className="team-filter" data-box="100,150,140,42"><select aria-label="Team filter" /></label>
      <button className="calculator-button" data-box="300,160,180,42" style={{
        padding: '5px 31px 7px 9px', borderStyle: 'solid', borderWidth: '2px 11px 4px 3px',
      }}>Calculator</button><GuidedHelp surface="dashboard" /></>);
    const dialog = await openHelp();
    const buttonRect = screen.getByRole('button', { name: 'Calculator' }).getBoundingClientRect();
    const highlight = getHighlight(dialog);

    // The button ends at x=480; its asymmetric 31px padding + 11px border must
    // remain inside the frame. The distant Analytics title and summary stay out.
    expect(buttonRect.right).toBe(480);
    expect(highlight).toHaveStyle({ left: '88px', top: '138px', width: '404px', height: '76px' });
    expect(Number.parseFloat(highlight.style.left) + Number.parseFloat(highlight.style.width)).toBe(buttonRect.right + 12);
  });

  it('uses the requested larger symmetric outline on Scoring data while respecting viewport margins', async () => {
    fixture.dashboard[0] = { ...fixture.dashboard[0]!, outlinePadding: 18 };
    mountDashboard(<section id="tour-area" data-box="40,100,260,300" />);
    const dialog = await openHelp();
    expect(getHighlight(dialog)).toHaveStyle({ left: '22px', top: '82px', width: '296px', height: '336px' });
  });

  it('aligns Scoring data outline with the history divider while keeping horizontal left padding and all content enclosed', async () => {
    fixture.dashboard = [{
      title: 'First area', summary: 'Compare scoring data for the matches currently included.',
      target: '.scoring-data-section, .scoring-data-section > h2', targetBounds: 'border-box',
      outlinePadding: { horizontal: 18, vertical: 18 }, outlineRightBoundary: '.history-panel', details: [],
    }];
    render(<><section className="history-panel" data-box="100,100,500,600" />
      <section className="scoring-data-section" data-box="100,640,480,120">
        <h2 data-box="80,620,510,30">Scoring data</h2>
      </section><GuidedHelp surface="dashboard" /></>);
    const dialog = await openHelp();
    const highlight = getHighlight(dialog);
    const bounds = { left: 80, top: 620, right: 590, bottom: 760 };
    const dividerRight = document.querySelector<HTMLElement>('.history-panel')!.getBoundingClientRect().right;

    // The expanded title defines the real content edge; the 18px right padding is
    // clipped exactly to the measured history-panel border-box edge.
    expect(dividerRight).toBe(600);
    expect(highlight).toHaveStyle({ left: '62px', top: '618px', width: '538px', height: '144px' });
    expect(Number.parseFloat(highlight.style.left)).toBe(bounds.left - 18);
    expect(Number.parseFloat(highlight.style.left) + Number.parseFloat(highlight.style.width)).toBe(dividerRight);
    expect(Number.parseFloat(highlight.style.left)).toBeLessThanOrEqual(bounds.left);
    expect(Number.parseFloat(highlight.style.left) + Number.parseFloat(highlight.style.width)).toBeGreaterThanOrEqual(bounds.right);
    expect(Number.parseFloat(highlight.style.top)).toBe(bounds.top - 2);
    expect(Number.parseFloat(highlight.style.top) + Number.parseFloat(highlight.style.height)).toBe(bounds.bottom + 2);
    expect(Number.parseFloat(highlight.style.left)).toBeGreaterThanOrEqual(6);
    expect(Number.parseFloat(highlight.style.top)).toBeGreaterThanOrEqual(6);
  });

  it('does not clip Scoring data content when it extends past the optional right boundary', async () => {
    fixture.dashboard = [{
      title: 'First area', summary: 'Compare scoring data for the matches currently included.',
      target: '.scoring-data-section, .scoring-data-section > h2', targetBounds: 'border-box',
      outlinePadding: { horizontal: 18, vertical: 18 }, outlineRightBoundary: '.history-panel', details: [],
    }];
    render(<><section className="history-panel" data-box="100,100,500,600" />
      <section className="scoring-data-section" data-box="100,640,510,120">
        <h2 data-box="80,620,540,30">Scoring data</h2>
      </section><GuidedHelp surface="dashboard" /></>);
    const dialog = await openHelp();
    const highlight = getHighlight(dialog);
    const contentRight = 620;
    expect(Number.parseFloat(highlight.style.left) + Number.parseFloat(highlight.style.width)).toBe(contentRight);
    expect(Number.parseFloat(highlight.style.left) + Number.parseFloat(highlight.style.width)).toBeGreaterThan(
      document.querySelector<HTMLElement>('.history-panel')!.getBoundingClientRect().right,
    );
  });

  it('normalizes the target border box to its content before adding one uniform outline padding', async () => {
    // Unequal padding + borders turn this edge-touching border box into (20, 60, 260, 460).
    // Constrain the outward padding against that content, not the border box at x=0.
    mountDashboard(<section id="tour-area" data-box="0,30,310,530" style={{
      padding: '8px 17px 23px 13px', borderStyle: 'solid', borderWidth: '22px 13px 17px 7px',
    }} />);
    const dialog = await openHelp();
    expect(getHighlight(dialog)).toHaveStyle({ left: '8px', top: '48px', width: '284px', height: '484px' });
    expect(getPanel(dialog)).toHaveAttribute('data-placement', 'right');
    expect(getPanel(dialog)).toHaveStyle({ left: '304px', top: '85px' });
    expect(within(dialog).queryByText(/This area is (?:outside|unavailable)/)).not.toBeInTheDocument();
  });

  it('resolves the Dice contentTarget only inside its compact-reveal host and frames the normalized content', async () => {
    render(<><section className="calculator-dice-probability-toy" data-box="650,60,300,500" />
      <aside className="calculator-tabs" data-box="10,60,160,500" />
      <aside className="calculator-dice-host" data-box="10,50,360,650">
        <section className="calculator-dice-probability-toy" data-box="20,80,300,240" style={{
          padding: '8px 10px 12px 14px', borderStyle: 'solid', borderWidth: '2px 4px 6px 8px',
        }} />
      </aside><GuidedHelp surface="calculator" /></>);
    const dialog = await openHelp();
    advanceToStep(dialog, 'Dice probabilities');
    // Keep the host as the step target for compact CSS, but ignore both its spare space
    // and the earlier matching toy outside it. Actual content is (42, 90, 264, 212).
    expect(dialog).toHaveAttribute('data-step-target', '.calculator-dice-host');
    expect(getHighlight(dialog)).toHaveStyle({ left: '30px', top: '78px', width: '288px', height: '236px' });
    expect(getPanel(dialog)).toHaveAttribute('data-placement', 'right');
    expect(getPanel(dialog)).toHaveStyle({ left: '330px', top: '12px' });
  });

  it.each([
    { edge: 'near the left edge', box: [10, 60, 260, 460], padding: 4 },
    { edge: 'near the top edge', box: [200, 9, 260, 460], padding: 3 },
    { edge: 'near the right edge', box: [754, 60, 260, 460], padding: 4 },
    { edge: 'near the bottom edge', box: [200, 300, 260, 460], padding: 2 },
    { edge: 'near two edges', box: [10, 8, 260, 460], padding: 2 },
    { edge: 'already at the 6px safe edge', box: [6, 60, 260, 460], padding: 0 },
    { edge: 'touching the left edge', box: [0, 60, 260, 460], padding: 0 },
    { edge: 'touching the top edge', box: [200, 0, 260, 460], padding: 0 },
    { edge: 'touching the right edge', box: [764, 60, 260, 460], padding: 0 },
    { edge: 'touching the bottom edge', box: [200, 308, 260, 460], padding: 0 },
  ] as const)('reduces outward padding equally on all four sides for content $edge', async ({ box, padding }) => {
    mountDashboard(<section id="tour-area" data-box={box.join(',')} />);
    const dialog = await openHelp();
    const [left, top, width, height] = box;
    expect(getHighlight(dialog)).toHaveStyle({
      left: `${left - padding}px`, top: `${top - padding}px`,
      width: `${width + padding * 2}px`, height: `${height + padding * 2}px`,
    });
    expect(within(dialog).queryByText(/This area is (?:outside|unavailable)/)).not.toBeInTheDocument();
  });

  it.each([
    { edge: 'top', top: 20 },
    { edge: 'bottom', top: 640 },
  ])('clamps a vertically centered side panel to the safe viewport near the $edge', async ({ edge, top }) => {
    mountDashboard(<section id="tour-area" data-box={`20,${top},260,100`} />);
    const dialog = await openHelp();
    const panel = getPanel(dialog);
    expect(panel).toHaveAttribute('data-placement', 'right');
    expect(panel).toHaveStyle({ left: '304px' });
    const panelTop = Number.parseFloat(panel.style.top);
    expect(panelTop).toBeGreaterThanOrEqual(12);
    expect(panelTop + 410).toBeLessThanOrEqual(window.innerHeight - 12);
    if (edge === 'top') expect(panelTop).toBe(12);
    else expect(panelTop).toBeLessThan(top + 50 - 410 / 2);
  });

  it.each([
    { placement: 'below', box: '250,100,300,100', viewportWidth: 800, left: 220, top: 224 },
    { placement: 'above', box: '250,1200,300,100', viewportWidth: 800, left: 220, top: 766 },
    { placement: 'below', box: '20,100,300,100', viewportWidth: 600, left: 12, top: 224 },
    { placement: 'above', box: '280,1200,300,100', viewportWidth: 600, left: 228, top: 766 },
  ])('centers or safely clamps a $placement panel horizontally at viewport width $viewportWidth', async ({ placement, box, viewportWidth, left, top }) => {
    vi.stubGlobal('innerWidth', viewportWidth);
    // Leave enough actual fixture height for the measured 410px panel without simulated CSS layout.
    vi.stubGlobal('innerHeight', 1600);
    mountDashboard(<section id="tour-area" data-box={box} />);
    const dialog = await openHelp();
    expect(getPanel(dialog)).toHaveAttribute('data-placement', placement);
    expect(getPanel(dialog)).toHaveStyle({ left: `${left}px`, top: `${top}px` });
  });

  it('uses the visual viewport for the modal and fixed Help control despite reserved page gutters', async () => {
    mountDashboard();
    const dialog = await openHelp();
    const declaration = (selector: string) => Array.from(document.styleSheets)
      .flatMap((sheet) => Array.from(sheet.cssRules))
      .filter((entry): entry is CSSStyleRule => entry instanceof CSSStyleRule && entry.selectorText === selector).at(-1)?.style;
    expect(declaration('.guided-help-dialog')?.width).toBe('100vw');
    expect(declaration('.guided-help-panel')?.top).toBe('12px');
    expect(declaration('.guided-help-dialog::backdrop')?.background).toBe('transparent');
    expect(declaration('.guided-help-dim')?.background).toBe('var(--c94)');
    expect(declaration('.guided-help-dim')?.pointerEvents).toBe('none');
    expect(declaration('.guided-help-heading')?.display).toBe('flex');
    expect(declaration('.guided-help-close')?.position).toBe('');
    expect(declaration('.guided-help-close')?.width).toBe('30px');
    expect(declaration('.guided-help-close')?.borderWidth).toBe('2px');
    expect(declaration('.guided-help-close')?.borderStyle).toBe('solid');
    expect(declaration('.guided-help-close')?.border).toBe(declaration('.guided-help-navigation button')?.border);
    expect(declaration('.guided-help-close')?.getPropertyValue('--help-close-fill').replace(/,\s*/g, ',')).toBe('light-dark(color-mix(in srgb,var(--c92) 65%,var(--ui-control-fill)),var(--c92))');
    expect(declaration('.guided-help-close')?.background).toBe('var(--help-close-fill)');
    expect(declaration('.guided-help-close')?.color).toBe('var(--ui-text)');
    expect(declaration('.guided-help-close:hover')?.background).toBe('var(--help-close-fill)');
    expect(declaration('.guided-help-navigation')?.position).toBe('static');
    const close = within(dialog).getByRole('button', { name: 'Close help' });
    const navigation = within(dialog).getByRole('navigation');
    expect(getPanel(dialog)).toContainElement(close);
    expect(getPanel(dialog)).toContainElement(navigation);
    expect(close.closest('.guided-help-heading')).not.toBeNull();
  });

  it('keeps the title and explanation content aligned without a one-sided scrollbar gutter', async () => {
    mountDashboard();
    const dialog = await openHelp();
    const panel = getPanel(dialog);
    const panelStyle = getComputedStyle(panel);
    const textStyle = getComputedStyle(panel.querySelector<HTMLElement>('.guided-help-text')!);
    const headingStyle = getComputedStyle(panel.querySelector<HTMLElement>('.guided-help-heading')!);
    expect(headingStyle.paddingTop).toBe('12px');
    expect(headingStyle.paddingLeft).toBe('12px');
    expect(textStyle.paddingLeft).toBe('12px');
    expect(textStyle.paddingRight).toBe('12px');
    expect(textStyle.paddingBottom).toBe('12px');
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(panelStyle.getPropertyValue(`border-${side}-width`), `${side} panel border`).toBe('1px');
      expect(panelStyle.getPropertyValue(`border-${side}-style`)).toBe('solid');
    }
    expect(['', 'auto', 'stable both-edges']).toContain(panelStyle.getPropertyValue('scrollbar-gutter').trim());
    const highlightStyle = getComputedStyle(getHighlight(dialog));
    expect(highlightStyle.boxSizing).toBe('border-box');
    expect(highlightStyle.borderTopWidth).toBe('3px');
    expect(highlightStyle.borderTopColor).not.toBe(panelStyle.borderTopColor);
    expect(guidedHelpStyles).toContain('var(--ui-floating-edge)');
    expect(guidedHelpStyles).toContain('var(--ui-floating-control-height)');
    expect(guidedHelpStyles).toContain('var(--ui-help-button-width)');
    expect(guidedHelpStyles).toContain("url('../assets/icons/info.svg')");
    expect(guidedHelpStyles).not.toContain('data-controls-step');
  });

  it('keeps the floating Help row clear of a scrolling panel in a short viewport', async () => {
    vi.stubGlobal('innerWidth', 320);
    vi.stubGlobal('innerHeight', 360);
    mountDashboard(<><section id="tour-area" data-box="20,60,260,200" />
      <button className="app-settings-button" data-box={`192,${innerHeight - 46},38,34`}>Settings</button></>);
    const dialog = await openHelp();
    const panel = getPanel(dialog);
    const close = within(dialog).getByRole('button', { name: 'Close help' });
    const navigation = within(dialog).getByRole('navigation');
    expect(dialog).not.toHaveAttribute('data-controls-step');
    expect(dialog).toHaveAttribute('data-step-target', '#tour-area');
    expect(getHighlight(dialog)).toHaveStyle({ left: '8px', top: '48px', width: '284px', height: '224px' });
    expect(Number.parseFloat(panel.style.maxHeight)).toBeLessThanOrEqual(innerHeight - 70);
    expect(getComputedStyle(panel.querySelector('.guided-help-text')!).overflow).toBe('auto');
    expect(getComputedStyle(navigation).position).toBe('static');
    expect(panel).toContainElement(navigation);
    expect(panel).toContainElement(close);
    expect(panel.querySelector('.guided-help-heading')).toContainElement(close);
    expect(guidedHelpStyles).not.toContain('data-controls-step');
  });

  it('keeps Calculator Analytics inside the results column and eight pixels clear of floating controls', async () => {
    render(<><div className="calculator-attacks-zone" data-box="0,60,100,650" />
      <div className="calculator-results-zone" data-box="100,60,400,650" />
      <button className="app-settings-button" data-box="192,722,38,34">Settings</button>
      <GuidedHelp surface="calculator" /></>);
    const dialog = await openHelp();
    advanceToStep(dialog, 'Analytics');
    expect(dialog).toHaveAttribute('data-step-target', '.calculator-results-zone');
    const highlight = getHighlight(dialog);
    const resultsRect = document.querySelector<HTMLElement>('.calculator-results-zone')!.getBoundingClientRect();
    const middleRect = document.querySelector<HTMLElement>('.calculator-attacks-zone')!.getBoundingClientRect();
    expect(Number.parseFloat(highlight.style.left)).toBeGreaterThanOrEqual(resultsRect.left + 2);
    expect(Number.parseFloat(highlight.style.left)).toBeGreaterThanOrEqual(middleRect.right + 2);
    expect(Number.parseFloat(highlight.style.left)).toBe(resultsRect.left + 2);
    expect(Number.parseFloat(highlight.style.left) + Number.parseFloat(highlight.style.width)).toBe(resultsRect.right - 2);
    const buttonsTop = Math.min(
      screen.getByRole('button', { name: 'Settings' }).getBoundingClientRect().top,
      within(dialog).getByRole('button', { name: 'Help' }).getBoundingClientRect().top,
    );
    const highlightBottom = Number.parseFloat(highlight.style.top) + Number.parseFloat(highlight.style.height);
    expect(buttonsTop - highlightBottom).toBe(8);
  });

  it('preserves uniform Analytics outline padding when compact results use display:contents', async () => {
    render(<><div className="calculator-results-zone" style={{ display: 'contents' }}>
      <section className="calculator-results" data-box="140,100,220,650" />
    </div><button className="app-settings-button" data-box="192,722,38,34">Settings</button>
      <GuidedHelp surface="calculator" /></>);
    const dialog = await openHelp();
    advanceToStep(dialog, 'Analytics');
    const highlight = getHighlight(dialog);
    expect(highlight).toHaveStyle({ left: '128px', top: '88px', width: '244px', height: '626px' });
    const buttonsTop = Math.min(
      screen.getByRole('button', { name: 'Settings' }).getBoundingClientRect().top,
      within(dialog).getByRole('button', { name: 'Help' }).getBoundingClientRect().top,
    );
    const highlightBottom = Number.parseFloat(highlight.style.top) + Number.parseFloat(highlight.style.height);
    expect(buttonsTop - highlightBottom).toBe(8);
  });

  it('remeasures after rerenders and viewport changes, moving to the available side and staying on-screen when narrow', async () => {
    const rendered = mountDashboard();
    const dialog = await openHelp();
    flushFrame();

    vi.stubGlobal('innerWidth', 800);
    rendered.rerender(dashboardView(<><section id="tour-area" data-box="680,60,100,460" />
      <section id="second-area" data-box="400,90,220,300" /></>));
    fireEvent.resize(window);
    flushFrame();
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce();
    expect(within(dialog).getByRole('status')).toHaveTextContent('1 / 2');
    expect(getHighlight(dialog)).toHaveStyle({ left: '668px', top: '48px', width: '124px', height: '484px' });
    expect(getPanel(dialog)).toHaveAttribute('data-placement', 'left');
    // Padded outline left = 668; retain the 12px gap and center vertically on the left too.
    expect(getPanel(dialog)).toHaveStyle({ left: '296px', top: '85px' });

    // Resizing alone leaves only 10px past the content's right edge: use 4px on ALL sides
    // to preserve the 6px outline inset, rather than clipping just the right padding.
    vi.stubGlobal('innerWidth', 790);
    fireEvent.resize(window);
    flushFrame();
    expect(getHighlight(dialog)).toHaveStyle({ left: '676px', top: '56px', width: '108px', height: '468px' });
    expect(getPanel(dialog)).toHaveAttribute('data-placement', 'left');
    expect(getPanel(dialog)).toHaveStyle({ left: '304px', top: '85px' });

    vi.stubGlobal('innerWidth', 420);
    vi.stubGlobal('innerHeight', 600);
    rendered.rerender(dashboardView());
    fireEvent.resize(window);
    flushFrame();
    const panel = getPanel(dialog);
    const left = Number.parseFloat(panel.style.left);
    const top = Number.parseFloat(panel.style.top);
    expect(left).toBeGreaterThanOrEqual(12);
    expect(left + 360).toBeLessThanOrEqual(window.innerWidth - 12);
    expect(top).toBeGreaterThanOrEqual(12);
    expect(top + 410).toBeLessThanOrEqual(window.innerHeight - 12);
    expect(getHighlight(dialog)).toHaveStyle({ left: '8px', top: '48px', width: '284px', height: '484px' });
    expect(within(dialog).getByRole('button', { name: 'Next step' })).toBeEnabled();
  });

  it('navigates forwards/backwards and finishes the last step without changing the app', async () => {
    mountDashboard();
    const dialog = await openHelp();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next step' }));
    expect(within(dialog).getByRole('heading', { name: 'Second area' })).toHaveFocus();
    expect(within(dialog).getByRole('status')).toHaveTextContent('2 / 2');
    expect(within(dialog).getByRole('button', { name: 'Finish guided help' })).toBeInTheDocument();
    expect(getHighlight(dialog)).toHaveStyle({ left: '388px', top: '78px', width: '244px', height: '324px' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Previous step' }));
    expect(within(dialog).getByRole('heading', { name: 'First area' })).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: 'Previous step' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next step' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Finish guided help' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Help' })).toHaveFocus());
    expect(screen.getByRole('button', { name: 'App control' })).toBeInTheDocument();
  });

  it('keeps text/navigation clicks open, closes on the backdrop, Close help, Help and Escape, and resets on reopen', async () => {
    mountDashboard();
    let dialog = await openHelp();
    fireEvent.click(within(dialog).getByText('A guide to the real area.'));
    fireEvent.click(within(dialog).getByRole('navigation'));
    expect(dialog).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next step' }));
    fireEvent.click(dialog);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Help' })).toHaveFocus());
    dialog = await openHelp();
    expect(within(dialog).getByRole('status')).toHaveTextContent('1 / 2');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Help' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    dialog = await openHelp();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close help' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Help' })).toHaveFocus());
    dialog = await openHelp();
    fireEvent.keyDown(within(dialog).getByRole('heading', { name: 'First area' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Help' })).toHaveFocus());
  });

  it('contains keyboard/click events so application shortcuts and parent handlers do not run, and handles native cancel', async () => {
    const shortcut = vi.fn();
    const parentClick = vi.fn();
    const parentKey = vi.fn();
    window.addEventListener('keydown', shortcut);
    window.addEventListener('keyup', shortcut);
    window.addEventListener('keypress', shortcut);
    try {
      render(<main onClick={parentClick} onKeyDown={parentKey}><GuidedHelp surface="dashboard" /></main>);
      const dialog = await openHelp();
      const next = within(dialog).getByRole('button', { name: 'Next step' });
      fireEvent.keyDown(next, { key: 'n', ctrlKey: true });
      fireEvent.keyUp(next, { key: 'n', ctrlKey: true });
      fireEvent.keyPress(next, { key: 'n', charCode: 110 });
      fireEvent.click(within(dialog).getByRole('heading', { name: 'First area' }));
      expect(shortcut).not.toHaveBeenCalled();
      expect(parentClick).not.toHaveBeenCalled();
      expect(parentKey).not.toHaveBeenCalled();
      const cancel = new Event('cancel', { cancelable: true });
      fireEvent(dialog, cancel);
      expect(cancel.defaultPrevented).toBe(true);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    } finally {
      window.removeEventListener('keydown', shortcut);
      window.removeEventListener('keyup', shortcut);
      window.removeEventListener('keypress', shortcut);
    }
  });

  it('coalesces scroll/resize/observers into one frame, tracks only the whole area, and cleans up pending work', async () => {
    const mutationObserve = vi.spyOn(MutationObserver.prototype, 'observe');
    const mutationDisconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const rendered = mountDashboard();
    const dialog = await openHelp();
    const target = document.getElementById('tour-area')!;
    flushFrame();
    expect(observe).toHaveBeenCalledWith(target);
    expect(observe).toHaveBeenCalledWith(getPanel(dialog));
    expect(mutationObserve).toHaveBeenCalledWith(document.body, expect.objectContaining({ childList: true, subtree: true, attributes: true }));
    const mutationDisconnectCount = mutationDisconnect.mock.calls.length;
    const observationCount = observe.mock.calls.length;
    vi.mocked(requestAnimationFrame).mockClear();
    await act(async () => {
      for (let count = 0; count < 20; count++) {
        fireEvent.scroll(document);
        fireEvent.resize(window);
        resizeCallback([], {} as ResizeObserver);
      }
      document.getElementById('tour-control')!.dataset.box = '45,150,100,30';
      target.style.minHeight = '460px';
    });
    expect(requestAnimationFrame).toHaveBeenCalledOnce();
    expect(frames.size).toBe(1);
    flushFrame();
    expect(getHighlight(dialog)).toHaveStyle({ left: '8px', top: '48px', width: '284px', height: '484px' });
    expect(observe).toHaveBeenCalledTimes(observationCount);

    // Help's own style updates must not create a MutationObserver/measurement feedback loop.
    vi.mocked(requestAnimationFrame).mockClear();
    await act(async () => { getPanel(dialog).style.outlineWidth = '1px'; });
    expect(requestAnimationFrame).not.toHaveBeenCalled();
    // A real area mutation, without a scroll or resize event, must schedule fresh geometry.
    await act(async () => {
      target.dataset.box = '30,80,280,440';
      target.style.minHeight = '440px';
    });
    expect(requestAnimationFrame).toHaveBeenCalledOnce();
    flushFrame();
    expect(getHighlight(dialog)).toHaveStyle({ left: '18px', top: '68px', width: '304px', height: '464px' });

    fireEvent.scroll(document);
    expect(frames.size).toBe(1);
    rendered.unmount();
    expect(disconnect).toHaveBeenCalled();
    expect(mutationDisconnect).toHaveBeenCalledTimes(mutationDisconnectCount + 1);
    expect(cancelAnimationFrame).toHaveBeenCalled();
    expect(frames.size).toBe(0);
    vi.mocked(requestAnimationFrame).mockClear();
    fireEvent.scroll(document);
    fireEvent.resize(window);
    act(() => resizeCallback([], {} as ResizeObserver));
    expect(requestAnimationFrame).not.toHaveBeenCalled();
  });

  it('reports hidden, absent and invalid main targets explicitly without invented highlights', async () => {
    fixture.dashboard = [
      { title: 'First area', target: '#hidden-area', summary: 'Hidden', details: [] },
      { title: 'Absent area', target: '#absent', summary: 'Absent', details: [] },
      { title: 'Invalid area', target: '[', summary: 'Invalid', details: [] },
    ];
    mountDashboard(<section id="hidden-area" style={{ display: 'none' }} data-box="10,10,200,200" />);
    const dialog = await openHelp();
    for (let step = 0; step < 3; step++) {
      expect(within(dialog).getByText(/This area is unavailable in the current view/)).toBeInTheDocument();
      expect(dialog.querySelectorAll('.guided-help-highlight')).toHaveLength(0);
      expect(dialog.querySelectorAll('.guided-help-dim')).toHaveLength(1);
      expect(dialog.querySelector('.guided-help-dim--full')).toHaveStyle({ left: '0px', top: '0px', width: '1024px', height: '100dvh' });
      expect(dialog.querySelector('svg')).toBeNull();
      if (step < 2) fireEvent.click(within(dialog).getByRole('button', { name: 'Next step' }));
    }
  });

  it('keeps target visibility tied to the content box even when padding and border are on-screen', async () => {
    // The border box overlaps the viewport by 24px, but content starts at x=1025.
    mountDashboard(<section id="tour-area" data-box="1000,60,120,200"
      style={{ paddingLeft: '24px', borderLeft: '1px solid' }} />);
    const dialog = await openHelp();
    expect(within(dialog).getByText(/This area is outside the visible viewport/)).toBeInTheDocument();
    expect(dialog.querySelector('.guided-help-highlight')).toBeNull();
  });

  it('omits the highlight for an off-screen area and recovers when that real area becomes visible', async () => {
    mountDashboard(<section id="tour-area" data-box="1200,60,260,460" />);
    const dialog = await openHelp();
    expect(within(dialog).getByText(/This area is outside the visible viewport/)).toBeInTheDocument();
    expect(dialog.querySelector('.guided-help-highlight')).toBeNull();
    expect(dialog.querySelectorAll('.guided-help-dim')).toHaveLength(1);
    expect(dialog.querySelector('.guided-help-dim--full')).toBeInTheDocument();
    await act(async () => {
      const target = document.getElementById('tour-area')!;
      target.dataset.box = '20,60,260,460';
      target.style.display = 'block';
    });
    flushFrame();
    expect(getHighlight(dialog)).toHaveStyle({ left: '8px', top: '48px', width: '284px', height: '484px' });
    expect(within(dialog).queryByText(/This area is outside/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/This control is/)).not.toBeInTheDocument();
  });

  it('discovers a missing main area when it is rendered later', async () => {
    mountDashboard(<div data-testid="late-area-host" />);
    const dialog = await openHelp();
    expect(within(dialog).getByText(/This area is unavailable in the current view/)).toBeInTheDocument();
    expect(dialog.querySelector('.guided-help-highlight')).toBeNull();
    await act(async () => {
      const target = document.createElement('section');
      target.id = 'tour-area';
      target.dataset.box = '20,60,260,460';
      screen.getByTestId('late-area-host').append(target);
    });
    flushFrame();
    expect(getHighlight(dialog)).toHaveStyle({ left: '8px', top: '48px', width: '284px', height: '484px' });
    expect(within(dialog).queryByText(/This area is unavailable/)).not.toBeInTheDocument();
  });

  it('exposes the matching compact-area CSS scope only for its step and removes it on close', async () => {
    render(<><aside className="calculator-tabs" data-box="10,60,160,500" />
      <section className="calculator-attacks-zone" data-box="120,60,500,420" />
      <aside className="calculator-dice-host" data-box="10,60,300,230">
        <section className="calculator-dice-probability-toy" data-box="20,70,280,200" />
      </aside>
      <div className="calculator-results-zone" data-box="500,60,400,500" /><GuidedHelp surface="calculator" /></>);
    const dialog = await openHelp();
    expect(dialog).toHaveAttribute('data-step-target', '.calculator-tabs');
    advanceToStep(dialog, 'Main calculator');
    expect(dialog).toHaveAttribute('data-step-target', '.calculator-attacks-zone');
    expect(getHighlight(dialog)).toHaveStyle({ left: '108px', top: '48px', width: '524px', height: '444px' });
    advanceToStep(dialog, 'Dice probabilities');
    expect(dialog).toHaveAttribute('data-step-target', '.calculator-dice-host');
    advanceToStep(dialog, 'Analytics');
    expect(dialog).toHaveAttribute('data-step-target', '.calculator-results-zone');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Finish guided help' }));
    expect(document.querySelector('.guided-help-dialog[data-step-target]')).toBeNull();
    expect(document.querySelector('.calculator-tabs')).not.toHaveClass('calculator-tabs--compact-open');
    expect(document.querySelector('.calculator-tabs')).not.toHaveAttribute('style');
    expect(document.querySelector('.calculator-dice-host')).not.toHaveAttribute('style');
  });

  it.each(['Help', 'unmount'] as const)('restores only tour-scrolled ancestor/window positions on %s', async closeWith => {
    // Keep the real app areas connected when only the help feature is unmounted.
    render(<><div data-testid="scrollport"><section id="tour-area" data-box="20,60,200,350" /></div>
      <div data-testid="unrelated-scrollport" /></>);
    const rendered = render(<GuidedHelp surface="dashboard" />);
    const scrollport = screen.getByTestId('scrollport');
    const unrelated = screen.getByTestId('unrelated-scrollport');
    scrollport.scrollTop = 41;
    scrollport.scrollLeft = 7;
    unrelated.scrollTop = 80;
    scrollIntoView.mockImplementationOnce(function (this: Element) {
      this.parentElement!.scrollTop = 250;
      this.parentElement!.scrollLeft = 27;
    });
    const dialog = await openHelp();
    expect(scrollport.scrollTop).toBe(250);
    unrelated.scrollTop = 123;
    if (closeWith === 'unmount') rendered.unmount();
    else fireEvent.click(within(dialog).getByRole('button', { name: 'Help' }));
    expect(scrollport.scrollTop).toBe(41);
    expect(scrollport.scrollLeft).toBe(7);
    expect(unrelated.scrollTop).toBe(123);
    expect(scrollWindow).toHaveBeenCalledWith({ left: 0, top: 0, behavior: 'instant' });
    if (closeWith === 'Help') {
      await waitFor(() => expect(screen.getByRole('button', { name: 'Help' })).toHaveFocus());
    }
  });

  it('supports display:contents result areas using a single union of real child content bounds', async () => {
    mountDashboard(<section id="tour-area" style={{ display: 'contents' }}>
      <div data-box="0,50,240,140" style={{ padding: '10px', border: '10px solid' }} />
      <div data-box="10,170,220,170" style={{ padding: '6px', border: '4px solid' }} /></section>);
    const dialog = await openHelp();
    expect(getHighlight(dialog)).toHaveStyle({ left: '8px', top: '58px', width: '224px', height: '284px' });
    expect(within(dialog).queryByText(/This area is unavailable/)).not.toBeInTheDocument();
  });

  it('tolerates StrictMode effect cleanup and queued native close events across immediate close/reopen', async () => {
    render(<StrictMode>{dashboardView()}</StrictMode>);
    let dialog = await openHelp();
    await act(async () => {});
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(dialog).toHaveAttribute('open');
    expect(within(dialog).getByRole('heading', { name: 'First area' })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next step' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Help' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // This launcher is already prepared: reopen before the old native close event is delivered.
    dialog = clickPreparedHelp();
    await act(async () => {});
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(dialog).toHaveAttribute('open');
    expect(within(dialog).getByRole('status')).toHaveTextContent('1 / 2');
    expect(getHighlight(dialog)).toHaveStyle({ left: '8px', top: '48px', width: '284px', height: '484px' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Help' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Help' })).toHaveFocus());
  });
});
