import { Pool, PoolClient } from 'pg';
import {
  ControllerCommand,
  ControllerStatus,
  EmergencyState,
  JunctionConfig,
  JunctionState,
  ManualLease,
  Mode,
  SignalMap,
  Stage,
} from '../../domain/types.js';

export type Queryable = Pool | PoolClient;

export interface JunctionRecord {
  config: JunctionConfig;
  state: JunctionState;
  updatedAt: number;
}

export interface JunctionSummary {
  id: string;
  name: string;
  mode: Mode;
  stage: Stage;
  controller: ControllerStatus;
  phases: JunctionConfig['phases'];
  timings: JunctionConfig['timings'];
}

interface JunctionDbRow {
  id: string;
  name: string;
  config: JunctionConfig;
  mode: Mode;
  stage: Stage;
  active_phase: string;
  target_phase: string | null;
  stage_confirmed: boolean;
  stage_started_at: number | null;
  stage_deadline_at: number | null;
  desired: SignalMap;
  actual: SignalMap | null;
  pending_command: ControllerCommand | null;
  controller: ControllerStatus;
  manual: ManualLease | null;
  emergency: EmergencyState | null;
  degraded_reason: string | null;
  last_timed_out_cmd_id: string | null;
  last_green: Record<string, number>;
  version: number;
  updated_at: number;
}

function mapRow(row: JunctionDbRow): JunctionRecord {
  return {
    config: row.config,
    state: {
      mode: row.mode,
      stage: row.stage,
      activePhase: row.active_phase,
      targetPhase: row.target_phase,
      stageConfirmed: row.stage_confirmed,
      stageStartedAt: row.stage_started_at,
      stageDeadlineAt: row.stage_deadline_at,
      desired: row.desired,
      actual: row.actual,
      pendingCommand: row.pending_command,
      controller: row.controller,
      manual: row.manual,
      emergency: row.emergency,
      degradedReason: row.degraded_reason,
      lastTimedOutCmdId: row.last_timed_out_cmd_id,
      lastGreenAt: row.last_green ?? {},
      version: Number(row.version),
    },
    updatedAt: Number(row.updated_at),
  };
}

export async function listSummaries(db: Queryable): Promise<JunctionSummary[]> {
  const { rows } = await db.query<{
    id: string;
    name: string;
    config: JunctionConfig;
    mode: Mode;
    stage: Stage;
    controller: ControllerStatus;
  }>('SELECT id, name, config, mode, stage, controller FROM junctions ORDER BY id ASC');

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    mode: r.mode,
    stage: r.stage,
    controller: r.controller,
    phases: r.config.phases,
    timings: r.config.timings,
  }));
}

export async function listAll(db: Queryable): Promise<JunctionRecord[]> {
  const { rows } = await db.query<JunctionDbRow>(
    'SELECT * FROM junctions ORDER BY id ASC',
  );
  return rows.map(mapRow);
}

export async function findById(
  db: Queryable,
  id: string,
): Promise<JunctionRecord | null> {
  const { rows } = await db.query<JunctionDbRow>(
    'SELECT * FROM junctions WHERE id = $1',
    [id],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function lockById(
  client: PoolClient,
  id: string,
): Promise<JunctionRecord | null> {
  const { rows } = await client.query<JunctionDbRow>(
    'SELECT * FROM junctions WHERE id = $1 FOR UPDATE',
    [id],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function insertJunction(
  client: PoolClient,
  config: JunctionConfig,
  state: JunctionState,
  now: number,
): Promise<void> {
  await client.query(
    `INSERT INTO junctions (
      id, name, config, mode, stage, active_phase, target_phase,
      stage_confirmed, stage_started_at, stage_deadline_at,
      desired, actual, pending_command, controller, manual, emergency,
      degraded_reason, last_timed_out_cmd_id, last_green, version, updated_at
    ) VALUES (
      $1, $2, $3::jsonb, $4, $5, $6, $7,
      $8, $9, $10,
      $11::jsonb, $12::jsonb, $13::jsonb, $14, $15::jsonb, $16::jsonb,
      $17, $18, $19::jsonb, $20, $21
    )`,
    [
      config.id,
      config.name,
      JSON.stringify(config),
      state.mode,
      state.stage,
      state.activePhase,
      state.targetPhase,
      state.stageConfirmed,
      state.stageStartedAt,
      state.stageDeadlineAt,
      JSON.stringify(state.desired),
      state.actual ? JSON.stringify(state.actual) : null,
      state.pendingCommand ? JSON.stringify(state.pendingCommand) : null,
      state.controller,
      state.manual ? JSON.stringify(state.manual) : null,
      state.emergency ? JSON.stringify(state.emergency) : null,
      state.degradedReason,
      state.lastTimedOutCmdId,
      JSON.stringify(state.lastGreenAt),
      state.version,
      now,
    ],
  );
}

export async function updateState(
  client: PoolClient,
  id: string,
  prevVersion: number,
  state: JunctionState,
  now: number,
): Promise<void> {
  const res = await client.query(
    `UPDATE junctions SET
      mode = $2,
      stage = $3,
      active_phase = $4,
      target_phase = $5,
      stage_confirmed = $6,
      stage_started_at = $7,
      stage_deadline_at = $8,
      desired = $9::jsonb,
      actual = $10::jsonb,
      pending_command = $11::jsonb,
      controller = $12,
      manual = $13::jsonb,
      emergency = $14::jsonb,
      degraded_reason = $15,
      last_timed_out_cmd_id = $16,
      last_green = $17::jsonb,
      version = $18,
      updated_at = $19
    WHERE id = $1 AND version = $20`,
    [
      id,
      state.mode,
      state.stage,
      state.activePhase,
      state.targetPhase,
      state.stageConfirmed,
      state.stageStartedAt,
      state.stageDeadlineAt,
      JSON.stringify(state.desired),
      state.actual ? JSON.stringify(state.actual) : null,
      state.pendingCommand ? JSON.stringify(state.pendingCommand) : null,
      state.controller,
      state.manual ? JSON.stringify(state.manual) : null,
      state.emergency ? JSON.stringify(state.emergency) : null,
      state.degradedReason,
      state.lastTimedOutCmdId,
      JSON.stringify(state.lastGreenAt),
      state.version,
      now,
      prevVersion,
    ],
  );
  if (res.rowCount !== 1) {
    throw new Error(`Optimistic lock conflict updating junction ${id}`);
  }
}
