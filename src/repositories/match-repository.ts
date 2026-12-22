import type { MatchInput, MatchScore, StoredMatch } from '../domain/match';

export type MatchRecord = StoredMatch & { calculated: MatchScore };
export interface MatchSource {
  seedBatchId: string;
  sourceRow: number;
  originalValues: Record<string, unknown>;
}

export interface MatchRepository {
  list(): Promise<MatchRecord[]>;
  get(id: string): Promise<MatchRecord | null>;
  create(input: MatchInput): Promise<MatchRecord>;
  update(id: string, input: MatchInput): Promise<MatchRecord>;
  delete(id: string): Promise<boolean>;
  getSource(id: string): Promise<MatchSource | null>;
}

export class MatchNotFoundError extends Error {
  constructor(id: string) {
    super(`Match ${id} no longer exists.`);
    this.name = 'MatchNotFoundError';
  }
}
