import { describe, expect, it } from 'vitest';
import {
  createInitialJunctionState,
  DEFAULT_TIMINGS,
} from '../../src/domain/config.js';
import { decide, issueBootProbe } from '../../src/domain/engine.js';
import {
  assertSignalsSafe,
  assertTransitionAllowed,
} from '../../src/domain/invariants.js';
import {
  applyVehicleEvent,
  deriveQueueSnapshot,
  VehicleMarker,
} from '../../src/domain/queues.js';
import {
  Direction,
  EngineInput,
  JunctionConfig,
  VehicleType,
} from '../../src/domain/types.js';

const cfg: JunctionConfig = {
  id: 'PROP',
  name: 'Property Junction',
  phases: [
    { id: 'NS', directions: ['NORTH', 'SOUTH'] },
    { id: 'EW', directions: ['EAST', 'WEST'] },
  ],
  timings: DEFAULT_TIMINGS,
};

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Property test: 10,000 random inputs maintain all safety invariants', () => {
  it('never produces conflicting greens or illegal stage transitions', () => {
    const rand = mulberry32(20261207);
    const dirs: Direction[] = ['NORTH', 'SOUTH', 'EAST', 'WEST'];
    const vTypes: VehicleType[] = [
      'EMERGENCY',
      'TRUCK',
      'FORKLIFT',
      'EMPLOYEE_VEHICLE',
    ];
    const operators = ['op-1', 'op-2'];

    let now = 1_000_000;
    let state = issueBootProbe(cfg, createInitialJunctionState(cfg, now), now).state;
    const markers = new Map<string, VehicleMarker>();
    const seqMap = new Map<string, number>();

    for (let step = 0; step < 10_000; step++) {
      now += Math.floor(rand() * 2500);
      const prevStage = state.stage;
      const roll = rand();
      let input: EngineInput;

      if (roll < 0.3) {
        const dir = dirs[Math.floor(rand() * dirs.length)];
        const vType = vTypes[Math.floor(rand() * vTypes.length)];
        const vid = `V-${Math.floor(rand() * 20)}`;
        const prevSeq = seqMap.get(vid) ?? 0;
        const nextSeq = prevSeq + (rand() < 0.85 ? 1 : -1);
        seqMap.set(vid, Math.max(prevSeq, nextSeq));
        const evType = rand() < 0.6 ? 'VEHICLE_ARRIVED' : 'VEHICLE_CLEARED';
        const res = applyVehicleEvent(markers.get(vid) ?? null, {
          eventType: evType,
          vehicleId: vid,
          vehicleType: vType,
          direction: dir,
          sequenceNo: Math.max(0, nextSeq),
          receivedAt: now,
        });
        markers.set(vid, res.marker);
        input = {
          type: 'TELEMETRY_CHANGED',
          eventId: `ev-${step}`,
          eventType: evType,
          vehicleId: vid,
          vehicleType: vType,
          direction: dir,
          outcome: res.outcome,
        };
      } else if (roll < 0.55 && state.pendingCommand) {
        const ackRoll = rand();
        const status =
          ackRoll < 0.85 ? 'ACK' : ackRoll < 0.93 ? 'NACK' : 'OFFLINE';
        input = {
          type: 'CONTROLLER_ACK',
          commandId: state.pendingCommand.commandId,
          status,
        };
      } else if (roll < 0.7) {
        const op = operators[Math.floor(rand() * operators.length)];
        const dir = dirs[Math.floor(rand() * dirs.length)];
        if (rand() < 0.6) {
          input = {
            type: 'COMMAND',
            commandId: `cmd-${step}`,
            commandType: 'MANUAL_GREEN_REQUEST',
            operatorId: op,
            direction: dir,
            durationSeconds: 30,
          };
        } else {
          if (state.controller === 'OFFLINE' && rand() < 0.5) {
            state = decide(cfg, state, deriveQueueSnapshot(cfg, markers.values()), { type: 'CONTROLLER_RECONNECTED' }, now).state;
          }
          input = {
            type: 'COMMAND',
            commandId: `cmd-${step}`,
            commandType: 'RETURN_TO_AUTOMATIC',
            operatorId: op,
          };
        }
      } else {
        input = { type: 'TICK' };
      }

      const queues = deriveQueueSnapshot(cfg, markers.values());
      const out = decide(cfg, state, queues, input, now);
      state = out.state;

      assertSignalsSafe(cfg, state.desired);
      if (state.stage !== prevStage) {
        assertTransitionAllowed(prevStage, state.stage);
      }
    }
  });
});
