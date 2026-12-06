import { describe, expect, it } from 'vitest';
import { DEFAULT_TIMINGS } from '../../src/domain/config.js';
import {
  assertSignalsSafe,
  assertTransitionAllowed,
  SafetyInvariantError,
} from '../../src/domain/invariants.js';
import { JunctionConfig } from '../../src/domain/types.js';

const cfg4Way: JunctionConfig = {
  id: 'A',
  name: 'Junction A',
  phases: [
    { id: 'NS', directions: ['NORTH', 'SOUTH'] },
    { id: 'EW', directions: ['EAST', 'WEST'] },
  ],
  timings: DEFAULT_TIMINGS,
};

const cfgTJunction: JunctionConfig = {
  id: 'T1',
  name: 'T-Junction',
  phases: [
    { id: 'NS', directions: ['NORTH', 'SOUTH'] },
    { id: 'E', directions: ['EAST'] },
  ],
  timings: DEFAULT_TIMINGS,
};

describe('Safety invariants', () => {
  it('accepts safe single-phase green and all-red signal sets', () => {
    expect(() =>
      assertSignalsSafe(cfg4Way, {
        NORTH: 'GREEN',
        SOUTH: 'GREEN',
        EAST: 'RED',
        WEST: 'RED',
      }),
    ).not.toThrow();

    expect(() =>
      assertSignalsSafe(cfg4Way, {
        NORTH: 'RED',
        SOUTH: 'RED',
        EAST: 'RED',
        WEST: 'RED',
      }),
    ).not.toThrow();
  });

  it('supports T-junction direction subsets', () => {
    expect(() =>
      assertSignalsSafe(cfgTJunction, {
        NORTH: 'RED',
        SOUTH: 'RED',
        EAST: 'GREEN',
      }),
    ).not.toThrow();
  });

  it('rejects conflicting greens across phases', () => {
    expect(() =>
      assertSignalsSafe(cfg4Way, {
        NORTH: 'GREEN',
        SOUTH: 'RED',
        EAST: 'GREEN',
        WEST: 'RED',
      }),
    ).toThrow(SafetyInvariantError);
  });

  it('rejects simultaneous non-RED phases (e.g. GREEN + YELLOW)', () => {
    expect(() =>
      assertSignalsSafe(cfg4Way, {
        NORTH: 'GREEN',
        SOUTH: 'GREEN',
        EAST: 'YELLOW',
        WEST: 'RED',
      }),
    ).toThrow(SafetyInvariantError);
  });

  it('enforces allowed stage transitions and forbids GREEN->GREEN and GREEN->ALL_RED', () => {
    expect(() => assertTransitionAllowed('GREEN', 'YELLOW')).not.toThrow();
    expect(() => assertTransitionAllowed('YELLOW', 'ALL_RED')).not.toThrow();
    expect(() => assertTransitionAllowed('ALL_RED', 'GREEN')).not.toThrow();

    expect(() => assertTransitionAllowed('GREEN', 'GREEN')).toThrow(
      SafetyInvariantError,
    );
    expect(() => assertTransitionAllowed('GREEN', 'ALL_RED')).toThrow(
      SafetyInvariantError,
    );
    expect(() => assertTransitionAllowed('YELLOW', 'GREEN')).toThrow(
      SafetyInvariantError,
    );
    expect(() => assertTransitionAllowed('ALL_RED', 'YELLOW')).toThrow(
      SafetyInvariantError,
    );
  });
});
