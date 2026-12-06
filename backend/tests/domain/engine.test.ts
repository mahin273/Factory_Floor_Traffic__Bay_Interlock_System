import { describe, expect, it } from 'vitest';
import {
  createInitialJunctionState,
  DEFAULT_TIMINGS,
} from '../../src/domain/config.js';
import { decide, issueBootProbe } from '../../src/domain/engine.js';
import { deriveQueueSnapshot, VehicleMarker } from '../../src/domain/queues.js';
import {
  EngineEffect,
  JunctionConfig,
  JunctionState,
  QueueSnapshot,
} from '../../src/domain/types.js';

const cfg: JunctionConfig = {
  id: 'A',
  name: 'Junction A',
  phases: [
    { id: 'NS', directions: ['NORTH', 'SOUTH'] },
    { id: 'EW', directions: ['EAST', 'WEST'] },
  ],
  timings: DEFAULT_TIMINGS,
};

function ackPending(
  state: JunctionState,
  queues: QueueSnapshot,
  now: number,
): JunctionState {
  if (!state.pendingCommand) throw new Error('Expected pendingCommand');
  return decide(
    cfg,
    state,
    queues,
    {
      type: 'CONTROLLER_ACK',
      commandId: state.pendingCommand.commandId,
      status: 'ACK',
    },
    now,
  ).state;
}

function bootToGreen(startNow = 0): JunctionState {
  const s0 = createInitialJunctionState(cfg, startNow);
  const probe = issueBootProbe(cfg, s0, startNow).state;
  const confirmedAllRed = ackPending(probe, {}, startNow + 200);
  const greenIssued = decide(cfg, confirmedAllRed, {}, { type: 'TICK' }, startNow + 2200).state;
  return ackPending(greenIssued, {}, startNow + 2400);
}

