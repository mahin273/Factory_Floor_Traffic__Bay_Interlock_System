import { Pool } from 'pg';
import { createInitialJunctionState } from '../domain/config.js';
import { issueBootProbe } from '../domain/engine.js';
import { JunctionConfig } from '../domain/types.js';
import { Clock, systemClock } from '../infra/clock.js';
import { ControllerAdapter, ControllerBehavior } from '../infra/controllerAdapter.js';
import { withTx } from '../infra/db.js';
import { logger } from '../infra/logger.js';
import { appendMany } from '../infra/repos/auditRepo.js';
import {
  findById,
  insertJunction,
  JunctionSummary,
  listSummaries,
} from '../infra/repos/junctionsRepo.js';
import { getQueueSnapshot } from '../infra/repos/vehiclesRepo.js';
import { SseHub } from '../infra/sseHub.js';
import { AppError } from './errors.js';
import {
  buildSnapshotDto,
  JunctionActor,
  JunctionSnapshotDto,
} from './junctionActor.js';
import { TimerRuntime } from './timers.js';

export class JunctionRegistry {
  private readonly actors = new Map<string, JunctionActor>();

  constructor(
    public readonly pool: Pool,
    public readonly clock: Clock = systemClock,
    public readonly controller: ControllerAdapter = new ControllerAdapter(),
    public readonly timers: TimerRuntime = new TimerRuntime(clock),
    public readonly sseHub: SseHub = new SseHub(),
  ) {
    this.controller.onResponse(async (junctionId, response) => {
      const actor = this.getActor(junctionId);
      await actor.handleControllerAck(response);
    });
  }

  startTimers(sweepIntervalMs = 1000): void {
    this.sseHub.startHeartbeat(5000);
    this.timers.start(
      async (junctionId) => {
        const actor = this.actors.get(junctionId);
        if (actor) {
          await actor.handleTick();
        }
      },
      () => Array.from(this.actors.keys()),
      sweepIntervalMs,
    );
  }

  getActor(junctionId: string): JunctionActor {
    let actor = this.actors.get(junctionId);
    if (!actor) {
      actor = new JunctionActor(
        junctionId,
        this.pool,
        this.clock,
        this.controller,
        this.timers,
        this.sseHub,
      );
      this.actors.set(junctionId, actor);
    }
    return actor;
  }

  async ensureActorExists(junctionId: string): Promise<JunctionActor> {
    const existing = this.actors.get(junctionId);
    if (existing) return existing;
    const record = await findById(this.pool, junctionId);
    if (!record) {
      throw new AppError(404, 'JUNCTION_NOT_FOUND', `Junction ${junctionId} not found`);
    }
    return this.getActor(junctionId);
  }

  async createJunction(
    config: JunctionConfig,
  ): Promise<{ config: JunctionConfig; snapshot: JunctionSnapshotDto }> {
    const now = this.clock.now();
    const initial = createInitialJunctionState(config, now);
    const boot = issueBootProbe(config, initial, now);

    try {
      await withTx(this.pool, async (client) => {
        await insertJunction(client, config, boot.state, now);
        await appendMany(client, config.id, now, [
          {
            eventType: 'JUNCTION_CREATED',
            refId: config.id,
            causeId: null,
            direction: null,
            vehicleType: null,
            modeBefore: initial.mode,
            modeAfter: boot.state.mode,
            stage: boot.state.stage,
            actor: 'operator',
            result: 'CREATED',
            payload: { name: config.name, phases: config.phases, timings: config.timings },
          },
          ...boot.audit,
        ]);
      });
    } catch (err) {
      if (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code?: string }).code === '23505'
      ) {
        throw new AppError(
          409,
          'JUNCTION_EXISTS',
          `Junction ${config.id} already exists`,
        );
      }
      throw err;
    }

    this.getActor(config.id);
    for (const eff of boot.effects) {
      if (eff.type === 'SEND_TO_CONTROLLER') {
        this.controller.sendCommand(config.id, eff.command);
      } else if (eff.type === 'ARM_TIMER') {
        this.timers.arm(config.id, eff.at);
      }
    }

    const snapshot = buildSnapshotDto(config, boot.state, {}, now);
    return { config, snapshot };
  }

  async listJunctions(): Promise<JunctionSummary[]> {
    return listSummaries(this.pool);
  }

  async getJunctionDetail(
    junctionId: string,
  ): Promise<{ config: JunctionConfig; snapshot: JunctionSnapshotDto }> {
    const record = await findById(this.pool, junctionId);
    if (!record) {
      throw new AppError(404, 'JUNCTION_NOT_FOUND', `Junction ${junctionId} not found`);
    }
    const queues = await getQueueSnapshot(this.pool, record.config, junctionId);
    const snapshot = buildSnapshotDto(
      record.config,
      record.state,
      queues,
      this.clock.now(),
    );
    return { config: record.config, snapshot };
  }

  async setControllerBehavior(
    junctionId: string,
    behavior: ControllerBehavior,
    delayMs?: number,
  ): Promise<void> {
    const actor = await this.ensureActorExists(junctionId);
    this.controller.setBehavior(junctionId, behavior, delayMs);
    if (behavior !== 'OFFLINE') {
      await actor.handleControllerReconnected();
    }
  }

  async getHealthJunctions(): Promise<
    Array<{
      id: string;
      mode: string;
      controller: string;
      last_tick_at: number | null;
    }>
  > {
    const summaries = await listSummaries(this.pool);
    return summaries.map((s) => ({
      id: s.id,
      mode: s.mode,
      controller: s.controller,
      last_tick_at: this.actors.get(s.id)?.getLastTickAt() ?? null,
    }));
  }

  async shutdown(): Promise<void> {
    this.timers.stop();
    this.controller.close();
    this.sseHub.close();
    await Promise.all(
      Array.from(this.actors.values()).map((actor) =>
        actor.drain().catch((err) => {
          logger.error({ err, junctionId: actor.junctionId }, 'Actor drain error');
        }),
      ),
    );
    this.actors.clear();
  }
}
