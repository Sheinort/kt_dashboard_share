export type CalculatorMode = 'shoot' | 'fight';

export type PiercingMode = 'piercing' | 'piercingCrits';
export type AccurateMode = 'accurate' | 'criticalAccurate';
export type ReduceDamageMode = 'none' | 'all' | 'normal';

export type RerollState = {
  balanced: boolean;
  ceaseless: boolean;
  relentless: boolean;
  critFishRelentless?: boolean;
  basic: number;
};

export type SelectedRule = {
  id: string;
  quantity?: number;
  mode?: ReduceDamageMode;
  parameters?: Readonly<Record<string, number>>;
};

export type ShootAttacker = {
  weaponName: string;
  attack: number;
  hit: number;
  normalDamage: number;
  criticalDamage: number;
  mortalWounds: number;
  piercing: number;
  piercingMode: PiercingMode;
  accurate: number;
  accurateMode: AccurateMode;
  rerolls: RerollState;
  rules: SelectedRule[];
};

export type ShootTarget = {
  targetName: string;
  defence: number;
  save: number;
  retainedNormalSaves: number;
  retainedCriticalSaves: number;
  obscured: boolean;
  rerolls: RerollState;
  rules: SelectedRule[];
};

export type ShootAttack = {
  id: string;
  enabled: boolean;
  useCount: number;
  attacker: ShootAttacker;
  target: ShootTarget;
};

export type ShootState = {
  targetHealth: number;
  attacks: ShootAttack[];
};

export type FighterStrategy = 'optimal' | 'killPriority' | 'mitigationPriority' | 'allStrike' | 'parryWhenPossible';
export type RetaliatorStrategy = 'optimal' | 'damagePriority' | 'mitigationPriority' | 'allStrike' | 'parryWhenPossible';
export type FightStrategy = FighterStrategy | RetaliatorStrategy;

export type FightProfile = {
  weaponName: string;
  attack: number;
  hit: number;
  normalDamage: number;
  criticalDamage: number;
  rerolls: RerollState;
  rules: SelectedRule[];
};

export type FightSection = {
  id: string;
  enabled: boolean;
  useCount: number;
  fighter: FightProfile;
  retaliator: FightProfile;
};

export type FightState = {
  fighterHealth: number;
  retaliatorHealth: number;
  fighterStrategy: FighterStrategy;
  retaliatorStrategy: RetaliatorStrategy;
  fights: FightSection[];
};

export type CalculatorTab = {
  id: string;
  name: string;
  nameSource?: 'auto' | 'manual';
  autoNameNumber?: number;
  titleChances?: Partial<Record<CalculatorMode, { inputKey: string; probability: number }>>;
  profileOrigins?: Record<string, ProfileOrigin>;
  mode: CalculatorMode;
  shoot: ShootState;
  fight: FightState;
};

export type ProfileOrigin = {
  weaponId: string;
  name: string;
  mode: CalculatorMode;
  profile: ShootAttacker | FightProfile;
  operativeHealth?: number;
};

export type CalculatorWorkspace = {
  schemaVersion: number;
  tabs: CalculatorTab[];
  activeTabId: string;
  pinnedPanelOpen: boolean;
  pinnedPanelWidth: number;
  window: CalculatorWindowState;
};

export type CalculatorWindowState = {
  x?: number;
  y?: number;
  width: number;
  height: number;
};

export type CalculatorPin = {
  id: string;
  name: string;
  position: number;
  input: CalculatorTab;
  result: unknown;
  createdAt: string;
  updatedAt: string;
};

export type CalculatorRecent = {
  id: string;
  fingerprint: string;
  input: CalculatorTab;
  createdAt: string;
};

export type CalculatorWeaponMode = 'shoot' | 'fight';

type CalculatorWeaponBase = {
  id: string;
  name: string;
  nameKey: string;
  createdAt: string;
  updatedAt: string;
};

export type CalculatorWeapon =
  | (CalculatorWeaponBase & {
      mode: 'shoot';
      profile: ShootAttacker;
      operativeHealth?: null;
    })
  | (CalculatorWeaponBase & {
      mode: 'fight';
      profile: FightProfile;
      operativeHealth: number;
    });

export type CalculatorTarget = {
  id: string;
  name: string;
  nameKey: string;
  targetHealth: number;
  profile: ShootTarget;
  createdAt: string;
  updatedAt: string;
};
