import type { CalculatorPin, CalculatorRecent, CalculatorTab, CalculatorTarget, CalculatorWeapon, CalculatorWorkspace } from '../domain/calculator/types';

export interface CalculatorWorkspaceRepository {
  loadWorkspace(): Promise<CalculatorWorkspace | null>;
  saveWorkspace(workspace: CalculatorWorkspace): Promise<void>;
  /** Atomically archive the untouched stored row before removing it for recovery. */
  archiveAndResetWorkspace?(): Promise<void>;
}

export interface CalculatorPinRepository {
  list(): Promise<CalculatorPin[]>;
  create(input: Omit<CalculatorPin, 'id' | 'createdAt' | 'updatedAt'>): Promise<CalculatorPin>;
  update(input: CalculatorPin): Promise<CalculatorPin>;
  delete(id: string): Promise<void>;
  reorder(ids: string[]): Promise<void>;
}

export interface CalculatorRecentRepository {
  list(): Promise<CalculatorRecent[]>;
  append(input: Omit<CalculatorRecent, 'id' | 'createdAt'>): Promise<CalculatorRecent>;
  trim(limit: number): Promise<void>;
}

export interface CalculatorWeaponRepository {
  list(mode?: CalculatorWeapon['mode']): Promise<CalculatorWeapon[]>;
  create(input: Omit<CalculatorWeapon, 'id' | 'createdAt' | 'updatedAt'>): Promise<CalculatorWeapon>;
  update(input: CalculatorWeapon): Promise<CalculatorWeapon>;
  delete(id: string): Promise<void>;
}

export interface CalculatorTargetRepository {
  list(): Promise<CalculatorTarget[]>;
  create(input: Omit<CalculatorTarget, 'id' | 'createdAt' | 'updatedAt'>): Promise<CalculatorTarget>;
  update(input: CalculatorTarget): Promise<CalculatorTarget>;
  delete(id: string): Promise<void>;
}

export interface CalculatorRepository {
  workspace: CalculatorWorkspaceRepository;
  pins: CalculatorPinRepository;
  recent: CalculatorRecentRepository;
  weapons: CalculatorWeaponRepository;
  targets: CalculatorTargetRepository;
}

export type CalculatorTabSnapshot = Pick<CalculatorTab, 'id' | 'name' | 'nameSource' | 'profileOrigins' | 'mode' | 'shoot' | 'fight'>;
