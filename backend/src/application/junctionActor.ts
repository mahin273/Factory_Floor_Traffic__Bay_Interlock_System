import { Pool } from 'pg';
import { getConfiguredDirections } from '../domain/config.js';
import { decide, recoverState } from '../domain/engine.js';
import {
  Direction,
  EngineEffect,
  JunctionConfig,
  JunctionState,
  QueueSnapshot,
  VehicleType,
} from '../domain/types.js';
import { Clock } from '../infra/clock.js';
import { ControllerAdapter, ControllerResponse } from '../infra/controllerAdapter.js';
import { withTx } from '../infra/db.js';
import { AuditRow, appendMany } from '../infra/repos/auditRepo.js';
import {
  findCommandById,
  insertProcessedCommand,
  StoredCommandResponse,
} from '../infra/repos/commandsRepo.js';
import { lockById, updateState } from '../infra/repos/junctionsRepo.js';
import { insertIdempotent, updateOutcome } from '../infra/repos/telemetryRepo.js';
import { getQueueSnapshot, upsertVehicleEvent } from '../infra/repos/vehiclesRepo.js';
import { SseHub } from '../infra/sseHub.js';
import { AppError } from './errors.js';
import { TimerRuntime } from './timers.js';

export interface JunctionSnapshotDto {
  id: string;
  name: string;
  version: number;
  mode: string;
  stage: string;
  active_phase: string;
  target_phase: string | null;
  stage_confirmed: boolean;
  stage_deadline_at: number | null;
  server_time: number;
  desired_signals: Record<string, string>;
  actual_signals: Record<string, string> | null;
  queues: Record<
    string,
    {
      total: number;
      by_type: Partial<Record<VehicleType, number>>;
      highest_priority: VehicleType | null;
      oldest_arrived_at: number | null;
    }
  >;
  pending_command: {
    command_id: string;
    stage: string;
    issued_at: number;
    ack_deadline_at: number;
  } | null;
  controller: string;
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

export function formatQueueDto(
  cfg: JunctionConfig,
  queues: QueueSnapshot,
): JunctionSnapshotDto['queues'] {
  const out: JunctionSnapshotDto['queues'] = {};
  for (const dir of getConfiguredDirections(cfg)) {
    const q = queues[dir];
    out[dir] = {
      total: q?.total ?? 0,
      by_type: q?.byType ?? {},
      highest_priority: q?.highestPriority ?? null,
      oldest_arrived_at: q?.oldestArrivedAt ?? null,
    };
  }
  return out;
}

export function buildSnapshotDto(
  cfg: JunctionConfig,
  state: JunctionState,
  queues: QueueSnapshot,
  serverTime: number,
): JunctionSnapshotDto {
  return {
    id: cfg.id,
    name: cfg.name,
    version: state.version,
    mode: state.mode,
    stage: state.stage,
    active_phase: state.activePhase,
    target_phase: state.targetPhase,
    stage_confirmed: state.stageConfirmed,
    stage_deadline_at: state.stageDeadlineAt,
    server_time: serverTime,
    desired_signals: state.desired as Record<string, string>,
    actual_signals: state.actual ? (state.actual as Record<string, string>) : null,
    queues: formatQueueDto(cfg, queues),
    pending_command: state.pendingCommand
      ? {
          command_id: state.pendingCommand.commandId,
          stage: state.pendingCommand.stage,
          issued_at: state.pendingCommand.issuedAt,
          ack_deadline_at: state.pendingCommand.ackDeadlineAt,
        }
      : null,
    controller: state.controller,
    manual: state.manual
      ? {
          operator_id: state.manual.operatorId,
          phase: state.manual.phase,
          expires_at: state.manual.expiresAt,
        }
      : null,
    emergency: state.emergency,
    degraded_reason: state.degradedReason,
  };
}

export interface TelemetryInput {
  eventId: string;
  eventType: 'VEHICLE_ARRIVED' | 'VEHICLE_CLEARED';
  vehicleId: string;
  vehicleType: VehicleType;
  direction: Direction;
  sequenceNo: number;
  eventTs: string;
}

export interface CommandInput {
  commandId: string;
  commandType: 'MANUAL_GREEN_REQUEST' | 'RETURN_TO_AUTOMATIC';
  operatorId: string;
  direction?: Direction;
  durationSeconds?: number;
}

export class JunctionActor {
  private chain: Promise<void> = Promise.resolve();
  private lastTickAt: number | null = null;
  private disposed = false;

