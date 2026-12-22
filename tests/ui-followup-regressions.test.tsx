// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CalculatorWorkspace } from '../src/app/CalculatorWorkspace';
import Tooltip from '../src/app/Tooltip';
import { createDefaultCalculatorTab } from '../src/domain/calculator/defaults';
import { distinctTabNames } from '../src/domain/calculator/profile-identity';
import { calculatorTabSchema } from '../src/domain/calculator/validation';
import { nextSectionId } from '../src/domain/calculator/section-identity';

afterEach(() => { cleanup(); delete document.documentElement.dataset.tooltipInput; vi.useRealTimers(); });
it('renames only the title and keeps stats and profile names automatic', () => {
  render(<CalculatorWorkspace />);
  fireEvent.contextMenu(screen.getByRole('tab'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
  const editor = screen.getByRole('textbox', { name: 'Tab name' });
  expect(editor.tagName).toBe('INPUT');
  expect(editor).toHaveValue('Shoot');
  expect(editor.closest('form')!.querySelector('.calculator-tab-label')).toBeNull();
  expect(editor.closest('form')).not.toHaveTextContent('Unnamed');
  fireEvent.change(editor, { target: { value: 'My title' } });
  expect(editor).toHaveValue('My title');
  fireEvent.submit(editor.closest('form')!);
  const tab = screen.getByRole('tab', { name: /^My title / });
  expect(tab.querySelectorAll('.calculator-tab-label-line')).toHaveLength(3);
  expect(tab).toHaveTextContent('Unnamed - Unnamed');
  const attack = screen.getByRole('combobox', { name: 'Attack dice' });
  fireEvent.change(attack, { target: { value: '5' } });
  fireEvent.keyDown(attack, { key: 'Enter' });
  expect(tab.querySelectorAll('.calculator-tab-label-line')[1]).toHaveTextContent(/^5 /);
  fireEvent.contextMenu(tab);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
  expect(screen.getByRole('textbox', { name: 'Tab name' })).toHaveValue('My title');
  fireEvent.change(screen.getByRole('textbox', { name: 'Tab name' }), { target: { value: 'Cancelled' } });
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Tab name' }), { key: 'Escape' });
  expect(screen.getByRole('tab', { name: /^My title / })).toBeInTheDocument();
});
it('repairs persisted section collisions without dropping inputs and allocates unused identifiers', () => {
  const tab=createDefaultCalculatorTab('one');
  tab.shoot.attacks.push({...structuredClone(tab.shoot.attacks[0]!), attacker:{...tab.shoot.attacks[0]!.attacker,attack:5}});
  const restored=calculatorTabSchema.parse(tab);
  expect(restored.shoot.attacks.map(a=>a.id)).toEqual(['attack-1','attack-2']);
  expect(restored.shoot.attacks[1]!.attacker.attack).toBe(5);
  expect(nextSectionId('attack',[{id:'attack-1'},{id:'attack-3'}])).toBe('attack-2');
});
it('preserves assigned automatic numbers when inserting duplicates and leaves manual names alone', () => {
  const one=createDefaultCalculatorTab('one'), two={...createDefaultCalculatorTab('two'),autoNameNumber:2}, newTab=createDefaultCalculatorTab('new');
  const manual={...createDefaultCalculatorTab('manual'),nameSource:'manual' as const,name:'Custom'};
  const result=distinctTabNames([one,newTab,two,manual]);
  expect(result.map(t=>t.name.split('\n')[0])).toEqual(['Shoot','Shoot 3','Shoot 2','Custom']);
  expect(calculatorTabSchema.parse(result[2]).autoNameNumber).toBe(2);
});
it('keeps sequential headings and independent Delete buttons after add/delete/add', async () => {
  render(<CalculatorWorkspace />);
  fireEvent.click(screen.getByRole('button',{name:'Add attack (1/5)'}));
  fireEvent.click(screen.getByRole('button',{name:'Add attack (2/5)'}));
  const sections=()=>Array.from(document.querySelectorAll<HTMLElement>('.calculator-sequence-section'));
  fireEvent.click(within(sections()[1]!).getByRole('button',{name:'Delete'}));
  fireEvent.click(screen.getByRole('button',{name:'Add attack (2/5)'}));
  expect(sections().map(s=>s.querySelector('h3')?.textContent)).toEqual([undefined,'Attack 2','Attack 3']);
  for(const section of sections()) expect(within(section).getByRole('button',{name:'Delete'})).toBeEnabled();
  expect(new Set(Array.from(document.querySelectorAll('input[id]')).map(e=>e.id)).size).toBe(document.querySelectorAll('input[id]').length);
});
it('creates one numbered tab per add-tab action and resets one section while preserving siblings and a custom name', async () => {
  render(<CalculatorWorkspace />);
  await waitFor(()=>expect(screen.getByRole('button',{name:'Add calculator tab'})).toBeEnabled());
  fireEvent.click(screen.getByRole('button',{name:'Add calculator tab'}));
  expect(screen.getAllByRole('tab')).toHaveLength(2);
  expect(screen.getAllByRole('tab')[1]).toHaveTextContent('Shoot 2');
  expect(screen.getAllByRole('tab')).toHaveLength(2);
  fireEvent.contextMenu(screen.getAllByRole('tab')[1]!);
  fireEvent.click(screen.getByRole('menuitem',{name:'Rename'}));
  fireEvent.change(screen.getByRole('textbox',{name:'Tab name'}),{target:{value:'My setup'}});
  fireEvent.submit(screen.getByRole('textbox',{name:'Tab name'}).closest('form')!);
  fireEvent.click(screen.getByRole('button',{name:'Add attack (1/5)'}));
  fireEvent.click(screen.getByRole('button',{name:'Reset attack 1'}));
  expect(screen.getByRole('heading',{name:'Attack 2'})).toBeInTheDocument();
  expect(screen.getAllByRole('tab')[1]).toHaveTextContent('My setup');
});
it('dismisses pointer-created tooltips even when a clicked field retains focus', () => {
  vi.useFakeTimers();
  document.documentElement.dataset.tooltipInput='pointer';
  render(<><button data-tooltip="Shared help" aria-label="Field"  /><Tooltip /></>);
  const input=screen.getByRole('button');
  fireEvent.pointerDown(input); act(()=>input.focus()); fireEvent.mouseOver(input);
  act(() => vi.advanceTimersByTime(1749));
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByRole('tooltip')).toHaveTextContent('Shared help');
  fireEvent.mouseOut(input,{relatedTarget:document.body});
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  expect(document.activeElement).toBe(input);
});
it('releases keyboard tooltip ownership when the pointer leaves the field without another focus event', () => {
  render(<><button data-tooltip="Field help" aria-label="Field"  /><aside>Results</aside><Tooltip /></>);
  const input=screen.getByRole('button');act(()=>input.focus());
  expect(screen.getByRole('tooltip')).toHaveTextContent('Field help');
  fireEvent.mouseOut(input,{relatedTarget:document.querySelector('aside')});
  fireEvent.mouseOver(document.querySelector('aside')!);
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  expect(document.activeElement).toBe(input);
});
it('highlights only the probability in the health tooltip', () => {
  render(<><button data-tooltip="<= 3 health 86.24%" data-tooltip-probability="true" aria-label="Probability"  /><Tooltip /></>);
  act(()=>screen.getByRole('button').focus());
  expect(screen.getByRole('tooltip').querySelector('.setting-tooltip-probability')).toHaveTextContent('86.24%');
  expect(screen.getByRole('tooltip')).toHaveTextContent('<= 3 health 86.24%');
});
it('shows Health Distribution pointer help immediately without waiting for the generic hover delay', () => {
  render(<><button data-tooltip="<= 3 health 86.24%" data-tooltip-probability="true" aria-label="Probability"  /><Tooltip /></>);
  fireEvent.mouseOver(screen.getByRole('button'),{clientX:400,clientY:200});
  expect(screen.getByRole('tooltip')).toHaveTextContent('<= 3 health 86.24%');
});

it.each(['shoot', 'fight'] as const)('hands off the last enabled %s section to the next, wrapping to the first', (mode) => {
  render(<CalculatorWorkspace />);
  if (mode === 'fight') fireEvent.click(screen.getByRole('button', { name: 'Shoot' }));
  expect(screen.queryByRole('checkbox', { name: 'Enabled' })).not.toBeInTheDocument();
  const add = mode === 'shoot' ? 'attack' : 'fight';
  const limit = mode === 'shoot' ? 5 : 3;
  fireEvent.click(screen.getByRole('button', { name: `Add ${add} (1/${limit})` }));
  fireEvent.click(screen.getByRole('button', { name: `Add ${add} (2/${limit})` }));
  const boxes = () => screen.getAllByRole('checkbox', { name: 'Enabled' });
  const enabled = () => boxes().map(box => (box as HTMLInputElement).checked);
  expect(boxes()).toHaveLength(3);
  fireEvent.click(boxes()[0]!);
  fireEvent.click(boxes()[1]!);
  expect(enabled()).toEqual([false, false, true]);
  fireEvent.click(boxes()[2]!);
  expect(enabled()).toEqual([true, false, false]);
  fireEvent.click(boxes()[0]!);
  expect(enabled()).toEqual([false, true, false]);
  fireEvent.click(boxes()[2]!);
  fireEvent.click(boxes()[1]!);
  expect(enabled()).toEqual([false, false, true]);
  expect(boxes()).toHaveLength(3);
});

