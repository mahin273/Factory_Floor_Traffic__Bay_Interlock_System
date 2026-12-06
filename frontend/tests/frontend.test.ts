import { describe, expect, it } from 'vitest';
import {
  deriveEffectiveConnection,
  isDataStale,
  STALE_THRESHOLD_MS,
} from '@/hooks/useConnection';
import { detectConflictingGreens } from '@/lib/invariants';
import {
  getControllerVisual,
  getModeVisual,
  getSignalVisual,
} from '@/lib/status';
import { JunctionConfig } from '@/types/api';

const junctionA: JunctionConfig = {
  id: 'A',
  name: 'Junction A',
  phases: [
    { id: 'NS', directions: ['NORTH', 'SOUTH'] },
    { id: 'EW', directions: ['EAST', 'WEST'] },
  ],
  timings: {
    yellowS: 5,
    allRedS: 2,
    minGreenS: 10,
    maxGreenS: 60,
    ackTimeoutMs: 3000,
    starvationS: 45,
    manualMaxS: 300,
  },
};

describe('detectConflictingGreens', () => {
  it('returns no conflict for valid single-phase green or all-red', () => {
    expect(
      detectConflictingGreens(junctionA, {
        NORTH: 'GREEN',
        SOUTH: 'GREEN',
        EAST: 'RED',
        WEST: 'RED',
      }),
    ).toEqual({
      hasConflict: false,
      conflictingPhases: [],
      conflictingDirections: [],
    });

    expect(detectConflictingGreens(junctionA, null)).toEqual({
      hasConflict: false,
      conflictingPhases: [],
      conflictingDirections: [],
    });
  });

  it('flags conflicting greens across distinct phases', () => {
    const res = detectConflictingGreens(junctionA, {
      NORTH: 'GREEN',
      SOUTH: 'RED',
      EAST: 'GREEN',
      WEST: 'RED',
    });
    expect(res.hasConflict).toBe(true);
    expect(res.conflictingPhases).toEqual(['NS', 'EW']);
    expect(res.conflictingDirections).toEqual(['NORTH', 'EAST']);
  });
});

describe('status mapping', () => {
  it('never maps UNKNOWN or missing signals to green/go', () => {
    for (const input of ['UNKNOWN', null, undefined] as const) {
      const vis = getSignalVisual(input);
      expect(vis.label).toBe('UNKNOWN');
      expect(vis.token).toBe('offline');
      expect(vis.letter).toBe('?');
      expect(vis.shape).toBe('diamond');
    }
  });

  it('maps GREEN, YELLOW, RED, modes, and controller statuses consistently', () => {
    expect(getSignalVisual('GREEN').letter).toBe('G');
    expect(getSignalVisual('YELLOW').letter).toBe('Y');
    expect(getSignalVisual('RED').letter).toBe('R');

    expect(getModeVisual('EMERGENCY').token).toBe('stop');
    expect(getModeVisual('DEGRADED').token).toBe('degraded');
    expect(getControllerVisual('ONLINE').token).toBe('go');
    expect(getControllerVisual('OFFLINE').token).toBe('offline');
  });
});

describe('connection and stale state transitions', () => {
  it('marks data stale only after threshold elapsed', () => {
    expect(isDataStale(null, 50_000)).toBe(false);
    expect(isDataStale(10_000, 10_000 + STALE_THRESHOLD_MS)).toBe(false);
    expect(isDataStale(10_000, 10_000 + STALE_THRESHOLD_MS + 1)).toBe(true);
  });

  it('disables controls when OFFLINE or STALE', () => {
    expect(deriveEffectiveConnection('LIVE', 10_000, 15_000)).toEqual({
      connection: 'LIVE',
      isStale: false,
      controlsDisabled: false,
    });

    expect(deriveEffectiveConnection('POLLING', 10_000, 15_000)).toEqual({
      connection: 'POLLING',
      isStale: false,
      controlsDisabled: false,
    });

    expect(deriveEffectiveConnection('LIVE', 10_000, 25_000)).toEqual({
      connection: 'LIVE',
      isStale: true,
      controlsDisabled: true,
    });

    expect(deriveEffectiveConnection('OFFLINE', 10_000, 12_000)).toEqual({
      connection: 'OFFLINE',
      isStale: false,
      controlsDisabled: true,
    });
  });
});
