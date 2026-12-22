export interface VerificationCase { id: string; request: Record<string, unknown> }
export function corpus(): VerificationCase[];
export function runLines(command: string, args: string[], cases: VerificationCase[]): Promise<unknown[]>;
export function compare(a: unknown, b: unknown, path?: string): void;
export function assertMass(value: unknown, path?: string): void;
