import { Pool } from 'pg';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { recoverAllJunctions } from '../../src/application/recovery.js';
import { JunctionRegistry } from '../../src/application/registry.js';
import { assertSignalsSafe } from '../../src/domain/invariants.js';
import { createApp } from '../../src/http/app.js';
import { Clock } from '../../src/infra/clock.js';
import { createPool } from '../../src/infra/db.js';
import { env } from '../../src/infra/env.js';
import { runMigrations } from '../../src/infra/migrate.js';
import { ensureJunctionASeeded } from '../../src/seed.js';

class MutableClock implements Clock {
  constructor(public current = 1_765_000_000_000) {}
  now(): number {
    return this.current;
  }
  advance(ms: number): void {
    this.current += ms;
  }
}

describe('Backend integration suite (real PostgreSQL)', () => {
  let pool: Pool;
  let clock: MutableClock;
  let registry: JunctionRegistry;
  let app: ReturnType<typeof createApp>;

  async function bootFreshInstance(): Promise<void> {
    if (registry) {
      await registry.shutdown();
    }
    registry = new JunctionRegistry(pool, clock);
    await recoverAllJunctions(pool, registry);
    app = createApp(registry);
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    pool = createPool(env.testDatabaseUrl);
    await runMigrations(pool);
  });

  beforeEach(async () => {
    clock = new MutableClock(1_765_000_000_000);
    await pool.query(
      'TRUNCATE junctions, vehicles, telemetry_events, processed_commands, audit_log RESTART IDENTITY CASCADE',
    );
    await ensureJunctionASeeded(pool);
    await bootFreshInstance();
    // Complete initial boot ALL_RED -> GREEN(NS) cleanly using HOLD + explicit ACKs
    await request(app)
      .post('/api/sim/junctions/A/controller-behavior')
      .send({ behavior: 'HOLD' })
      .expect(200);
  });

  afterEach(async () => {
    if (registry) {
      await registry.shutdown();
    }
  });

  afterAll(async () => {
    await pool.end();
  });

  async function ackPending(junctionId = 'A'): Promise<void> {
    const detail = await request(app).get(`/api/junctions/${junctionId}`).expect(200);
    const pending = detail.body.snapshot.pending_command;
    if (pending) {
      await request(app)
        .post('/api/controller/ack')
        .send({
          junction_id: junctionId,
          command_id: pending.command_id,
          status: 'ACK',
        })
        .expect(200);
    }
  }

  async function driveToGreen(junctionId = 'A'): Promise<void> {
    await ackPending(junctionId);
    clock.advance(2100);
    await registry.getActor(junctionId).handleTick();
    await ackPending(junctionId);
  }

  it('validates payloads, enforces safety floors on junction creation, and handles 404/409', async () => {
    const health = await request(app).get('/health').expect(200);
    expect(health.body.status).toBe('ok');
    expect(health.body.db.ok).toBe(true);

    // Malformed telemetry -> 400 INVALID_PAYLOAD
    const badTel = await request(app)
      .post('/api/telemetry/events')
      .send({ event_id: 'bad-1' })
      .expect(400);
    expect(badTel.body.code).toBe('INVALID_PAYLOAD');

    // Unknown junction -> 404
    await request(app)
      .post('/api/telemetry/events')
      .send({
        event_id: 'ev-404',
        junction_id: 'NOPE',
        event_type: 'VEHICLE_ARRIVED',
        vehicle_id: 'V-1',
        vehicle_type: 'TRUCK',
        direction: 'NORTH',
        sequence_no: 1,
        timestamp: '2026-12-07T10:00:00Z',
      })
      .expect(404);

    // Unsafe yellow_s < 5 -> 400
    await request(app)
      .post('/api/junctions')
      .send({
        id: 'B',
        name: 'Junction B',
        phases: [
          { id: 'NS', directions: ['NORTH', 'SOUTH'] },
          { id: 'EW', directions: ['EAST', 'WEST'] },
        ],
        timings: { yellow_s: 3, all_red_s: 2 },
      })
      .expect(400);

    // Valid T-junction B -> 201, duplicate -> 409
    const created = await request(app)
      .post('/api/junctions')
      .send({
        id: 'B',
        name: 'Junction B',
        phases: [
          { id: 'NS', directions: ['NORTH', 'SOUTH'] },
          { id: 'E', directions: ['EAST'] },
        ],
        timings: { yellow_s: 5, all_red_s: 2 },
      })
      .expect(201);
    expect(created.body.config.id).toBe('B');

    const dup = await request(app)
      .post('/api/junctions')
      .send({
        id: 'B',
        name: 'Junction B',
        phases: [
          { id: 'NS', directions: ['NORTH', 'SOUTH'] },
          { id: 'E', directions: ['EAST'] },
        ],
      })
      .expect(409);
    expect(dup.body.code).toBe('JUNCTION_EXISTS');
  });

  it('deduplicates telemetry by event_id, handles out-of-order sequences, and never drops queues below 0', async () => {
    await driveToGreen('A');

    // Out-of-order CLEARED arrives before ARRIVED
    await request(app)
      .post('/api/telemetry/events')
      .send({
        event_id: 'ev-clear-early',
        junction_id: 'A',
        event_type: 'VEHICLE_CLEARED',
        vehicle_id: 'FL-1',
        vehicle_type: 'FORKLIFT',
        direction: 'NORTH',
        sequence_no: 5,
        timestamp: '2026-12-07T10:00:01Z',
      })
      .expect(202);

    const rLate = await request(app)
      .post('/api/telemetry/events')
      .send({
        event_id: 'ev-arr-late',
        junction_id: 'A',
        event_type: 'VEHICLE_ARRIVED',
        vehicle_id: 'FL-1',
        vehicle_type: 'FORKLIFT',
        direction: 'NORTH',
        sequence_no: 4,
        timestamp: '2026-12-07T10:00:00Z',
      })
      .expect(202);
    expect(rLate.body.queues.NORTH.total).toBe(0);

    // New arrival at seq 6 -> queued
    const rArr = await request(app)
      .post('/api/telemetry/events')
      .send({
        event_id: 'ev-arr-6',
        junction_id: 'A',
        event_type: 'VEHICLE_ARRIVED',
        vehicle_id: 'FL-1',
        vehicle_type: 'FORKLIFT',
        direction: 'NORTH',
        sequence_no: 6,
        timestamp: '2026-12-07T10:00:02Z',
      })
      .expect(202);
    expect(rArr.body.queues.NORTH.total).toBe(1);

    // Duplicate event_id -> 200 DUPLICATE
    const rDup = await request(app)
      .post('/api/telemetry/events')
      .send({
        event_id: 'ev-arr-6',
        junction_id: 'A',
        event_type: 'VEHICLE_ARRIVED',
        vehicle_id: 'FL-1',
        vehicle_type: 'FORKLIFT',
        direction: 'NORTH',
        sequence_no: 6,
        timestamp: '2026-12-07T10:00:02Z',
      })
      .expect(200);
    expect(rDup.body.status).toBe('DUPLICATE');

    const vehicles = await request(app).get('/api/junctions/A/vehicles').expect(200);
    expect(vehicles.body).toHaveLength(1);
    expect(vehicles.body[0].vehicle_id).toBe('FL-1');
  });

  it('handles 100 parallel telemetry events + 5 commands with exact queue counts and no invariant violation', async () => {
    await driveToGreen('A');

    const telemetryCalls = Array.from({ length: 100 }, (_, i) => {
      const dir = i % 2 === 0 ? 'NORTH' : 'EAST';
      return request(app)
        .post('/api/telemetry/events')
        .send({
          event_id: `par-ev-${i}`,
          junction_id: 'A',
          event_type: 'VEHICLE_ARRIVED',
          vehicle_id: `PAR-V-${i}`,
          vehicle_type: i % 5 === 0 ? 'TRUCK' : 'FORKLIFT',
          direction: dir,
          sequence_no: 1,
          timestamp: '2026-12-07T10:00:00Z',
        });
    });

    const commandCalls = Array.from({ length: 5 }, (_, i) =>
      request(app)
        .post('/api/junctions/A/commands')
        .send({
          command_id: `par-cmd-${i}`,
          type: 'MANUAL_GREEN_REQUEST',
          operator_id: i === 0 ? 'op-1' : `op-${i + 1}`,
          direction: 'EAST',
          duration_seconds: 60,
        }),
    );

    const results = await Promise.all([...telemetryCalls, ...commandCalls]);
    for (const res of results.slice(0, 100)) {
      expect(res.status).toBe(202);
    }

    const detail = await request(app).get('/api/junctions/A').expect(200);
    expect(detail.body.snapshot.queues.NORTH.total).toBe(50);
    expect(detail.body.snapshot.queues.EAST.total).toBe(50);
    assertSignalsSafe(detail.body.config, detail.body.snapshot.desired_signals);
  });

  it('enforces command idempotency, manual conflict 409, controller DEGRADED/recovery, history filters, and audit immutability', async () => {
    await driveToGreen('A');

    const cmdPayload = {
      command_id: 'idem-cmd-1',
      type: 'MANUAL_GREEN_REQUEST',
      operator_id: 'op-1',
      direction: 'EAST',
      duration_seconds: 45,
    };

    const first = await request(app)
      .post('/api/junctions/A/commands')
      .send(cmdPayload)
      .expect(202);
    const replay = await request(app)
      .post('/api/junctions/A/commands')
      .send(cmdPayload)
      .expect(202);
    expect(replay.body).toEqual(first.body);

    // Different operator -> 409 OVERRIDE_HELD
    const conflict = await request(app)
      .post('/api/junctions/A/commands')
      .send({
        command_id: 'cmd-op2',
        type: 'MANUAL_GREEN_REQUEST',
        operator_id: 'op-2',
        direction: 'NORTH',
        duration_seconds: 30,
      })
      .expect(409);
    expect(conflict.body.code).toBe('OVERRIDE_HELD');

    // Controller reports OFFLINE on pending YELLOW command -> DEGRADED
    const snapBeforeOff = await request(app).get('/api/junctions/A').expect(200);
    const pendingId = snapBeforeOff.body.snapshot.pending_command.command_id;
    const offRes = await request(app)
      .post('/api/controller/ack')
      .send({
        junction_id: 'A',
        command_id: pendingId,
        status: 'OFFLINE',
      })
      .expect(200);
    expect(offRes.body.snapshot.mode).toBe('DEGRADED');
    expect(offRes.body.snapshot.controller).toBe('OFFLINE');

    // Recovery rejected while OFFLINE
    const recBlocked = await request(app)
      .post('/api/junctions/A/commands')
      .send({
        command_id: 'rec-blocked',
        type: 'RETURN_TO_AUTOMATIC',
        operator_id: 'op-1',
      })
      .expect(409);
    expect(recBlocked.body.code).toBe('CONTROLLER_UNAVAILABLE');

    // Restore controller connectivity, then recover
    await request(app)
      .post('/api/sim/junctions/A/controller-behavior')
      .send({ behavior: 'HOLD' })
      .expect(200);

    await request(app)
      .post('/api/junctions/A/commands')
      .send({
        command_id: 'rec-ok',
        type: 'RETURN_TO_AUTOMATIC',
        operator_id: 'op-1',
      })
      .expect(202);

    // History filter by q prefix and mode
    const hist = await request(app)
      .get('/api/junctions/A/history')
      .query({ q: 'idem-cmd', mode: 'MANUAL', page: 1, page_size: 10 })
      .expect(200);
    expect(hist.body.total).toBeGreaterThanOrEqual(1);
    expect(hist.body.items[0].ref_id).toBe('idem-cmd-1');

    // Audit log immutability trigger
    await expect(
      pool.query("UPDATE audit_log SET result = 'TAMPERED' WHERE id = 1"),
    ).rejects.toThrow(/append-only/);
    await expect(pool.query('DELETE FROM audit_log WHERE id = 1')).rejects.toThrow(
      /append-only/,
    );
  });

  it('recovers clean GREEN state across restart and forces mid-transition YELLOW into DEGRADED', async () => {
    await driveToGreen('A');

    await request(app)
      .post('/api/telemetry/events')
      .send({
        event_id: 'persist-ev-1',
        junction_id: 'A',
        event_type: 'VEHICLE_ARRIVED',
        vehicle_id: 'TRK-99',
        vehicle_type: 'TRUCK',
        direction: 'NORTH',
        sequence_no: 1,
        timestamp: '2026-12-07T10:00:00Z',
      })
      .expect(202);

    // Restart while clean GREEN -> resumes GREEN with preserved queue
    await bootFreshInstance();
    const resumed = await request(app).get('/api/junctions/A').expect(200);
    expect(resumed.body.snapshot.stage).toBe('GREEN');
    expect(resumed.body.snapshot.mode).toBe('AUTOMATIC');
    expect(resumed.body.snapshot.queues.NORTH.total).toBe(1);

    // Trigger transition into YELLOW and restart mid-transition
    await request(app)
      .post('/api/sim/junctions/A/controller-behavior')
      .send({ behavior: 'HOLD' })
      .expect(200);
    await request(app)
      .post('/api/junctions/A/commands')
      .send({
        command_id: 'mid-trans-cmd',
        type: 'MANUAL_GREEN_REQUEST',
        operator_id: 'op-1',
        direction: 'EAST',
        duration_seconds: 60,
      })
      .expect(202);

    await bootFreshInstance();
    const degraded = await request(app).get('/api/junctions/A').expect(200);
    expect(degraded.body.snapshot.mode).toBe('DEGRADED');
    expect(degraded.body.snapshot.degraded_reason).toBe('RECOVERY_UNKNOWN_ACTUAL');
  });
});
