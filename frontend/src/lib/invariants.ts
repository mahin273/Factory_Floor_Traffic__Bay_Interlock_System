import { Direction, JunctionConfig, SignalMap } from '@/types/api';

export interface ConflictDetectionResult {
  hasConflict: boolean;
  conflictingPhases: string[];
  conflictingDirections: Direction[];
}

export function detectConflictingGreens(
  config: JunctionConfig | undefined,
  signals: SignalMap | null | undefined,
): ConflictDetectionResult {
  if (!config || !signals) {
    return {
      hasConflict: false,
      conflictingPhases: [],
      conflictingDirections: [],
    };
  }

  const greenPhases = config.phases.filter((phase) =>
    phase.directions.some((dir) => signals[dir] === 'GREEN'),
  );

  if (greenPhases.length <= 1) {
    return {
      hasConflict: false,
      conflictingPhases: [],
      conflictingDirections: [],
    };
  }

  const conflictingDirections: Direction[] = [];
  for (const phase of greenPhases) {
    for (const dir of phase.directions) {
      if (signals[dir] === 'GREEN' && !conflictingDirections.includes(dir)) {
        conflictingDirections.push(dir);
      }
    }
  }

  return {
    hasConflict: true,
    conflictingPhases: greenPhases.map((p) => p.id),
    conflictingDirections,
  };
}
