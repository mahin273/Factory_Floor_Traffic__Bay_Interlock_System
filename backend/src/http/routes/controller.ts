import { Router } from 'express';
import { JunctionRegistry } from '../../application/registry.js';
import { parseWithSchema } from '../errors.js';
import { controllerAckSchema, controllerBehaviorSchema } from '../schemas.js';

export function createControllerRouter(registry: JunctionRegistry): Router {
  const router = Router();

  router.post('/api/controller/ack', async (req, res) => {
    const body = parseWithSchema(controllerAckSchema, req.body);
    const actor = await registry.ensureActorExists(body.junction_id);
    const snapshot = await actor.handleControllerAck({
      commandId: body.command_id,
      status: body.status,
      actualSignals: body.actual_signals,
    });
    res.status(200).json({ status: 'OK', snapshot });
  });

  router.post('/api/sim/junctions/:id/controller-behavior', async (req, res) => {
    const body = parseWithSchema(controllerBehaviorSchema, req.body);
    await registry.setControllerBehavior(
      req.params.id,
      body.behavior,
      body.delay_ms,
    );
    res.status(200).json({
      status: 'OK',
      junction_id: req.params.id,
      behavior: body.behavior,
      delay_ms: body.delay_ms ?? null,
    });
  });

  return router;
}
