// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {afterEach, expect, it} from 'vitest';
import SettingTooltip from '../src/app/SettingTooltip';
afterEach(cleanup);
it('keeps a keyboard explanation open when focus scrolls the field into view, and dismisses on Escape', () => {
  render(<section className="calculator-profile-panel"><button aria-label="Weapon skill" data-tooltip="Weapon skill">4+</button><SettingTooltip /></section>);
  const input=screen.getByRole('button');
  act(()=>input.focus());
  expect(screen.getByRole('tooltip')).toHaveTextContent('minimum D6 face');
  expect(screen.getByRole('tooltip').querySelector('em')).toHaveTextContent('Classify each D6 face');
  fireEvent.scroll(window);
  expect(screen.getByRole('tooltip')).toBeVisible();
  expect(input.getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id);
  fireEvent.keyDown(window,{key:'Escape'});
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  expect(input).toHaveAttribute('data-tooltip','Weapon skill');
});
