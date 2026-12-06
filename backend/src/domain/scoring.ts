import { DEFAULT_WEIGHTS } from './config.js';
import { getPhaseQueueStats } from './queues.js';
import {
  JunctionConfig,
  JunctionState,
  QueueSnapshot,
  VEHICLE_TYPES,
} from './types.js';

export interface PhaseScore {
  phaseId: string;
  totalQueue: number;
  oldestArrivedAt: number | null;
  waitSeconds: number;
  starving: boolean;
  score: number;
}

export function scorePhase(
  cfg: JunctionConfig,
  queues: QueueSnapshot,
  phaseId: string,
  now: number,
): PhaseScore {
  const weights = cfg.weights ?? DEFAULT_WEIGHTS;
  const stats = getPhaseQueueStats(cfg, queues, phaseId);

  if (stats.total === 0) {
    return {
      phaseId,
      totalQueue: 0,
      oldestArrivedAt: null,
      waitSeconds: 0,
      starving: false,
      score: 0,
    };
  }

  let prioritySum = 0;
  for (const type of VEHICLE_TYPES) {
    const count = stats.byType[type] ?? 0;
    prioritySum += count * weights.vehiclePriority[type];
  }

  const waitSeconds =
    stats.oldestArrivedAt !== null
      ? Math.max(0, (now - stats.oldestArrivedAt) / 1000)
      : 0;

  const starving = waitSeconds >= cfg.timings.starvationS;
  const starvationBonus = starving ? weights.starvationBonus : 0;

  const score =
    weights.queueSize * stats.total +
    prioritySum +
    weights.waitPerSec * waitSeconds +
    starvationBonus;

  return {
    phaseId,
    totalQueue: stats.total,
    oldestArrivedAt: stats.oldestArrivedAt,
    waitSeconds,
    starving,
    score,
  };
}

export function comparePhaseScores(a: PhaseScore, b: PhaseScore): number {
  if (b.score !== a.score) {
    return b.score - a.score;
  }
  if (a.oldestArrivedAt !== null && b.oldestArrivedAt !== null) {
    if (a.oldestArrivedAt !== b.oldestArrivedAt) {
      return a.oldestArrivedAt - b.oldestArrivedAt;
    }
  } else if (a.oldestArrivedAt !== null) {
    return -1;
  } else if (b.oldestArrivedAt !== null) {
    return 1;
  }
  return a.phaseId.localeCompare(b.phaseId);
}

export function pickBestPhase(
  cfg: JunctionConfig,
  queues: QueueSnapshot,
  now: number,
  excludePhaseId?: string,
): PhaseScore | null {
  const candidates = cfg.phases
    .filter((p) => p.id !== excludePhaseId)
    .map((p) => scorePhase(cfg, queues, p.id, now))
    .sort(comparePhaseScores);

  return candidates[0] ?? null;
}

export type SwitchDecision =
  | { switch: false; reason: string }
  | { switch: true; targetPhase: string; reason: string };

export function evaluateSwitchDecision(
  cfg: JunctionConfig,
  state: JunctionState,
  queues: QueueSnapshot,
  now: number,
): SwitchDecision {
  if (
    state.stage !== 'GREEN' ||
    !state.stageConfirmed ||
    state.mode !== 'AUTOMATIC' ||
    state.stageStartedAt === null
  ) {
    return { switch: false, reason: 'NOT_ELIGIBLE' };
  }

  const elapsedS = (now - state.stageStartedAt) / 1000;
  if (elapsedS < cfg.timings.minGreenS) {
    return { switch: false, reason: 'MIN_GREEN_HOLD' };
  }

  const best = pickBestPhase(cfg, queues, now, state.activePhase);
  if (!best || best.totalQueue === 0) {
    return { switch: false, reason: 'NO_WAITING_TRAFFIC' };
  }

  const activeScore = scorePhase(cfg, queues, state.activePhase, now);
  if (activeScore.totalQueue === 0) {
    return { switch: true, targetPhase: best.phaseId, reason: 'GAP_OUT' };
  }

  if (elapsedS >= cfg.timings.maxGreenS) {
    return { switch: true, targetPhase: best.phaseId, reason: 'MAX_GREEN' };
  }

  if (best.starving) {
    return { switch: true, targetPhase: best.phaseId, reason: 'STARVATION' };
  }

  const hysteresis = (cfg.weights ?? DEFAULT_WEIGHTS).hysteresisFactor;
  if (best.score > hysteresis * activeScore.score) {
    return { switch: true, targetPhase: best.phaseId, reason: 'SCORE_HYSTERESIS' };
  }

  return { switch: false, reason: 'HYSTERESIS_HOLD' };
}
