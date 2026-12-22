// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DiceProbabilityToy } from '../src/app/DiceProbabilityToy';

afterEach(cleanup);

describe('inline dice probability toy', () => {
  it('starts with the four-dice example', () => {
    render(<DiceProbabilityToy />);

    expect(screen.getByLabelText('Number of dice to throw')).toHaveValue('4');
    expect(screen.getByLabelText('Number of dice required')).toHaveValue('1');
    expect(screen.getByLabelText('Face comparison')).toHaveValue('>=');
    expect(screen.getByLabelText('Die face')).toHaveValue('5');
    expect(screen.getByRole('heading', { name: 'Dice Probability:' })).toBeInTheDocument();
    expect(screen.getByText('Amount of dice:')).toBeInTheDocument();
    expect(screen.getByText('At least')).toBeInTheDocument();
    expect(screen.getByText('Amount of dice:').parentElement).toContainElement(screen.getByLabelText('Number of dice to throw'));
    expect(screen.getByText('die is')).toBeInTheDocument();
    expect(screen.queryByText('P =')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('80.25%');
    expect(screen.getByRole('status').parentElement).toContainElement(screen.getByRole('heading', { name: 'Dice Probability:' }));
  });

  it('steps number inputs with ctrl-click and alt-click', () => {
    render(<DiceProbabilityToy />);
    const diceCount = screen.getByLabelText('Number of dice to throw');
    const requiredDice = screen.getByLabelText('Number of dice required');
    const face = screen.getByLabelText('Die face');

    fireEvent.click(diceCount, { ctrlKey: true });
    fireEvent.click(requiredDice, { ctrlKey: true });
    expect(screen.getByText('dice are')).toBeInTheDocument();
    fireEvent.click(face, { altKey: true });

    expect(diceCount).toHaveValue('5');
    expect(requiredDice).toHaveValue('2');
    expect(face).toHaveValue('4');

    fireEvent.click(diceCount, { altKey: true });
    fireEvent.click(requiredDice, { altKey: true });
    fireEvent.click(face, { ctrlKey: true });
    expect(diceCount).toHaveValue('4');
    expect(requiredDice).toHaveValue('1');
    expect(face).toHaveValue('5');
  });

  it('steps the face dropdown with ctrl-click and alt-click', () => {
    render(<DiceProbabilityToy />);
    const face = screen.getByLabelText('Die face');
    fireEvent.click(face, { ctrlKey: true });
    expect(face).toHaveValue('6');
    expect(screen.getByRole('status')).toHaveTextContent('51.77%');
    fireEvent.click(face, { altKey: true });
    expect(face).toHaveValue('5');
  });

  it('opens the same selectable value menu as calculator stat cells', () => {
    render(<DiceProbabilityToy />);
    fireEvent.click(screen.getByLabelText('Number of dice to throw'));
    const amountOptions = screen.getByRole('listbox', { name: 'Amount of dice options' });
    expect(amountOptions).toBeInTheDocument();
    fireEvent.click(amountOptions.querySelector('#dice-probability-count-option-5')!);
    expect(screen.getByLabelText('Number of dice to throw')).toHaveValue('5');

    fireEvent.click(screen.getByLabelText('Number of dice required'));
    expect(screen.getByRole('listbox', { name: 'At least options' })).toBeInTheDocument();
  });

  it('caps the required dice by the amount of dice', () => {
    render(<DiceProbabilityToy />);
    const diceCount = screen.getByLabelText('Number of dice to throw');
    const requiredDice = screen.getByLabelText('Number of dice required');

    fireEvent.click(requiredDice, { ctrlKey: true });
    fireEvent.click(requiredDice, { ctrlKey: true });
    fireEvent.click(requiredDice, { ctrlKey: true });
    expect(requiredDice).toHaveValue('4');

    fireEvent.click(requiredDice, { ctrlKey: true });
    expect(requiredDice).toHaveValue('4');

    fireEvent.click(diceCount, { altKey: true });
    expect(diceCount).toHaveValue('3');
    expect(requiredDice).toHaveValue('3');
  });
});
