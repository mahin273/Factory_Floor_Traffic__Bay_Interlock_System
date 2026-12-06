import { PoolClient } from 'pg';
import { getConfiguredDirections } from '../../domain/config.js';
import {
  applyVehicleEvent,
  emptyDirectionQueue,
  highestVehiclePriority,
  VehicleEvent,
  VehicleMarker,
} from '../../domain/queues.js';
import {
  Direction,
  JunctionConfig,
  QueueSnapshot,
  VehicleType,
} from '../../domain/types.js';
import { Queryable } from './junctionsRepo.js';

export interface QueuedVehicleRow {
  vehicle_id: string;
  vehicle_type: VehicleType;
  direction: Direction;
  arrived_seq: number;
  arrived_at: number;
}

export async function upsertVehicleEvent(
  client: PoolClient,
  junctionId: string,
  event: VehicleEvent,
): Promise<'APPLIED' | 'STALE'> {
  const { rows } = await client.query<{
    vehicle_id: string;
    vehicle_type: VehicleType;
    direction: Direction;
    arrived_seq: number | null;
    arrived_at: number | null;
    cleared_seq: number;
  }>(
    `SELECT vehicle_id, vehicle_type, direction, arrived_seq, arrived_at, cleared_seq
     FROM vehicles
     WHERE junction_id = $1 AND vehicle_id = $2`,
    [junctionId, event.vehicleId],
  );

  const existing: VehicleMarker | null = rows[0]
    ? {
        vehicleId: rows[0].vehicle_id,
        vehicleType: rows[0].vehicle_type,
        direction: rows[0].direction,
        arrivedSeq: rows[0].arrived_seq,
        arrivedAt: rows[0].arrived_at,
        clearedSeq: rows[0].cleared_seq,
      }
    : null;

  const { marker, outcome } = applyVehicleEvent(existing, event);
  if (outcome === 'STALE') {
    return 'STALE';
  }

  await client.query(
    `INSERT INTO vehicles (
      junction_id, vehicle_id, vehicle_type, direction,
      arrived_seq, arrived_at, cleared_seq
    ) VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (junction_id, vehicle_id) DO UPDATE SET
      vehicle_type = EXCLUDED.vehicle_type,
      direction = EXCLUDED.direction,
      arrived_seq = EXCLUDED.arrived_seq,
      arrived_at = EXCLUDED.arrived_at,
      cleared_seq = EXCLUDED.cleared_seq`,
    [
      junctionId,
      marker.vehicleId,
      marker.vehicleType,
      marker.direction,
      marker.arrivedSeq,
      marker.arrivedAt,
      marker.clearedSeq,
    ],
  );

  return 'APPLIED';
}

export async function getQueueSnapshot(
  db: Queryable,
  cfg: JunctionConfig,
  junctionId: string,
): Promise<QueueSnapshot> {
  const snapshot: QueueSnapshot = {};
  for (const dir of getConfiguredDirections(cfg)) {
    snapshot[dir] = emptyDirectionQueue();
  }

  const { rows } = await db.query<{
    direction: Direction;
    vehicle_type: VehicleType;
    cnt: number;
    oldest_arrived_at: number | null;
  }>(
    `SELECT direction, vehicle_type, COUNT(*)::int AS cnt, MIN(arrived_at) AS oldest_arrived_at
     FROM vehicles
     WHERE junction_id = $1 AND arrived_seq IS NOT NULL AND arrived_seq > cleared_seq
     GROUP BY direction, vehicle_type`,
    [junctionId],
  );

  for (const row of rows) {
    const summary = snapshot[row.direction];
    if (!summary) continue;

    summary.total += Number(row.cnt);
    summary.byType[row.vehicle_type] =
      (summary.byType[row.vehicle_type] ?? 0) + Number(row.cnt);

    if (
      row.oldest_arrived_at !== null &&
      (summary.oldestArrivedAt === null ||
        row.oldest_arrived_at < summary.oldestArrivedAt)
    ) {
      summary.oldestArrivedAt = row.oldest_arrived_at;
    }

    if (
      row.vehicle_type === 'EMERGENCY' &&
      row.oldest_arrived_at !== null &&
      (summary.earliestEmergencyAt === null ||
        row.oldest_arrived_at < summary.earliestEmergencyAt)
    ) {
      summary.earliestEmergencyAt = row.oldest_arrived_at;
    }
  }

  for (const dir of Object.keys(snapshot) as Direction[]) {
    const summary = snapshot[dir];
    if (summary) {
      summary.highestPriority = highestVehiclePriority(summary.byType);
    }
  }

  return snapshot;
}

export async function listQueuedVehicles(
  db: Queryable,
  junctionId: string,
): Promise<QueuedVehicleRow[]> {
  const { rows } = await db.query<QueuedVehicleRow>(
    `SELECT vehicle_id, vehicle_type, direction, arrived_seq, arrived_at
     FROM vehicles
     WHERE junction_id = $1 AND arrived_seq IS NOT NULL AND arrived_seq > cleared_seq
     ORDER BY arrived_at ASC, vehicle_id ASC`,
    [junctionId],
  );
  return rows;
}
