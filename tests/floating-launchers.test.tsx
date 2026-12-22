// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const baseStyles = readFileSync('src/app/base.css', 'utf8');
const settingsStyles = readFileSync('src/app/settings.css', 'utf8');
const helpStyles = readFileSync('src/app/guided-help.css', 'utf8');
let stylesheet: HTMLStyleElement;

beforeEach(() => {
  stylesheet = document.createElement('style');
  stylesheet.textContent = `${baseStyles}\n${settingsStyles}\n${helpStyles}`;
  document.head.append(stylesheet);
});

afterEach(() => stylesheet.remove());

function ruleFor(selector: string, property?: string, value?: string) {
  const rule = Array.from(stylesheet.sheet!.cssRules)
    .find((entry): entry is CSSStyleRule => entry instanceof CSSStyleRule
      && entry.selectorText.split(',').some(part => part.trim() === selector)
      && (!property || entry.style.getPropertyValue(property) !== '')
      && (value === undefined || entry.style.getPropertyValue(property!) === value));
  expect(rule, `CSS rule ${selector}`).toBeDefined();
  return rule!.style;
}

function lastRuleFor(selector: string) {
  const rule = Array.from(stylesheet.sheet!.cssRules)
    .filter((entry): entry is CSSStyleRule => entry instanceof CSSStyleRule
      && entry.selectorText.split(',').some(part => part.trim() === selector))
    .at(-1);
  expect(rule, `CSS rule ${selector}`).toBeDefined();
  return rule!.style;
}

describe('floating launcher CSS contracts', () => {
  it('matches Settings typography and compact control styling while retaining Help dimensions and placement', () => {
    const settings = ruleFor('.app-settings-button');
    const help = ruleFor('.guided-help-toggle', 'width');
    const common = ruleFor('.guided-help-toggle', 'font-family');

    expect(ruleFor(':root').getPropertyValue('font-family')).toBe('var(--ui-font-family)');
    expect(common.getPropertyValue('font-family')).toBe('var(--ui-font-family)');
    expect(ruleFor('.guided-help-toggle', 'font-size', '12px').getPropertyValue('font-size'))
      .toBe(settings.getPropertyValue('font-size'));
    expect(help.getPropertyValue('font-weight')).toBe(settings.getPropertyValue('font-weight'));
    expect(help.getPropertyValue('line-height')).toBe('normal');
    expect(help.getPropertyValue('border-radius')).toBe(ruleFor('button', 'border-radius').getPropertyValue('border-radius'));
    expect(common.getPropertyValue('border')).toBe(settings.getPropertyValue('border'));
    expect(common.getPropertyValue('background')).toBe(settings.getPropertyValue('background'));
    expect(common.getPropertyValue('color')).toBe(settings.getPropertyValue('color'));
    expect(help.getPropertyValue('box-sizing')).toBe(settings.getPropertyValue('box-sizing'));
    expect(help.getPropertyValue('padding')).toBe(settings.getPropertyValue('padding'));
    expect(help.getPropertyValue('gap')).toBe(settings.getPropertyValue('gap'));
    expect(help.getPropertyValue('min-height')).toBe(settings.getPropertyValue('min-height'));

    expect(help.getPropertyValue('font-size')).toBe('12px');
    expect(help.getPropertyValue('font-weight')).toBe('700');
    expect(help.getPropertyValue('border-radius')).toBe('0px');
    expect(help.getPropertyValue('padding')).toBe('6px 11px');
    expect(help.getPropertyValue('gap')).toBe('7px');
    expect(help.getPropertyValue('width')).toBe('var(--ui-help-button-width)');
    expect(help.getPropertyValue('height')).toBe('var(--ui-floating-control-height)');
    expect(help.getPropertyValue('position')).toBe('fixed');
    expect(help.getPropertyValue('right')).toBe('var(--ui-floating-edge)');
    expect(help.getPropertyValue('bottom')).toBe(settings.getPropertyValue('bottom'));

    const settingsIcon = ruleFor('.app-settings-icon');
    const helpIcon = ruleFor('.guided-help-icon');
    expect(helpIcon.getPropertyValue('width')).toBe(settingsIcon.getPropertyValue('width'));
    expect(helpIcon.getPropertyValue('height')).toBe(settingsIcon.getPropertyValue('height'));
    expect(helpIcon.getPropertyValue('width')).toBe('15px');
    expect(helpIcon.getPropertyValue('height')).toBe('15px');
  });

  it('uses the larger launcher text without changing the fixed control geometry', () => {
    const settings = lastRuleFor('.app-settings-button');
    const help = lastRuleFor('.guided-help-toggle');
    expect(settings.getPropertyValue('font-size')).toBe('12px');
    expect(help.getPropertyValue('font-size')).toBe('12px');
    expect(settings.getPropertyValue('height')).toBe('var(--ui-floating-control-height)');
    expect(help.getPropertyValue('height')).toBe(settings.getPropertyValue('height'));
    expect(help.getPropertyValue('width')).toBe('var(--ui-help-button-width)');
    expect(help.getPropertyValue('right')).toBe('var(--ui-floating-edge)');
    expect(help.getPropertyValue('bottom')).toBe(settings.getPropertyValue('bottom'));
  });

  it('matches hover, pointer-focus reset, and keyboard focus-ring styling without losing the modal indication', () => {
    const settingsHover = ruleFor('.app-settings-button:hover');
    const helpHover = ruleFor('.guided-help-toggle:hover');
    expect(helpHover.getPropertyValue('border-color')).toBe(settingsHover.getPropertyValue('border-color'));
    expect(helpHover.getPropertyValue('background')).toBe(settingsHover.getPropertyValue('background'));
    expect(ruleFor('.guided-help-toggle:hover:not(:disabled)').getPropertyValue('color'))
      .toBe(settingsHover.getPropertyValue('color'));

    const settingsPointerFocus = ruleFor('.app-settings-button--pointer-focus:focus');
    const helpPointerFocus = ruleFor('.guided-help-toggle--pointer-focus:focus:not(:disabled)');
    for (const property of ['border-color', 'background', 'color']) {
      expect(helpPointerFocus.getPropertyValue(property)).toBe(settingsPointerFocus.getPropertyValue(property));
    }

    const settingsFocus = ruleFor('.app-settings-button:focus-visible');
    const helpFocus = ruleFor('.guided-help-toggle:focus-visible');
    expect(helpFocus.getPropertyValue('outline')).toBe(settingsFocus.getPropertyValue('outline'));
    expect(helpFocus.getPropertyValue('outline-offset')).toBe(settingsFocus.getPropertyValue('outline-offset'));

    const modalHelp = ruleFor('.guided-help-dialog > .guided-help-toggle');
    expect(modalHelp.getPropertyValue('z-index')).toBe('4');
    expect(modalHelp.getPropertyValue('background')).toBe('var(--ui-control-on)');
    expect(modalHelp.getPropertyValue('border-color')).toBe('var(--ui-focus)');
    expect(ruleFor('.guided-help-toggle:disabled').getPropertyValue('color')).toBe('var(--ui-text-disabled)');
    expect(ruleFor('.guided-help-toggle:disabled').getPropertyValue('cursor')).toBe('progress');
  });
});
