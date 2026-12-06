import { Router } from 'express';
import { JunctionRegistry } from '../../application/registry.js';
import { DEFAULT_TIMINGS } from '../../domain/config.js';
import { JunctionConfig } from '../../domain/types.js';
import { env } from '../../infra/env.js';
import { queryHistory } from '../../infra/repos/auditRepo.js';
import { listQueuedVehicles } from '../../infra/repos/vehiclesRepo.js';
import { parseWithSchema } from '../errors.js';
import {
  createJunctionSchema,
  historyQuerySchema,
  junctionCommandSchema,
} from '../schemas.js';

export function createJunctionsRouter(registry: JunctionRegistry): Router {
  const router = Router();

  router.post('/api/junctions', async (req, res) => {
    const body = parseWithSchema(createJunctionSchema, req.body);
    const t = body.timings;
    const cfg: JunctionConfig = {
      id: body.id,
      name: body.name,
      phases: body.phases,
      timings: {
        yellowS: t?.yellow_s ?? DEFAULT_TIMINGS.yellowS,
        allRedS: t?.all_red_s ?? DEFAULT_TIMINGS.allRedS,
        minGreenS: t?.min_green_s ?? DEFAULT_TIMINGS.minGreenS,
        maxGreenS: t?.max_green_s ?? DEFAULT_TIMINGS.maxGreenS,
        ackTimeoutMs: t?.ack_timeout_ms ?? env.ackTimeoutMs,
        starvationS: t?.starvation_s ?? DEFAULT_TIMINGS.starvationS,
        manualMaxS: t?.manual_max_s ?? DEFAULT_TIMINGS.manualMaxS,
      },
    };
    const created = await registry.createJunction(cfg);
    res.status(201).json(created);
  });

  router.get('/api/junctions', async (_req, res) => {
    const items = await registry.listJunctions();
    res.status(200).json(items);
  });

  router.get('/api/junctions/:id', async (req, res) => {
    const detail = await registry.getJunctionDetail(req.params.id);
    res.status(200).json(detail);
  });

  router.get('/api/junctions/:id/stream', async (req, res) => {
    const detail = await registry.getJunctionDetail(req.params.id);
    registry.sseHub.subscribe(req.params.id, res, detail.snapshot);
  });

  router.get('/api/junctions/:id/vehicles', async (req, res) => {
    await registry.ensureActorExists(req.params.id);
    const vehicles = await listQueuedVehicles(registry.pool, req.params.id);
    res.status(200).json(vehicles);
  });

  router.post('/api/junctions/:id/commands', async (req, res) => {
    const body = parseWithSchema(junctionCommandSchema, req.body);
    const actor = await registry.ensureActorExists(req.params.id);
    const result = await actor.handleCommand({
      commandId: body.command_id,
      commandType: body.type,
      operatorId: body.operator_id,
      direction: body.type === 'MANUAL_GREEN_REQUEST' ? body.direction : undefined,
      durationSeconds:
        body.type === 'MANUAL_GREEN_REQUEST' ? body.duration_seconds : undefined,
    });
    res.status(result.httpStatus).json(result.body);
  });

  router.get('/api/junctions/:id/history', async (req, res) => {
    await registry.ensureActorExists(req.params.id);
    const q = parseWithSchema(historyQuerySchema, req.query);
    const types = q.type
      ? q.type
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;

    const history = await queryHistory(registry.pool, req.params.id, {
      types,
      direction: q.direction,
      mode: q.mode,
      q: q.q,
      from: q.from,
      to: q.to,
      order: q.order,
      page: q.page,
      pageSize: q.page_size,
    });
    res.status(200).json(history);
  });

  return router;
}
