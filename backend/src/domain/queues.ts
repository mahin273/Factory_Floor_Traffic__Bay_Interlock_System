import { findPhaseForDirection, getConfiguredDirections } from './config.js';
import {
  Direction,
  DirectionQueueSummary,
  JunctionConfig,
  QueueSnapshot,
  VEHICLE_TYPES,
  VehicleType,
} from './types.js';

export interface VehicleMarker {
  vehicleId: string;
  vehicleType: VehicleType;
  direction: Direction;
  arrivedSeq: number | null;
  arrivedAt: number | null;
  clearedSeq: number;
}

export interface VehicleEvent {
  eventType: 'VEHICLE_ARRIVED' | 'VEHICLE_CLEARED';
  vehicleId: string;
  vehicleType: VehicleType;
  direction: Direction;
  sequenceNo: number;
  receivedAt: number;
}

export function applyVehicleEvent(
  existing: VehicleMarker | null,
  event: VehicleEvent,
): { marker: VehicleMarker; outcome: 'APPLIED' | 'STALE' } {
  const base: VehicleMarker = existing ?? {
    vehicleId: event.vehicleId,
    vehicleType: event.vehicleType,
    direction: event.direction,
    arrivedSeq: null,
    arrivedAt: null,
    clearedSeq: -1,
  };

  if (event.eventType === 'VEHICLE_ARRIVED') {
    const prevArrived = base.arrivedSeq;
    const isNewer = prevArrived === null || event.sequenceNo > prevArrived;
    if (!isNewer) {
      return { marker: base, outcome: 'STALE' };
    }
    return {
      marker: {
        ...base,
        vehicleType: event.vehicleType,
        direction: event.direction,
        arrivedSeq: event.sequenceNo,
        arrivedAt: event.receivedAt,
      },
      outcome: 'APPLIED',
    };
  }

  const isNewer = event.sequenceNo > base.clearedSeq;
  if (!isNewer) {
    return { marker: base, outcome: 'STALE' };
  }
  return {
    marker: {
      ...base,
      clearedSeq: event.sequenceNo,
    },
    outcome: 'APPLIED',
  };
}

export function isVehicleQueued(marker: VehicleMarker): boolean {
  return marker.arrivedSeq !== null && marker.arrivedSeq > marker.clearedSeq;
}

export function emptyDirectionQueue(): DirectionQueueSummary {
  return {
    total: 0,
    byType: {},
    highestPriority: null,
    oldestArrivedAt: null,
    earliestEmergencyAt: null,
  };
}

export function highestVehiclePriority(
  byType: Partial<Record<VehicleType, number>>,
): VehicleType | null {
  for (const type of VEHICLE_TYPES) {
    if ((byType[type] ?? 0) > 0) {
      return type;
    }
  }
  return null;
}

export function deriveQueueSnapshot(
  cfg: JunctionConfig,
  markers: Iterable<VehicleMarker>,
): QueueSnapshot {
  const snapshot: QueueSnapshot = {};
  for (const dir of getConfiguredDirections(cfg)) {
    snapshot[dir] = emptyDirectionQueue();
  }

  for (const marker of markers) {
    if (!isVehicleQueued(marker)) continue;
    const summary = snapshot[marker.direction];
    if (!summary) continue;

    summary.total += 1;
    summary.byType[marker.vehicleType] =
      (summary.byType[marker.vehicleType] ?? 0) + 1;

    if (
      marker.arrivedAt !== null &&
      (summary.oldestArrivedAt === null ||
        marker.arrivedAt < summary.oldestArrivedAt)
    ) {
      summary.oldestArrivedAt = marker.arrivedAt;
    }

    if (
      marker.vehicleType === 'EMERGENCY' &&
      marker.arrivedAt !== null &&
      (summary.earliestEmergencyAt === null ||
        marker.arrivedAt < summary.earliestEmergencyAt)
    ) {
      summary.earliestEmergencyAt = marker.arrivedAt;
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

export function getDirectionQueue(
  queues: QueueSnapshot,
  direction: Direction,
): DirectionQueueSummary {
  return queues[direction] ?? emptyDirectionQueue();
}

export interface PhaseQueueStats {
  total: number;
  byType: Partial<Record<VehicleType, number>>;
  oldestArrivedAt: number | null;
}

export function getPhaseQueueStats(
  cfg: JunctionConfig,
  queues: QueueSnapshot,
  phaseId: string,
): PhaseQueueStats {
  const phase = cfg.phases.find((p) => p.id === phaseId);
  if (!phase) {
    return { total: 0, byType: {}, oldestArrivedAt: null };
  }
  let total = 0;
  const byType: Partial<Record<VehicleType, number>> = {};
  let oldestArrivedAt: number | null = null;

  for (const dir of phase.directions) {
    const q = getDirectionQueue(queues, dir);
    total += q.total;
    for (const type of VEHICLE_TYPES) {
      const count = q.byType[type] ?? 0;
      if (count > 0) {
        byType[type] = (byType[type] ?? 0) + count;
      }
    }
    if (
      q.oldestArrivedAt !== null &&
      (oldestArrivedAt === null || q.oldestArrivedAt < oldestArrivedAt)
    ) {
      oldestArrivedAt = q.oldestArrivedAt;
    }
  }

  return { total, byType, oldestArrivedAt };
}

export function findEarliestEmergency(
  cfg: JunctionConfig,
  queues: QueueSnapshot,
): { direction: Direction; phaseId: string; since: number } | null {
  let best: { direction: Direction; phaseId: string; since: number } | null =
    null;

  for (const dir of getConfiguredDirections(cfg)) {
    const q = getDirectionQueue(queues, dir);
    if ((q.byType.EMERGENCY ?? 0) === 0 || q.earliestEmergencyAt === null) {
      continue;
    }
    const phaseId = findPhaseForDirection(cfg, dir);
    if (!phaseId) continue;
    if (best === null || q.earliestEmergencyAt < best.since) {
      best = { direction: dir, phaseId, since: q.earliestEmergencyAt };
    }
  }

  return best;
}
