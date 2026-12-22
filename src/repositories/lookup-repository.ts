import type { LookupKind, LookupValue } from '../domain/lookups';

/** v1 is read-only: canonical names and aliases change through data migrations. */
export interface LookupRepository {
  list(kind: LookupKind, includeInactive?: boolean): Promise<LookupValue[]>;
  get(id: string): Promise<LookupValue | null>;
  resolve(kind: LookupKind, sourceName: string): Promise<LookupValue | null>;
}
