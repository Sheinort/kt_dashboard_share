export type ModifierKey = 'ctrl' | 'alt' | 'shift' | 'meta';

export type UiSettings = {
  themeId: string;
  layoutMode: 'desktop' | 'mobile';
  rulePresentation: 'list' | 'buttons';
  stepperButtons: boolean | null;
  bindings: {
    common: { stepUpModifier: ModifierKey; stepDownModifier: ModifierKey };
    dashboard: { addMatch: string; openCalculator: string };
    calculator: { newTab: string };
  };
};
