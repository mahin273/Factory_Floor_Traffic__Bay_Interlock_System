import { getConfiguredDirections } from './config.js';
import { Direction, JunctionConfig, SignalMap, Stage } from './types.js';

export class SafetyInvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SafetyInvariantError';
  }
}

export function assertSignalsSafe(
  cfg: JunctionConfig,
  signals: SignalMap,
): void {
  const configuredDirs = getConfiguredDirections(cfg);
  const configuredSet = new Set<Direction>(configuredDirs);

  for (const dir of configuredDirs) {
    const sig = signals[dir];
    if (sig !== 'RED' && sig !== 'YELLOW' && sig !== 'GREEN') {
      throw new SafetyInvariantError(
        `Missing or invalid signal for direction ${dir}: ${String(sig)}`,
      );
    }
  }

  for (const key of Object.keys(signals) as Direction[]) {
    if (!configuredSet.has(key)) {
      throw new SafetyInvariantError(
        `Signal provided for unconfigured direction ${key}`,
      );
    }
  }

  const greenPhases = cfg.phases.filter((phase) =>
    phase.directions.some((dir) => signals[dir] === 'GREEN'),
  );
  if (greenPhases.length > 1) {
    throw new SafetyInvariantError(
      `Conflicting green phases detected: ${greenPhases.map((p) => p.id).join(', ')}`,
    );
  }

  const nonRedPhases = cfg.phases.filter((phase) =>
    phase.directions.some((dir) => signals[dir] !== 'RED'),
  );
  if (nonRedPhases.length > 1) {
    throw new SafetyInvariantError(
      `Multiple phases simultaneously non-RED: ${nonRedPhases.map((p) => p.id).join(', ')}`,
    );
  }
}

export function signalsEqual(
  cfg: JunctionConfig,
  a: SignalMap | null,
  b: SignalMap | null,
): boolean {
  if (!a || !b) return false;
  for (const dir of getConfiguredDirections(cfg)) {
    if (a[dir] !== b[dir]) return false;
  }
  return true;
}

const ALLOWED_TRANSITIONS: Record<Stage, Stage[]> = {
  GREEN: ['YELLOW'],
  YELLOW: ['ALL_RED'],
  ALL_RED: ['GREEN'],
};

export function assertTransitionAllowed(
  prevStage: Stage,
  nextStage: Stage,
  options?: { allowAllRedProbe?: boolean; allowYellowProbe?: boolean },
): void {
  if (
    prevStage === 'ALL_RED' &&
    nextStage === 'ALL_RED' &&
    options?.allowAllRedProbe
  ) {
    return;
  }
  if (
    prevStage === 'YELLOW' &&
    nextStage === 'YELLOW' &&
    options?.allowYellowProbe
  ) {
    return;
  }
  const allowed = ALLOWED_TRANSITIONS[prevStage];
  if (!allowed.includes(nextStage)) {
    throw new SafetyInvariantError(
      `Forbidden stage transition: ${prevStage} -> ${nextStage}`,
    );
  }
}