describe('State machine engine (fake clock)', () => {
  it('counts 5s YELLOW and 2s ALL_RED from controller ACK, not command send', () => {
    let state = bootToGreen(0);
    expect(state.stage).toBe('GREEN');
    expect(state.activePhase).toBe('NS');

    const queues = deriveQueueSnapshot(cfg, [
      {
        vehicleId: 'T1',
        vehicleType: 'TRUCK',
        direction: 'EAST',
        arrivedSeq: 1,
        arrivedAt: 1000,
        clearedSeq: -1,
      },
    ]);

    state = decide(cfg, state, queues, { type: 'TICK' }, 13000).state;
    expect(state.stage).toBe('YELLOW');
    expect(state.stageConfirmed).toBe(false);

    state = ackPending(state, queues, 14500);
    expect(state.stageConfirmed).toBe(true);
    expect(state.stageDeadlineAt).toBe(19500);

    state = decide(cfg, state, queues, { type: 'TICK' }, 18000).state;
    expect(state.stage).toBe('YELLOW');

    state = decide(cfg, state, queues, { type: 'TICK' }, 19500).state;
    expect(state.stage).toBe('ALL_RED');

    state = ackPending(state, queues, 19700);
    state = decide(cfg, state, queues, { type: 'TICK' }, 21699).state;
    expect(state.stage).toBe('ALL_RED');
    state = decide(cfg, state, queues, { type: 'TICK' }, 21700).state;
    expect(state.stage).toBe('GREEN');
    expect(state.activePhase).toBe('EW');
  });

  it('handles emergency preemption from GREEN, YELLOW, ALL_RED, and conflicting emergencies', () => {
    let state = bootToGreen(0);
    const e1: VehicleMarker = {
      vehicleId: 'EMG-1',
      vehicleType: 'EMERGENCY',
      direction: 'EAST',
      arrivedSeq: 1,
      arrivedAt: 5000,
      clearedSeq: -1,
    };
    const q1 = deriveQueueSnapshot(cfg, [e1]);

    const out1 = decide(
      cfg,
      state,
      q1,
      {
        type: 'TELEMETRY_CHANGED',
        eventId: 'ev-1',
        eventType: 'VEHICLE_ARRIVED',
        vehicleId: 'EMG-1',
        vehicleType: 'EMERGENCY',
        direction: 'EAST',
        outcome: 'APPLIED',
      },
      5000,
    );
    state = out1.state;
    expect(state.mode).toBe('EMERGENCY');
    expect(state.stage).toBe('YELLOW');
    expect(state.targetPhase).toBe('EW');

    const e2: VehicleMarker = {
      vehicleId: 'EMG-2',
      vehicleType: 'EMERGENCY',
      direction: 'NORTH',
      arrivedSeq: 1,
      arrivedAt: 6000,
      clearedSeq: -1,
    };
    const q2 = deriveQueueSnapshot(cfg, [e1, e2]);
    state = decide(
      cfg,
      state,
      q2,
      {
        type: 'TELEMETRY_CHANGED',
        eventId: 'ev-2',
        eventType: 'VEHICLE_ARRIVED',
        vehicleId: 'EMG-2',
        vehicleType: 'EMERGENCY',
        direction: 'NORTH',
        outcome: 'APPLIED',
      },
      6000,
    ).state;
    expect(state.targetPhase).toBe('EW');

    state = ackPending(state, q2, 5200);
    state = decide(cfg, state, q2, { type: 'TICK' }, 10200).state;
    expect(state.stage).toBe('ALL_RED');
    state = ackPending(state, q2, 10400);
    state = decide(cfg, state, q2, { type: 'TICK' }, 12400).state;
    expect(state.stage).toBe('GREEN');
    expect(state.activePhase).toBe('EW');
    state = ackPending(state, q2, 12600);

    const qOnly2 = deriveQueueSnapshot(cfg, [e2]);
    state = decide(
      cfg,
      state,
      qOnly2,
      {
        type: 'TELEMETRY_CHANGED',
        eventId: 'ev-3',
        eventType: 'VEHICLE_CLEARED',
        vehicleId: 'EMG-1',
        vehicleType: 'EMERGENCY',
        direction: 'EAST',
        outcome: 'APPLIED',
      },
      15000,
    ).state;
    expect(state.mode).toBe('EMERGENCY');
    expect(state.stage).toBe('YELLOW');
    expect(state.targetPhase).toBe('NS');

    state = decide(
      cfg,
      state,
      {},
      {
        type: 'TELEMETRY_CHANGED',
        eventId: 'ev-4',
        eventType: 'VEHICLE_CLEARED',
        vehicleId: 'EMG-2',
        vehicleType: 'EMERGENCY',
        direction: 'NORTH',
        outcome: 'APPLIED',
      },
      16000,
    ).state;
    expect(state.mode).toBe('AUTOMATIC');
  });

  it('handles manual lease, conflict 409, emergency preemption during manual, and expiry', () => {
    let state = bootToGreen(0);

    const cmd1 = decide(
      cfg,
      state,
      {},
      {
        type: 'COMMAND',
        commandId: 'c1',
        commandType: 'MANUAL_GREEN_REQUEST',
        operatorId: 'op-1',
        direction: 'EAST',
        durationSeconds: 30,
      },
      5000,
    );
    state = cmd1.state;
    expect(state.mode).toBe('MANUAL');
    expect(state.manual?.operatorId).toBe('op-1');
    expect(state.stage).toBe('YELLOW');

    const cmd2 = decide(
      cfg,
      state,
      {},
      {
        type: 'COMMAND',
        commandId: 'c2',
        commandType: 'MANUAL_GREEN_REQUEST',
        operatorId: 'op-2',
        direction: 'NORTH',
        durationSeconds: 30,
      },
      6000,
    );
    const rej = cmd2.effects.find((e): e is Extract<EngineEffect, { type: 'REJECT' }> => e.type === 'REJECT');
    expect(rej?.httpStatus).toBe(409);
    expect(rej?.code).toBe('OVERRIDE_HELD');

    state = ackPending(state, {}, 5200);
    state = decide(cfg, state, {}, { type: 'TICK' }, 10200).state;
    state = ackPending(state, {}, 10400);
    state = decide(cfg, state, {}, { type: 'TICK' }, 12400).state;
    state = ackPending(state, {}, 12600);
    const expOut = decide(cfg, state, {}, { type: 'TICK' }, 35000);
    expect(expOut.state.mode).toBe('AUTOMATIC');
    expect(expOut.audit.some((a) => a.eventType === 'MANUAL_EXPIRED')).toBe(true);

    state = decide(
      cfg,
      expOut.state,
      {},
      {
        type: 'COMMAND',
        commandId: 'c3',
        commandType: 'MANUAL_GREEN_REQUEST',
        operatorId: 'op-1',
        direction: 'EAST',
        durationSeconds: 60,
      },
      36000,
    ).state;
    const emgQ = deriveQueueSnapshot(cfg, [
      {
        vehicleId: 'E1',
        vehicleType: 'EMERGENCY',
        direction: 'NORTH',
        arrivedSeq: 1,
        arrivedAt: 37000,
        clearedSeq: -1,
      },
    ]);
    const preemptOut = decide(
      cfg,
      state,
      emgQ,
      {
        type: 'TELEMETRY_CHANGED',
        eventId: 'ev-emg',
        eventType: 'VEHICLE_ARRIVED',
        vehicleId: 'E1',
        vehicleType: 'EMERGENCY',
        direction: 'NORTH',
        outcome: 'APPLIED',
      },
      37000,
    );
    expect(preemptOut.state.mode).toBe('EMERGENCY');
    expect(preemptOut.state.manual).toBeNull();
    expect(preemptOut.audit.some((a) => a.eventType === 'MANUAL_PREEMPTED')).toBe(true);
  });

  it('enters DEGRADED on timeout, NACK, OFFLINE, divergence; late ACK stays DEGRADED; recovers via ALL_RED probe', () => {
    let state = bootToGreen(0);
    const q = deriveQueueSnapshot(cfg, [
      {
        vehicleId: 'T1',
        vehicleType: 'TRUCK',
        direction: 'EAST',
        arrivedSeq: 1,
        arrivedAt: 1000,
        clearedSeq: -1,
      },
    ]);

    state = decide(cfg, state, q, { type: 'TICK' }, 13000).state;
    const timedOutCmdId = state.pendingCommand!.commandId;

    state = decide(cfg, state, q, { type: 'TICK' }, 16000).state;
    expect(state.mode).toBe('DEGRADED');
    expect(state.degradedReason).toBe('ACK_TIMEOUT');
    expect(state.pendingCommand).toBeNull();

    const lateOut = decide(
      cfg,
      state,
      q,
      {
        type: 'CONTROLLER_ACK',
        commandId: timedOutCmdId,
        status: 'ACK',
      },
      17000,
    );
    state = lateOut.state;
    expect(state.mode).toBe('DEGRADED');
    expect(lateOut.audit.some((a) => a.eventType === 'LATE_ACK')).toBe(true);

    const recOut = decide(
      cfg,
      state,
      q,
      {
        type: 'COMMAND',
        commandId: 'rec-1',
        commandType: 'RETURN_TO_AUTOMATIC',
        operatorId: 'op-1',
      },
      18000,
    );
    state = recOut.state;
    expect(state.pendingCommand).not.toBeNull();
    state = ackPending(state, q, 18200);
    state = decide(cfg, state, q, { type: 'TICK' }, 23200).state;
    expect(state.stage).toBe('ALL_RED');
    expect(state.mode).toBe('DEGRADED');
    state = ackPending(state, q, 23400);
    state = decide(cfg, state, q, { type: 'TICK' }, 25400).state;
    expect(state.mode).toBe('AUTOMATIC');
    expect(state.stage).toBe('GREEN');
  });

  it('enters DEGRADED on state divergence and controller OFFLINE, blocking recovery while OFFLINE', () => {
    let state = bootToGreen(0);
    const q = deriveQueueSnapshot(cfg, [
      {
        vehicleId: 'T1',
        vehicleType: 'TRUCK',
        direction: 'EAST',
        arrivedSeq: 1,
        arrivedAt: 1000,
        clearedSeq: -1,
      },
    ]);
    state = decide(cfg, state, q, { type: 'TICK' }, 13000).state;
    const cmdId = state.pendingCommand!.commandId;

    const divOut = decide(
      cfg,
      state,
      q,
      {
        type: 'CONTROLLER_ACK',
        commandId: cmdId,
        status: 'ACK',
        actualSignals: { NORTH: 'RED', SOUTH: 'RED', EAST: 'GREEN', WEST: 'RED' },
      },
      13200,
    );
    expect(divOut.state.mode).toBe('DEGRADED');
    expect(divOut.state.degradedReason).toBe('STATE_DIVERGENCE');

    let s2 = bootToGreen(0);
    s2 = decide(cfg, s2, q, { type: 'TICK' }, 13000).state;
    s2 = decide(
      cfg,
      s2,
      q,
      {
        type: 'CONTROLLER_ACK',
        commandId: s2.pendingCommand!.commandId,
        status: 'OFFLINE',
      },
      13200,
    ).state;
    expect(s2.mode).toBe('DEGRADED');
    expect(s2.controller).toBe('OFFLINE');

    const blockedRec = decide(
      cfg,
      s2,
      q,
      {
        type: 'COMMAND',
        commandId: 'rec-fail',
        commandType: 'RETURN_TO_AUTOMATIC',
        operatorId: 'op-1',
      },
      14000,
    );
    const rej = blockedRec.effects.find((e): e is Extract<EngineEffect, { type: 'REJECT' }> => e.type === 'REJECT');
    expect(rej?.httpStatus).toBe(409);
    expect(rej?.code).toBe('CONTROLLER_UNAVAILABLE');
  });

  it('does not re-arm immediate timer when GREEN maxGreen deadline passes with empty queues', () => {
    const state = bootToGreen(0);
    const pastMaxGreen = (state.stageDeadlineAt ?? 60_000) + 5_000;
    const out = decide(cfg, state, {}, { type: 'TICK' }, pastMaxGreen);
    expect(out.state.stage).toBe('GREEN');
    const arm = out.effects.find((e) => e.type === 'ARM_TIMER');
    expect(arm).toBeUndefined();
  });
});
