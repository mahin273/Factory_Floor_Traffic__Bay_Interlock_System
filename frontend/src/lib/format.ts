import { Direction, JunctionConfig, PhaseConfig, VehicleType } from '@/types/api';

const DIRECTION_SHORT: Record<Direction, string> = {
  NORTH: 'N',
  SOUTH: 'S',
  EAST: 'E',
  WEST: 'W',
};

export function shortDirection(dir: Direction): string {
  return DIRECTION_SHORT[dir];
}

export function formatPhasesSummary(phases: PhaseConfig[]): string {
  return phases
    .map((p) => `${p.id} (${p.directions.map(shortDirection).join('+')})`)
    .join(' · ');
}

export function getConfiguredDirections(config: JunctionConfig | undefined): Direction[] {
  if (!config) return [];
  const dirs: Direction[] = [];
  for (const p of config.phases) {
    for (const d of p.directions) {
      if (!dirs.includes(d)) dirs.push(d);
    }
  }
  return dirs;
}

export function findPhaseForDirection(
  config: JunctionConfig | undefined,
  direction: Direction,
): string | null {
  if (!config) return null;
  for (const p of config.phases) {
    if (p.directions.includes(direction)) return p.id;
  }
  return null;
}

export function formatVehicleType(type: VehicleType | null | undefined): string {
  if (!type) return '—';
  switch (type) {
    case 'EMERGENCY':
      return 'EMERGENCY';
    case 'TRUCK':
      return 'TRUCK';
    case 'FORKLIFT':
      return 'FORKLIFT';
    case 'EMPLOYEE_VEHICLE':
      return 'EMPLOYEE';
  }
}
