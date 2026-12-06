import { PoolClient } from 'pg';
import { Direction, VehicleType } from '../../domain/types.js';

export interface TelemetryEventRecord {
  eventId: string;
  junctionId: string;
  eventType: 'VEHICLE_ARRIVED' | 'VEHICLE_CLEARED';
  vehicleId: string;
  vehicleType: VehicleType;
  direction: Direction;
  sequenceNo: number;
  eventTs: string;
  receivedAt: number;
  outcome: string;
}

export async function insertIdempotent(
  client: PoolClient,
  event: TelemetryEventRecord,
): Promise<boolean> {
  const { rowCount } = await client.query(
    `INSERT INTO telemetry_events (
      event_id, junction_id, event_type, vehicle_id, vehicle_type,
      direction, sequence_no, event_ts, received_at, outcome
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9, $10)
    ON CONFLICT (event_id) DO NOTHING`,
    [
      event.eventId,
      event.junctionId,
      event.eventType,
      event.vehicleId,
      event.vehicleType,
      event.direction,
      event.sequenceNo,
      event.eventTs,
      event.receivedAt,
      event.outcome,
    ],
  );
  return rowCount === 1;
}

export async function updateOutcome(
  client: PoolClient,
  eventId: string,
  outcome: 'APPLIED' | 'STALE',
): Promise<void> {
  await client.query(
    'UPDATE telemetry_events SET outcome = $2 WHERE event_id = $1',
    [eventId, outcome],
  );
}
