import { describe, expect, it } from 'vitest';
import { DEFAULT_TIMINGS } from '../../src/domain/config.js';
import {
  applyVehicleEvent,
  deriveQueueSnapshot,
  isVehicleQueued,
  VehicleMarker,
} from '../../src/domain/queues.js';
import { JunctionConfig } from '../../src/domain/types.js';

const cfg: JunctionConfig = {
  id: 'A',
  name: 'Junction A',
  phases: [
    { id: 'NS', directions: ['NORTH', 'SOUTH'] },
    { id: 'EW', directions: ['EAST', 'WEST'] },
  ],
  timings: DEFAULT_TIMINGS,
};

describe('Sequence-marker queue model', () => {
  it('handles normal ARRIVED -> CLEARED without going below 0', () => {
    let m: VehicleMarker | null = null;
    const r1 = applyVehicleEvent(m, {
      eventType: 'VEHICLE_ARRIVED',
      vehicleId: 'V1',
      vehicleType: 'TRUCK',
      direction: 'NORTH',
      sequenceNo: 1,
      receivedAt: 1000,
    });
    m = r1.marker;
    expect(r1.outcome).toBe('APPLIED');
    expect(isVehicleQueued(m)).toBe(true);
    expect(deriveQueueSnapshot(cfg, [m]).NORTH?.total).toBe(1);

    const r2 = applyVehicleEvent(m, {
      eventType: 'VEHICLE_CLEARED',
      vehicleId: 'V1',
      vehicleType: 'TRUCK',
      direction: 'NORTH',
      sequenceNo: 2,
      receivedAt: 2000,
    });
    m = r2.marker;
    expect(r2.outcome).toBe('APPLIED');
    expect(isVehicleQueued(m)).toBe(false);
    expect(deriveQueueSnapshot(cfg, [m]).NORTH?.total).toBe(0);

    // Extra CLEARED with lower or equal seq is stale and never drops queue below 0
    const r3 = applyVehicleEvent(m, {
      eventType: 'VEHICLE_CLEARED',
      vehicleId: 'V1',
      vehicleType: 'TRUCK',
      direction: 'NORTH',
      sequenceNo: 2,
      receivedAt: 3000,
    });
    expect(r3.outcome).toBe('STALE');
    expect(deriveQueueSnapshot(cfg, [r3.marker]).NORTH?.total).toBe(0);
  });

  it('handles CLEARED arriving before ARRIVED out-of-order', () => {
    const r1 = applyVehicleEvent(null, {
      eventType: 'VEHICLE_CLEARED',
      vehicleId: 'V1',
      vehicleType: 'FORKLIFT',
      direction: 'EAST',
      sequenceNo: 5,
      receivedAt: 1000,
    });
    expect(isVehicleQueued(r1.marker)).toBe(false);
    expect(deriveQueueSnapshot(cfg, [r1.marker]).EAST?.total).toBe(0);

    // Late ARRIVED with lower sequence_no does not re-queue
    const r2 = applyVehicleEvent(r1.marker, {
      eventType: 'VEHICLE_ARRIVED',
      vehicleId: 'V1',
      vehicleType: 'FORKLIFT',
      direction: 'EAST',
      sequenceNo: 4,
      receivedAt: 1500,
    });
    expect(r2.outcome).toBe('APPLIED');
    expect(isVehicleQueued(r2.marker)).toBe(false);
    expect(deriveQueueSnapshot(cfg, [r2.marker]).EAST?.total).toBe(0);

    // Re-entry at higher sequence_no queues again
    const r3 = applyVehicleEvent(r2.marker, {
      eventType: 'VEHICLE_ARRIVED',
      vehicleId: 'V1',
      vehicleType: 'FORKLIFT',
      direction: 'EAST',
      sequenceNo: 6,
      receivedAt: 2000,
    });
    expect(isVehicleQueued(r3.marker)).toBe(true);
    expect(deriveQueueSnapshot(cfg, [r3.marker]).EAST?.total).toBe(1);
  });

  it('treats equal sequence_no on ARRIVED and CLEARED conservatively as cleared', () => {
    const r1 = applyVehicleEvent(null, {
      eventType: 'VEHICLE_ARRIVED',
      vehicleId: 'V1',
      vehicleType: 'EMPLOYEE_VEHICLE',
      direction: 'SOUTH',
      sequenceNo: 10,
      receivedAt: 1000,
    });
    const r2 = applyVehicleEvent(r1.marker, {
      eventType: 'VEHICLE_CLEARED',
      vehicleId: 'V1',
      vehicleType: 'EMPLOYEE_VEHICLE',
      direction: 'SOUTH',
      sequenceNo: 10,
      receivedAt: 1100,
    });
    expect(isVehicleQueued(r2.marker)).toBe(false);
  });

  it('marks older out-of-order ARRIVED as STALE and preserves newer arrivedAt', () => {
    const r1 = applyVehicleEvent(null, {
      eventType: 'VEHICLE_ARRIVED',
      vehicleId: 'V1',
      vehicleType: 'TRUCK',
      direction: 'WEST',
      sequenceNo: 10,
      receivedAt: 5000,
    });
    const r2 = applyVehicleEvent(r1.marker, {
      eventType: 'VEHICLE_ARRIVED',
      vehicleId: 'V1',
      vehicleType: 'TRUCK',
      direction: 'WEST',
      sequenceNo: 8,
      receivedAt: 6000,
    });
    expect(r2.outcome).toBe('STALE');
    expect(r2.marker.arrivedSeq).toBe(10);
    expect(r2.marker.arrivedAt).toBe(5000);
  });
});
