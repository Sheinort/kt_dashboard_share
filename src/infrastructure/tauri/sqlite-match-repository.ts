import { z } from 'zod';
import { calculateMatchScore, matchInputSchema, storedMatchSchema } from '../../domain/match';
import type { MatchInput } from '../../domain/match';
import { MatchNotFoundError } from '../../repositories/match-repository';
import type { MatchRecord, MatchRepository, MatchSource } from '../../repositories/match-repository';
import type { DatabaseProvider } from './database';

const columns = `id, match_date AS matchDate, your_team_id AS yourTeamId,
  opponent_team_id AS opponentTeamId, opponent_name AS opponentName, map_id AS mapId,
  opponent_score AS opponentScore, crit_op_id AS critOpId, crit_op_score AS critOpScore,
  tac_op_id AS tacOpId, tac_op_score AS tacOpScore, kill_op_score AS killOpScore,
  primary_category AS primaryCategory, notes, created_at AS createdAt, updated_at AS updatedAt`;

function records(rows: unknown): MatchRecord[] {
  return z.array(storedMatchSchema).parse(rows).map((match) => ({ ...match, calculated: calculateMatchScore(match) }));
}

function values(input: MatchInput): unknown[] {
  return [input.matchDate, input.yourTeamId, input.opponentTeamId, input.opponentName,
    input.mapId, input.opponentScore, input.critOpId, input.critOpScore, input.tacOpId,
    input.tacOpScore, input.killOpScore, input.primaryCategory, input.notes];
}

export class SqliteMatchRepository implements MatchRepository {
  constructor(private readonly database: DatabaseProvider, private readonly newId: () => string = () => crypto.randomUUID()) {}

  async list(): Promise<MatchRecord[]> {
    const database = await this.database();
    return records(await database.select<unknown>(`SELECT ${columns} FROM matches
      ORDER BY COALESCE(match_date, substr(created_at, 1, 10)) DESC, created_at DESC, id ASC`));
  }

  async get(id: string): Promise<MatchRecord | null> {
    const database = await this.database();
    return records(await database.select<unknown>(`SELECT ${columns} FROM matches WHERE id = $1`, [id]))[0] ?? null;
  }

  async create(input: MatchInput): Promise<MatchRecord> {
    const parsed = matchInputSchema.parse(input);
    const id = z.string().min(1).parse(this.newId());
    const database = await this.database();
    await database.execute(`INSERT INTO matches (
      match_date, your_team_id, opponent_team_id, opponent_name, map_id, opponent_score,
      crit_op_id, crit_op_score, tac_op_id, tac_op_score, kill_op_score, primary_category, notes, id
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [...values(parsed), id]);
    return this.require(id);
  }

  async update(id: string, input: MatchInput): Promise<MatchRecord> {
    const parsed = matchInputSchema.parse(input);
    const database = await this.database();
    const result = await database.execute(`UPDATE matches SET match_date=$1, your_team_id=$2,
      opponent_team_id=$3, opponent_name=$4, map_id=$5, opponent_score=$6,
      crit_op_id=$7, crit_op_score=$8, tac_op_id=$9, tac_op_score=$10, kill_op_score=$11,
      primary_category=$12, notes=$13,
      updated_at=MAX(updated_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) WHERE id=$14`, [...values(parsed), id]);
    if (result.rowsAffected === 0) throw new MatchNotFoundError(id);
    return this.require(id);
  }

  async delete(id: string): Promise<boolean> {
    const database = await this.database();
    const result = await database.execute('DELETE FROM matches WHERE id = $1', [id]);
    return result.rowsAffected > 0;
  }

  async getSource(id: string): Promise<MatchSource | null> {
    const database = await this.database();
    const rows = z.array(z.object({ seedBatchId: z.string(), sourceRow: z.number().int().positive(), originalValues: z.string() }))
      .parse(await database.select<unknown>(`SELECT seed_batch_id AS seedBatchId, source_row AS sourceRow,
        original_values AS originalValues FROM match_sources WHERE match_id=$1`, [id]));
    const row = rows[0];
    return row ? { ...row, originalValues: z.record(z.string(), z.unknown()).parse(JSON.parse(row.originalValues)) } : null;
  }

  private async require(id: string): Promise<MatchRecord> {
    const record = await this.get(id);
    if (!record) throw new MatchNotFoundError(id);
    return record;
  }
}
