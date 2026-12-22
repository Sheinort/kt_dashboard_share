// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installMiddleClick } from '../src/app/middle-click';

let dispose: (() => void) | undefined;
afterEach(() => { dispose?.(); document.body.replaceChildren(); });
const middleClick = (target: Element, extra = {}) => {
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 1, ...extra }));
  return target.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1, ...extra }));
};
describe('wheel-button activation', () => {
  it('activates nested button content exactly once as a left click and focuses its control', () => {
    document.body.innerHTML = '<button><span>Action</span></button>';
    const button = document.querySelector('button')!;
    const clicked = vi.fn(); button.addEventListener('click', clicked);
    dispose = installMiddleClick(document);
    expect(middleClick(button.firstElementChild!)).toBe(false);
    expect(clicked).toHaveBeenCalledOnce();
    expect((clicked.mock.calls[0]![0] as MouseEvent).button).toBe(0);
    expect(document.activeElement).toBe(button);
  });
  it('activates checkbox labels and text inputs with their normal focus behavior', () => {
    document.body.innerHTML = '<label><input type="checkbox">Enabled</label><input id="number">';
    dispose = installMiddleClick(document);
    middleClick(document.querySelector('label')!);
    expect(document.querySelector<HTMLInputElement>('[type=checkbox]')!.checked).toBe(true);
    const number = document.getElementById('number')!;
    middleClick(number);
    expect(document.activeElement).toBe(number);
  });
  it('preserves modifier stepping and respects a prevented mousedown', () => {
    document.body.innerHTML = '<input>';
    dispose = installMiddleClick(document);
    const input = document.querySelector('input')!;
    input.addEventListener('mousedown', e => e.preventDefault());
    const click = vi.fn(); input.addEventListener('click', click);
    middleClick(input, { ctrlKey: true });
    expect((click.mock.calls[0]![0] as MouseEvent).ctrlKey).toBe(true);
    expect(document.activeElement).not.toBe(input);
  });
  it('does not activate disabled controls or reinterpret other mouse buttons', () => {
    document.body.innerHTML = '<button disabled>Disabled</button><button aria-disabled="true">Unavailable</button><button>Action</button>';
    dispose = installMiddleClick(document);
    const clicked = vi.fn(); document.addEventListener('click', clicked, { once: true });
    const buttons = document.querySelectorAll('button');
    middleClick(buttons[0]!); middleClick(buttons[1]!);
    buttons[2]!.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 2 }));
    expect(clicked).not.toHaveBeenCalled();
    buttons[2]!.click(); expect(clicked).toHaveBeenCalledOnce();
  });
});
