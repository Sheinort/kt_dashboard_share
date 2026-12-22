import { useMemo, useState, type MouseEvent } from 'react';
import { formatProbability } from '../domain/calculator/analytics';
import {
  calculateDiceComparisonProbability,
  COMPARISON_OPERATORS,
  COMPARISON_OPERATOR_LABELS,
  FACE_VALUES,
  MAX_DICE_COUNT,
  MIN_DICE_COUNT,
  parseFaceValue,
  type ComparisonOperator,
  type FaceValue,
} from '../domain/dice/comparison';
import { CalculatorValueCombobox } from './CalculatorValueCombobox';
import { configuredModifierBindings, modifierIsPressed } from './settings/modifier-gesture';

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function stepOnModifierClick(
  event: MouseEvent<HTMLInputElement | HTMLSelectElement>,
  current: number,
  minimum: number,
  maximum: number,
  apply: (value: number) => void,
  stepUpModifier: 'ctrl' | 'alt' | 'shift' | 'meta',
  stepDownModifier: 'ctrl' | 'alt' | 'shift' | 'meta',
): void {
  const stepUp = modifierIsPressed(event, stepUpModifier);
  const stepDown = modifierIsPressed(event, stepDownModifier);
  if (!stepUp && !stepDown) return;
  event.preventDefault();
  const next = clamp(current + (stepUp ? 1 : -1), minimum, maximum);
  apply(next);
}

export function DiceProbabilityToy() {
  const [diceCount, setDiceCount] = useState(4);
  const [requiredDice, setRequiredDice] = useState(1);
  const [operator, setOperator] = useState<ComparisonOperator>('>=');
  const [face, setFace] = useState<FaceValue>(5);

  const probability = useMemo(() => calculateDiceComparisonProbability(diceCount, requiredDice, operator, face), [diceCount, face, operator, requiredDice]);
  const updateDiceCount = (value: number) => {
    setDiceCount(value);
    setRequiredDice((current) => Math.min(current, value));
  };
  const modifierStep = (event: MouseEvent<HTMLInputElement | HTMLSelectElement>, current: number, minimum: number, maximum: number, apply: (value: number) => void) => {
    const { stepUpModifier, stepDownModifier } = configuredModifierBindings();
    stepOnModifierClick(event, current, minimum, maximum, apply, stepUpModifier, stepDownModifier);
  };

  return <section className="calculator-dice-probability-toy" data-testid="dice-probability-toy" aria-label="Dice probability">
    <div className="calculator-dice-heading-line"><h3>Dice Probability:</h3><strong className="calculator-dice-result" role="status" aria-live="polite">{formatProbability(probability)}</strong></div>
    <div className="calculator-dice-line calculator-dice-count-line">
      <span className="calculator-dice-line-label">Amount of dice:</span>
      <span className="calculator-dice-line-content"><CalculatorValueCombobox id="dice-probability-count" label="Amount of dice" inputAriaLabel="Number of dice to throw" value={diceCount} min={MIN_DICE_COUNT} max={MAX_DICE_COUNT} maxMenuOptions={100} className="calculator-dice-count-control" onChange={updateDiceCount} /></span>
    </div>

    <div className="calculator-dice-line calculator-dice-question-line" aria-label={`At least ${requiredDice} ${requiredDice === 1 ? 'die is' : 'dice are'} ${COMPARISON_OPERATOR_LABELS[operator]} ${face}`}>
      <span className="calculator-dice-line-label">At least</span>
      <span className="calculator-dice-line-content calculator-dice-question-content"><CalculatorValueCombobox id="dice-probability-required" label="At least" inputAriaLabel="Number of dice required" value={requiredDice} min={MIN_DICE_COUNT} max={diceCount} maxMenuOptions={100} className="calculator-dice-required" onChange={setRequiredDice} /><span>{requiredDice === 1 ? 'die is' : 'dice are'}</span><select aria-label="Face comparison" value={operator} onChange={(event) => setOperator(event.target.value as ComparisonOperator)}>
        {COMPARISON_OPERATORS.map((value) => <option key={value} value={value}>{COMPARISON_OPERATOR_LABELS[value]}</option>)}
      </select><div className="calculator-dice-face-control"><select className="calculator-dice-face" aria-label="Die face" value={face} onChange={(event) => { const parsed = parseFaceValue(event.target.value); if (parsed !== null) setFace(parsed); }} onClick={(event) => modifierStep(event, face, 1, 6, (value) => setFace(value as FaceValue))}>
        {FACE_VALUES.map((value) => <option key={value} value={value}>{value}</option>)}
      </select></div></span>
    </div>
  </section>;
}
