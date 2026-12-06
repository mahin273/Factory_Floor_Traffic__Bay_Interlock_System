export type Direction = 'NORTH' | 'SOUTH' | 'EAST' | 'WEST';
export type Signal = 'RED' | 'YELLOW' | 'GREEN';
export type SignalView = Signal | 'UNKNOWN';
export type VehicleType = 'EMERGENCY' | 'TRUCK' | 'FORKLIFT' | 'EMPLOYEE_VEHICLE';
export type Mode = 'AUTOMATIC' | 'MANUAL' | 'EMERGENCY' | 'DEGRADED';
export type Stage = 'GREEN' | 'YELLOW' | 'ALL_RED';
export type ControllerStatus = 'ONLINE' | 'OFFLINE' | 'UNKNOWN';
export type ControllerBehavior = 'NORMAL' | 'HOLD' | 'NACK_NEXT' | 'OFFLINE' | 'DELAY';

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

export interface JunctionConfig {
  id: string;
  name: string;
  phases: PhaseConfig[];
  timings: TimingsConfig;
}

export interface JunctionSummary {
  id: string;
  name: string;
  mode: Mode;
  stage: Stage;
  controller: ControllerStatus;
  phases: PhaseConfig[];
  timings: TimingsConfig;
}

export interface DirectionQueueDto {
  total: number;
  by_type: Partial<Record<VehicleType, number>>;
  highest_priority: VehicleType | null;
  oldest_arrived_at: number | null;
}

export interface PendingCommandDto {
  command_id: string;
  stage: Stage;
  issued_at: number;
  ack_deadline_at: number;
}

export interface JunctionSnapshot {
  id: string;
  name: string;
  version: number;
  mode: Mode;
  stage: Stage;
  active_phase: string;
  target_phase: string | null;
  stage_confirmed: boolean;
  stage_deadline_at: number | null;
  server_time: number;
  desired_signals: SignalMap;
  actual_signals: SignalMap | null;
  queues: Partial<Record<Direction, DirectionQueueDto>>;
  pending_command: PendingCommandDto | null;
  controller: ControllerStatus;
  manual: {
    operator_id: string;
    phase: string;
    expires_at: number;
  } | null;
  emergency: {
    direction: Direction;
    since: number;
  } | null;
  degraded_reason: string | null;
}

export interface JunctionDetailResponse {
  config: JunctionConfig;
  snapshot: JunctionSnapshot;
}

export interface QueuedVehicle {
  vehicle_id: string;
  vehicle_type: VehicleType;
  direction: Direction;
  arrived_seq: number;
  arrived_at: number;
}

export interface TelemetryEventRequest {
  event_id: string;
  junction_id: string;
  event_type: 'VEHICLE_ARRIVED' | 'VEHICLE_CLEARED';
  vehicle_id: string;
  vehicle_type: VehicleType;
  direction: Direction;
  sequence_no: number;
  timestamp: string;
}

export interface TelemetryEventResponse {
  status: 'ACCEPTED' | 'DUPLICATE';
  outcome?: 'APPLIED' | 'STALE';
  queues?: Partial<Record<Direction, DirectionQueueDto>>;
}

export type JunctionCommandRequest =
  | {
      command_id: string;
      type: 'MANUAL_GREEN_REQUEST';
      operator_id: string;
      direction: Direction;
      duration_seconds?: number;
    }
  | {
      command_id: string;
      type: 'RETURN_TO_AUTOMATIC';
      operator_id: string;
    };

export interface JunctionCommandResponse {
  status: string;
  command_id: string;
  mode: Mode;
  stage: Stage;
  target_phase: string | null;
}

export interface ControllerAckRequest {
  junction_id: string;
  command_id: string;
  status: 'ACK' | 'NACK' | 'OFFLINE';
  actual_signals?: SignalMap;
}

export interface CreateJunctionRequest {
  id: string;
  name: string;
  phases: PhaseConfig[];
  timings?: {
    yellow_s?: number;
    all_red_s?: number;
    min_green_s?: number;
    max_green_s?: number;
    ack_timeout_ms?: number;
    starvation_s?: number;
    manual_max_s?: number;
  };
}

export interface AuditRecord {
  id: number;
  junction_id: string;
  ts: number;
  event_type: string;
  ref_id: string | null;
  cause_id: string | null;
  direction: Direction | null;
  vehicle_type: VehicleType | null;
  mode_before: Mode | null;
  mode_after: Mode | null;
  stage: Stage | null;
  actor: string | null;
  result: string;
  payload: Record<string, unknown> | null;
}

export interface HistoryResponse {
  items: AuditRecord[];
  total: number;
  page: number;
  page_size: number;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  version: string;
  time: number;
  uptime_s: number;
  db: { ok: boolean; latency_ms: number };
  sse_clients: number;
  junctions: Array<{
    id: string;
    mode: Mode;
    controller: ControllerStatus;
    last_tick_at: number | null;
  }>;
}