  constructor(
    public readonly junctionId: string,
    private readonly pool: Pool,
    private readonly clock: Clock,
    private readonly controller: ControllerAdapter,
    private readonly timers: TimerRuntime,
    private readonly sseHub: SseHub,
  ) {}

  getLastTickAt(): number | null {
    return this.lastTickAt;
  }

  enqueue<T>(fn: () => Promise<T>): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new Error(`Actor for junction ${this.junctionId} is disposed`));
    }
    const run = this.chain.then(fn, fn);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async drain(): Promise<void> {
    this.disposed = true;
    await this.chain;
  }

  private runPostCommitEffects(
    effects: EngineEffect[],
    snapshot: JunctionSnapshotDto | null,
    auditRows: AuditRow[],
  ): void {
    for (const effect of effects) {
      if (effect.type === 'SEND_TO_CONTROLLER') {
        this.controller.sendCommand(this.junctionId, effect.command);
      } else if (effect.type === 'ARM_TIMER') {
        this.timers.arm(this.junctionId, effect.at);
      }
    }
    if (snapshot) {
      this.sseHub.publishSnapshot(this.junctionId, snapshot);
    }
    if (auditRows.length > 0) {
      this.sseHub.publishAudit(this.junctionId, auditRows);
    }
  }

  handleTelemetry(input: TelemetryInput): Promise<
    | { status: 'DUPLICATE' }
    | { status: 'ACCEPTED'; outcome: 'APPLIED' | 'STALE'; queues: JunctionSnapshotDto['queues'] }
  > {
    return this.enqueue(async () => {
      const txResult = await withTx(this.pool, async (client) => {
        const record = await lockById(client, this.junctionId);
        if (!record) {
          throw new AppError(404, 'JUNCTION_NOT_FOUND', `Junction ${this.junctionId} not found`);
        }

        const allowedDirs = getConfiguredDirections(record.config);
        if (!allowedDirs.includes(input.direction)) {
          throw new AppError(
            400,
            'INVALID_PAYLOAD',
            `Direction ${input.direction} is not configured on junction ${this.junctionId}`,
          );
        }

        const now = this.clock.now();
        const inserted = await insertIdempotent(client, {
          eventId: input.eventId,
          junctionId: this.junctionId,
          eventType: input.eventType,
          vehicleId: input.vehicleId,
          vehicleType: input.vehicleType,
          direction: input.direction,
          sequenceNo: input.sequenceNo,
          eventTs: input.eventTs,
          receivedAt: now,
          outcome: 'PENDING',
        });

        if (!inserted) {
          const dupAudit = await appendMany(client, this.junctionId, now, [
            {
              eventType: 'TELEMETRY_DUPLICATE',
              refId: input.eventId,
              causeId: input.eventId,
              direction: input.direction,
              vehicleType: input.vehicleType,
              modeBefore: record.state.mode,
              modeAfter: record.state.mode,
              stage: record.state.stage,
              actor: 'telemetry',
              result: 'DUPLICATE',
              payload: { vehicleId: input.vehicleId, sequenceNo: input.sequenceNo },
            },
          ]);
          return {
            duplicate: true as const,
            effects: [] as EngineEffect[],
            snapshot: null as JunctionSnapshotDto | null,
            auditRows: dupAudit,
          };
        }

        const outcome = await upsertVehicleEvent(client, this.junctionId, {
          eventType: input.eventType,
          vehicleId: input.vehicleId,
          vehicleType: input.vehicleType,
          direction: input.direction,
          sequenceNo: input.sequenceNo,
          receivedAt: now,
        });
        await updateOutcome(client, input.eventId, outcome);

        const queues = await getQueueSnapshot(client, record.config, this.junctionId);
        const out = decide(
          record.config,
          record.state,
          queues,
          {
            type: 'TELEMETRY_CHANGED',
            eventId: input.eventId,
            eventType: input.eventType,
            vehicleId: input.vehicleId,
            vehicleType: input.vehicleType,
            direction: input.direction,
            outcome,
          },
          now,
        );

        await updateState(client, this.junctionId, record.state.version, out.state, now);
        const auditRows = await appendMany(client, this.junctionId, now, [
          {
            eventType: 'TELEMETRY_ACCEPTED',
            refId: input.eventId,
            causeId: input.eventId,
            direction: input.direction,
            vehicleType: input.vehicleType,
            modeBefore: record.state.mode,
            modeAfter: out.state.mode,
            stage: out.state.stage,
            actor: 'telemetry',
            result: outcome,
            payload: {
              eventType: input.eventType,
              vehicleId: input.vehicleId,
              sequenceNo: input.sequenceNo,
            },
          },
          ...out.audit,
        ]);

        const snapshot = buildSnapshotDto(record.config, out.state, queues, now);
        return {
          duplicate: false as const,
          outcome,
          queues: snapshot.queues,
          effects: out.effects,
          snapshot,
          auditRows,
        };
      });

      this.runPostCommitEffects(txResult.effects, txResult.snapshot, txResult.auditRows);
      if (txResult.duplicate) {
        return { status: 'DUPLICATE' };
      }
      return {
        status: 'ACCEPTED',
        outcome: txResult.outcome,
        queues: txResult.queues,
      };
    });
  }

  handleCommand(input: CommandInput): Promise<StoredCommandResponse> {
    return this.enqueue(async () => {
      const txResult = await withTx(this.pool, async (client) => {
        const record = await lockById(client, this.junctionId);
        if (!record) {
          throw new AppError(404, 'JUNCTION_NOT_FOUND', `Junction ${this.junctionId} not found`);
        }

        const existing = await findCommandById(client, input.commandId);
        if (existing) {
          return {
            replay: true as const,
            response: existing.response,
            effects: [] as EngineEffect[],
            snapshot: null as JunctionSnapshotDto | null,
            auditRows: [] as AuditRow[],
          };
        }

        const now = this.clock.now();
        const queues = await getQueueSnapshot(client, record.config, this.junctionId);
        const out = decide(
          record.config,
          record.state,
          queues,
          {
            type: 'COMMAND',
            commandId: input.commandId,
            commandType: input.commandType,
            operatorId: input.operatorId,
            direction: input.direction,
            durationSeconds: input.durationSeconds,
          },
          now,
        );

        const acceptEff = out.effects.find((e) => e.type === 'ACCEPT');
        const rejectEff = out.effects.find((e) => e.type === 'REJECT');

        let response: StoredCommandResponse;
        if (rejectEff && rejectEff.type === 'REJECT') {
          response = {
            httpStatus: rejectEff.httpStatus,
            body: { code: rejectEff.code, message: rejectEff.message },
          };
        } else if (acceptEff && acceptEff.type === 'ACCEPT') {
          response = {
            httpStatus: acceptEff.httpStatus,
            body: acceptEff.body,
          };
        } else {
          response = {
            httpStatus: 202,
            body: {
              status: 'ACCEPTED',
              command_id: input.commandId,
              mode: out.state.mode,
              stage: out.state.stage,
              target_phase: out.state.targetPhase,
            },
          };
        }

        await updateState(client, this.junctionId, record.state.version, out.state, now);
        await insertProcessedCommand(client, input.commandId, this.junctionId, response, now);
        const auditRows = await appendMany(client, this.junctionId, now, out.audit);
        const snapshot = buildSnapshotDto(record.config, out.state, queues, now);

        return {
          replay: false as const,
          response,
          effects: out.effects,
          snapshot,
          auditRows,
        };
      });

      if (!txResult.replay) {
        this.runPostCommitEffects(txResult.effects, txResult.snapshot, txResult.auditRows);
      }
      return txResult.response;
    });
  }

  handleControllerAck(input: ControllerResponse): Promise<JunctionSnapshotDto> {
    return this.enqueue(async () => {
      const txResult = await withTx(this.pool, async (client) => {
        const record = await lockById(client, this.junctionId);
        if (!record) {
          throw new AppError(404, 'JUNCTION_NOT_FOUND', `Junction ${this.junctionId} not found`);
        }
        const now = this.clock.now();
        const queues = await getQueueSnapshot(client, record.config, this.junctionId);
        const out = decide(
          record.config,
          record.state,
          queues,
          {
            type: 'CONTROLLER_ACK',
            commandId: input.commandId,
            status: input.status,
            actualSignals: input.actualSignals,
          },
          now,
        );
        await updateState(client, this.junctionId, record.state.version, out.state, now);
        const auditRows = await appendMany(client, this.junctionId, now, out.audit);
        const snapshot = buildSnapshotDto(record.config, out.state, queues, now);
        return { effects: out.effects, snapshot, auditRows };
      });

      this.runPostCommitEffects(txResult.effects, txResult.snapshot, txResult.auditRows);
      return txResult.snapshot;
    });
  }

  handleControllerReconnected(): Promise<void> {
    return this.enqueue(async () => {
      const txResult = await withTx(this.pool, async (client) => {
        const record = await lockById(client, this.junctionId);
        if (!record) return null;
        const now = this.clock.now();
        const queues = await getQueueSnapshot(client, record.config, this.junctionId);
        const out = decide(
          record.config,
          record.state,
          queues,
          { type: 'CONTROLLER_RECONNECTED' },
          now,
        );
        await updateState(client, this.junctionId, record.state.version, out.state, now);
        const snapshot = buildSnapshotDto(record.config, out.state, queues, now);
        return { effects: out.effects, snapshot };
      });

      if (txResult) {
        this.runPostCommitEffects(txResult.effects, txResult.snapshot, []);
      }
    });
  }

  handleTick(): Promise<void> {
    return this.enqueue(async () => {
      const txResult = await withTx(this.pool, async (client) => {
        const record = await lockById(client, this.junctionId);
        if (!record) return null;
        const now = this.clock.now();
        const queues = await getQueueSnapshot(client, record.config, this.junctionId);
        const out = decide(
          record.config,
          record.state,
          queues,
          { type: 'TICK' },
          now,
        );
        this.lastTickAt = now;

        const changed =
          out.audit.length > 0 ||
          out.state.mode !== record.state.mode ||
          out.state.stage !== record.state.stage ||
          out.state.activePhase !== record.state.activePhase ||
          out.state.targetPhase !== record.state.targetPhase ||
          out.state.stageConfirmed !== record.state.stageConfirmed ||
          out.state.stageStartedAt !== record.state.stageStartedAt ||
          out.state.stageDeadlineAt !== record.state.stageDeadlineAt ||
          out.state.controller !== record.state.controller ||
          out.state.degradedReason !== record.state.degradedReason ||
          (out.state.pendingCommand?.commandId ?? null) !==
            (record.state.pendingCommand?.commandId ?? null) ||
          (out.state.manual?.expiresAt ?? null) !==
            (record.state.manual?.expiresAt ?? null) ||
          (out.state.emergency?.direction ?? null) !==
            (record.state.emergency?.direction ?? null);

        if (!changed) {
          return {
            effects: out.effects.filter((e) => e.type !== 'ARM_TIMER' || e.at > now),
            snapshot: null as JunctionSnapshotDto | null,
            auditRows: [] as AuditRow[],
          };
        }

        await updateState(client, this.junctionId, record.state.version, out.state, now);
        const auditRows = await appendMany(client, this.junctionId, now, out.audit);
        const snapshot = buildSnapshotDto(record.config, out.state, queues, now);
        return { effects: out.effects, snapshot, auditRows };
      });

      if (txResult) {
        this.runPostCommitEffects(txResult.effects, txResult.snapshot, txResult.auditRows);
      }
    });
  }

  recover(): Promise<void> {
    return this.enqueue(async () => {
      const txResult = await withTx(this.pool, async (client) => {
        const record = await lockById(client, this.junctionId);
        if (!record) return null;
        const now = this.clock.now();
        const queues = await getQueueSnapshot(client, record.config, this.junctionId);
        const out = recoverState(record.config, record.state, queues, now);
        await updateState(client, this.junctionId, record.state.version, out.state, now);
        const auditRows = await appendMany(client, this.junctionId, now, out.audit);
        const snapshot = buildSnapshotDto(record.config, out.state, queues, now);
        this.lastTickAt = now;
        return { effects: out.effects, snapshot, auditRows };
      });

      if (txResult) {
        this.runPostCommitEffects(txResult.effects, txResult.snapshot, txResult.auditRows);
      }
    });
  }
}
