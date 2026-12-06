import { PoolClient } from 'pg';
import { Queryable } from './junctionsRepo.js';

export interface StoredCommandResponse {
  httpStatus: number;
  body: Record<string, unknown>;
}

export interface ProcessedCommandRecord {
  command_id: string;
  junction_id: string;
  response: StoredCommandResponse;
  at: number;
}

export async function findCommandById(
  db: Queryable,
  commandId: string,
): Promise<ProcessedCommandRecord | null> {
  const { rows } = await db.query<ProcessedCommandRecord>(
    'SELECT command_id, junction_id, response, at FROM processed_commands WHERE command_id = $1',
    [commandId],
  );
  return rows[0] ?? null;
}

export async function insertProcessedCommand(
  client: PoolClient,
  commandId: string,
  junctionId: string,
  response: StoredCommandResponse,
  at: number,
): Promise<void> {
  await client.query(
    `INSERT INTO processed_commands (command_id, junction_id, response, at)
     VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (command_id) DO NOTHING`,
    [commandId, junctionId, JSON.stringify(response), at],
  );
}
