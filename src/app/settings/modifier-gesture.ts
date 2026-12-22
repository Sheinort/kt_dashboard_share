import type { ModifierKey } from '../../domain/settings-types';

type ModifierState = { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean };

export function configuredModifierBindings(): { stepUpModifier: ModifierKey; stepDownModifier: ModifierKey } {
  const { stepUpModifier, stepDownModifier } = document.documentElement.dataset;
  return {
    stepUpModifier: (stepUpModifier || 'ctrl') as ModifierKey,
    stepDownModifier: (stepDownModifier || 'alt') as ModifierKey,
  };
}

export function modifierIsPressed(event: ModifierState, modifier: ModifierKey): boolean {
  return event[`${modifier}Key` as keyof ModifierState];
}
