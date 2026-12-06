export const DIRECTIONS = ['NORTH', 'SOUTH', 'EAST', 'WEST'] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const SIGNALS = ['RED', 'YELLOW', 'GREEN'] as const;
export type Signal = (typeof SIGNALS)[number];

export const VEHICLE_TYPES = [
  'EMERGENCY',
  'TRUCK',
  'FORKLIFT',
  'EMPLOYEE_VEHICLE',
] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

export type Mode = 'AUTOMATIC' | 'MANUAL' | 'EMERGENCY' | 'DEGRADED';
export type Stage = 'GREEN' | 'YELLOW' | 'ALL_RED';
export type ControllerStatus = 'ONLINE' | 'OFFLINE' | 'UNKNOWN';

export type SignalMap = Partial<Record<Direction, Signal>>;

export interface PhaseConfig {
  id: string;
  directions: Direction[];
}

export interface TimingsConfig {
  yellowS: number;
  allRedS: number;
  minGreenS: number;
  maxGreenS: number;
  ackTimeoutMs: number;
  starvationS: number;
  manualMaxS: number;
}

export interface ScoringWeights {
  queueSize: number;
  waitPerSec: number;
  starvationBonus: number;
  hysteresisFactor: number;
  vehiclePriority: Record<VehicleType, number>;
}

export interface JunctionConfig {
  id: string;
  name: string;
  phases: PhaseConfig[];
  timings: TimingsConfig;
  weights?: ScoringWeights;
}

export interface ControllerCommand {
  commandId: string;
  causeId: string | null;
  stage: Stage;
  signals: SignalMap;
  issuedAt: number;
  ackDeadlineAt: number;
}

export interface ManualLease {
  operatorId: string;
  phase: string;
  expiresAt: number;
}

export interface EmergencyState {
  direction: Direction;
  since: number;
}

export interface JunctionState {
  mode: Mode;
  stage: Stage;
  activePhase: string;
  targetPhase: string | null;
  stageConfirmed: boolean;
  stageStartedAt: number | null;
  stageDeadlineAt: number | null;
  desired: SignalMap;
  actual: SignalMap | null;
  pendingCommand: ControllerCommand | null;
  controller: ControllerStatus;
  manual: ManualLease | null;
  emergency: EmergencyState | null;
  degradedReason: string | null;
  lastTimedOutCmdId: string | null;
  lastGreenAt: Record<string, number>;
  version: number;
}

export interface DirectionQueueSummary {
  total: number;
  byType: Partial<Record<VehicleType, number>>;
  highestPriority: VehicleType | null;
  oldestArrivedAt: number | null;
  earliestEmergencyAt: number | null;
}

export type QueueSnapshot = Partial<Record<Direction, DirectionQueueSummary>>;

export type EngineInput =
  | {
      type: 'TELEMETRY_CHANGED';
      eventId: string;
      eventType: 'VEHICLE_ARRIVED' | 'VEHICLE_CLEARED';
      vehicleId: string;
      vehicleType: VehicleType;
      direction: Direction;
      outcome: 'APPLIED' | 'STALE';
    }
  | {
      type: 'COMMAND';
      commandId: string;
      commandType: 'MANUAL_GREEN_REQUEST' | 'RETURN_TO_AUTOMATIC';
      operatorId: string;
      direction?: Direction;
      durationSeconds?: number;
    }
  | {
      type: 'CONTROLLER_ACK';
      commandId: string;
      status: 'ACK' | 'NACK' | 'OFFLINE';
      actualSignals?: SignalMap;
    }
  | {
      type: 'CONTROLLER_RECONNECTED';
    }
  | {
      type: 'TICK';
    };

export type EngineEffect =
  | { type: 'SEND_TO_CONTROLLER'; command: ControllerCommand }
  | { type: 'ARM_TIMER'; at: number }
  | { type: 'REJECT'; httpStatus: number; code: string; message: string }
  | { type: 'ACCEPT'; httpStatus: number; body: Record<string, unknown> };

export type AuditEventType =
  | 'TELEMETRY_ACCEPTED'
  | 'TELEMETRY_DUPLICATE'
  | 'TELEMETRY_REJECTED'
  | 'STAGE_CHANGED'
  | 'MODE_CHANGED'
  | 'COMMAND_ACCEPTED'
  | 'COMMAND_REJECTED'
  | 'MANUAL_PREEMPTED'
  | 'MANUAL_EXPIRED'
  | 'CONTROLLER_COMMAND_SENT'
  | 'CONTROLLER_ACK'
  | 'CONTROLLER_NACK'
  | 'CONTROLLER_OFFLINE'
  | 'ACK_TIMEOUT'
  | 'LATE_ACK'
  | 'STALE_ACK'
  | 'DEGRADED_ENTERED'
  | 'DEGRADED_EXITED'
  | 'SYSTEM_RECOVERED'
  | 'JUNCTION_CREATED';

export interface AuditEntry {
  eventType: AuditEventType;
  refId: string | null;
  causeId: string | null;
  direction: Direction | null;
  vehicleType: VehicleType | null;
  modeBefore: Mode;
  modeAfter: Mode;
  stage: Stage;
  actor: string | null;
  result: string;
  payload: Record<string, unknown> | null;
}

export interface EngineOutput {
  state: JunctionState;
  effects: EngineEffect[];
  audit: AuditEntry[];
}
