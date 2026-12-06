import { describe, expect, it } from 'vitest';
import {
  createInitialJunctionState,
  DEFAULT_TIMINGS,
  phaseSignals,
} from '../../src/domain/config.js';
import { deriveQueueSnapshot, VehicleMarker } from '../../src/domain/queues.js';
import {
  evaluateSwitchDecision,
  pickBestPhase,
  scorePhase,
} from '../../src/domain/scoring.js';
import { JunctionConfig, JunctionState } from '../../src/domain/types.js';

const cfg: JunctionConfig = {
  id: 'A',
  name: 'Junction A',
  phases: [
    { id: 'NS', directions: ['NORTH', 'SOUTH'] },
    { id: 'EW', directions: ['EAST', 'WEST'] },
  ],
  timings: DEFAULT_TIMINGS,
};

function greenState(now: number, stageStartedAt: number): JunctionState {
  const base = createInitialJunctionState(cfg, now);
  return {
    ...base,
    stage: 'GREEN',
    activePhase: 'NS',
    targetPhase: null,
    stageConfirmed: true,
    stageStartedAt,
    desired: phaseSignals(cfg, 'NS', 'GREEN'),
    actual: phaseSignals(cfg, 'NS', 'GREEN'),
  };
}

describe('Deterministic phase scoring and switching', () => {
  it('computes exact score formula for a phase', () => {
    const markers: VehicleMarker[] = [
      {
        vehicleId: 'V1',
        vehicleType: 'TRUCK',
        direction: 'NORTH',
        arrivedSeq: 1,
        arrivedAt: 0,
        clearedSeq: -1,
      },
      {
        vehicleId: 'V2',
        vehicleType: 'FORKLIFT',
        direction: 'SOUTH',
        arrivedSeq: 1,
        arrivedAt: 5000,
        clearedSeq: -1,
      },
    ];
    const queues = deriveQueueSnapshot(cfg, markers);
    const s = scorePhase(cfg, queues, 'NS', 10000);
    // |V|=2 -> 2*2 = 4; priority = 8 + 4 = 12; wait = 10s * 0.5 = 5; starvation = 0 -> 21
    expect(s.score).toBe(21);
    expect(s.starving).toBe(false);
  });

  it('breaks ties deterministically by earliest oldest-arrival, then phase id asc', () => {
    const cfg3: JunctionConfig = {
      id: 'C',
      name: '3-Phase',
      phases: [
        { id: 'B_PHASE', directions: ['NORTH'] },
        { id: 'A_PHASE', directions: ['EAST'] },
        { id: 'C_PHASE', directions: ['WEST'] },
      ],
      timings: DEFAULT_TIMINGS,
    };

    const q1 = deriveQueueSnapshot(cfg3, [
      {
        vehicleId: '1',
        vehicleType: 'FORKLIFT',
        direction: 'NORTH',
        arrivedSeq: 1,
        arrivedAt: 2000,
        clearedSeq: -1,
      },
      {
        vehicleId: '2',
        vehicleType: 'FORKLIFT',
        direction: 'EAST',
        arrivedSeq: 1,
        arrivedAt: 2000,
        clearedSeq: -1,
      },
    ]);
    // Equal score and equal oldest arrival -> A_PHASE < B_PHASE alphabetically
    expect(pickBestPhase(cfg3, q1, 10000)?.phaseId).toBe('A_PHASE');

    const q2 = deriveQueueSnapshot(cfg3, [
      {
        vehicleId: '1',
        vehicleType: 'FORKLIFT',
        direction: 'NORTH',
        arrivedSeq: 1,
        arrivedAt: 1000,
        clearedSeq: -1,
      },
      {
        vehicleId: '2',
        vehicleType: 'FORKLIFT',
        direction: 'EAST',
        arrivedSeq: 1,
        arrivedAt: 3000,
        clearedSeq: -1,
      },
    ]);
    // B_PHASE has higher wait score AND earlier arrival
    expect(pickBestPhase(cfg3, q2, 10000)?.phaseId).toBe('B_PHASE');
  });

  it('enforces minGreen hold and gap-out', () => {
    const queues = deriveQueueSnapshot(cfg, [
      {
        vehicleId: '1',
        vehicleType: 'TRUCK',
        direction: 'EAST',
        arrivedSeq: 1,
        arrivedAt: 1000,
        clearedSeq: -1,
      },
    ]);

    // Before minGreen (10s): stay
    expect(evaluateSwitchDecision(cfg, greenState(9000, 0), queues, 9000)).toEqual({
      switch: false,
      reason: 'MIN_GREEN_HOLD',
    });

    // After minGreen with empty active phase: gap-out switch
    expect(evaluateSwitchDecision(cfg, greenState(10000, 0), queues, 10000)).toEqual({
      switch: true,
      targetPhase: 'EW',
      reason: 'GAP_OUT',
    });
  });

  it('prevents flapping with 1.25x hysteresis when active phase has traffic', () => {
    const queues = deriveQueueSnapshot(cfg, [
      {
        vehicleId: 'N1',
        vehicleType: 'TRUCK',
        direction: 'NORTH',
        arrivedSeq: 1,
        arrivedAt: 5000,
        clearedSeq: -1,
      },
      {
        vehicleId: 'E1',
        vehicleType: 'TRUCK',
        direction: 'EAST',
        arrivedSeq: 1,
        arrivedAt: 4000,
        clearedSeq: -1,
      },
    ]);
    // At t=15000 (15s green): EW score slightly > NS, but < 1.25x NS
    expect(evaluateSwitchDecision(cfg, greenState(15000, 0), queues, 15000)).toEqual({
      switch: false,
      reason: 'HYSTERESIS_HOLD',
    });
  });

  it('promotes starving phase after starvationS (45s) even if active phase has higher score', () => {
    const queues = deriveQueueSnapshot(cfg, [
      {
        vehicleId: 'N1',
        vehicleType: 'TRUCK',
        direction: 'NORTH',
        arrivedSeq: 1,
        arrivedAt: 40000,
        clearedSeq: -1,
      },
      {
        vehicleId: 'N2',
        vehicleType: 'TRUCK',
        direction: 'NORTH',
        arrivedSeq: 1,
        arrivedAt: 40000,
        clearedSeq: -1,
      },
      {
        vehicleId: 'N3',
        vehicleType: 'TRUCK',
        direction: 'SOUTH',
        arrivedSeq: 1,
        arrivedAt: 40000,
        clearedSeq: -1,
      },
      {
        vehicleId: 'E1',
        vehicleType: 'EMPLOYEE_VEHICLE',
        direction: 'EAST',
        arrivedSeq: 1,
        arrivedAt: 0,
        clearedSeq: -1,
      },
    ]);

    expect(evaluateSwitchDecision(cfg, greenState(46000, 35000), queues, 46000)).toEqual({
      switch: true,
      targetPhase: 'EW',
      reason: 'STARVATION',
    });
  });
});
