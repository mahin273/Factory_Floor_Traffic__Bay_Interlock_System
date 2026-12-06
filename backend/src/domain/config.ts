import {
  Direction,
  JunctionConfig,
  JunctionState,
  ScoringWeights,
  SignalMap,
  Stage,
  TimingsConfig,
} from './types.js';

export const DEFAULT_TIMINGS: TimingsConfig = {
  yellowS: 5,
  allRedS: 2,
  minGreenS: 10,
  maxGreenS: 60,
  ackTimeoutMs: 3000,
  starvationS: 45,
  manualMaxS: 300,
};

export const DEFAULT_WEIGHTS: ScoringWeights = {
  queueSize: 2,
  waitPerSec: 0.5,
  starvationBonus: 500,
  hysteresisFactor: 1.25,
  vehiclePriority: {
    EMERGENCY: 1000,
    TRUCK: 8,
    FORKLIFT: 4,
    EMPLOYEE_VEHICLE: 2,
  },
};

export function getConfiguredDirections(cfg: JunctionConfig): Direction[] {
  const dirs: Direction[] = [];
  for (const phase of cfg.phases) {
    for (const dir of phase.directions) {
      if (!dirs.includes(dir)) {
        dirs.push(dir);
      }
    }
  }
  return dirs;
}

export function findPhaseForDirection(
  cfg: JunctionConfig,
  direction: Direction,
): string | null {
  for (const phase of cfg.phases) {
    if (phase.directions.includes(direction)) {
      return phase.id;
    }
  }
  return null;
}

export function allRedSignals(cfg: JunctionConfig): SignalMap {
  const signals: SignalMap = {};
  for (const dir of getConfiguredDirections(cfg)) {
    signals[dir] = 'RED';
  }
  return signals;
}

export function phaseSignals(
  cfg: JunctionConfig,
  phaseId: string,
  stage: Stage,
): SignalMap {
  if (stage === 'ALL_RED') {
    return allRedSignals(cfg);
  }
  const phase = cfg.phases.find((p) => p.id === phaseId);
  if (!phase) {
    throw new Error(`Unknown phase id: ${phaseId}`);
  }
  const signals: SignalMap = {};
  for (const dir of getConfiguredDirections(cfg)) {
    signals[dir] = phase.directions.includes(dir) ? stage : 'RED';
  }
  return signals;
}

export function createInitialJunctionState(
  cfg: JunctionConfig,
  now: number,
): JunctionState {
  if (cfg.phases.length < 2) {
    throw new Error('Junction config must define at least 2 phases');
  }
  const firstPhase = cfg.phases[0].id;
  const lastGreenAt: Record<string, number> = {};
  for (const phase of cfg.phases) {
    lastGreenAt[phase.id] = now;
  }

  return {
    mode: 'AUTOMATIC',
    stage: 'ALL_RED',
    activePhase: firstPhase,
    targetPhase: firstPhase,
    stageConfirmed: false,
    stageStartedAt: null,
    stageDeadlineAt: null,
    desired: allRedSignals(cfg),
    actual: null,
    pendingCommand: null,
    controller: 'UNKNOWN',
    manual: null,
    emergency: null,
    degradedReason: null,
    lastTimedOutCmdId: null,
    lastGreenAt,
    version: 0,
  };
}
