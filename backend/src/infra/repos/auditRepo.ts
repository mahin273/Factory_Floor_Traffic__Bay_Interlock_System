import { PoolClient } from 'pg';
import {
  AuditEntry,
  AuditEventType,
  Direction,
  Mode,
  Stage,
  VehicleType,
} from '../../domain/types.js';
import { Queryable } from './junctionsRepo.js';

export interface AuditRow {
  id: number;
  junction_id: string;
  ts: number;
  event_type: AuditEventType;
  ref_id: string | null;
  cause_id: string | null;
  direction: Direction | null;
  vehicle_type: VehicleType | null;
  mode_before: Mode | null;
  mode_after: Mode | null;
  stage: Stage | null;
  actor: string | null;
  result: string;
  payload: Record<string, unknown> | null;
}

export interface HistoryQuery {
  types?: string[];
  direction?: Direction;
  mode?: Mode;
  q?: string;
  from?: number;
  to?: number;
  order: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export async function appendMany(
  client: PoolClient,
  junctionId: string,
  ts: number,
  entries: AuditEntry[],
): Promise<AuditRow[]> {
  const inserted: AuditRow[] = [];
  for (const entry of entries) {
    const { rows } = await client.query<AuditRow>(
      `INSERT INTO audit_log (
        junction_id, ts, event_type, ref_id, cause_id,
        direction, vehicle_type, mode_before, mode_after,
        stage, actor, result, payload
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)
      RETURNING *`,
      [
        junctionId,
        ts,
        entry.eventType,
        entry.refId,
        entry.causeId,
        entry.direction,
        entry.vehicleType,
        entry.modeBefore,
        entry.modeAfter,
        entry.stage,
        entry.actor,
        entry.result,
        entry.payload ? JSON.stringify(entry.payload) : null,
      ],
    );
    if (rows[0]) {
      inserted.push(rows[0]);
    }
  }
  return inserted;
}

export async function queryHistory(
  db: Queryable,
  junctionId: string,
  query: HistoryQuery,
): Promise<{ items: AuditRow[]; total: number; page: number; page_size: number }> {
  const conditions: string[] = ['junction_id = $1'];
  const params: unknown[] = [junctionId];

  if (query.types && query.types.length > 0) {
    params.push(query.types);
    conditions.push(`event_type = ANY($${params.length}::text[])`);
  }
  if (query.direction) {
    params.push(query.direction);
    conditions.push(`direction = $${params.length}`);
  }
  if (query.mode) {
    params.push(query.mode);
    conditions.push(`mode_after = $${params.length}`);
  }
  if (query.q && query.q.length > 0) {
    const escaped = query.q.replace(/[\\%_]/g, '\\$&');
    params.push(`${escaped}%`);
    conditions.push(`ref_id LIKE $${params.length} ESCAPE '\\'`);
  }
  if (query.from !== undefined) {
    params.push(query.from);
    conditions.push(`ts >= $${params.length}`);
  }
  if (query.to !== undefined) {
    params.push(query.to);
    conditions.push(`ts <= $${params.length}`);
  }

  const whereClause = conditions.join(' AND ');
  const countRes = await db.query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM audit_log WHERE ${whereClause}`,
    params,
  );
  const total = Number(countRes.rows[0]?.cnt ?? 0);

  const dirSql = query.order === 'asc' ? 'ASC' : 'DESC';
  const offset = (query.page - 1) * query.pageSize;
  const dataParams = [...params, query.pageSize, offset];

  const { rows } = await db.query<AuditRow>(
    `SELECT * FROM audit_log
     WHERE ${whereClause}
     ORDER BY ts ${dirSql}, id ${dirSql}
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );

  return {
    items: rows,
    total,
    page: query.page,
    page_size: query.pageSize,
  };
}
