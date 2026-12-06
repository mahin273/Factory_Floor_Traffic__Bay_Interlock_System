import { Router } from 'express';
import { JunctionRegistry } from '../../application/registry.js';
import { parseWithSchema } from '../errors.js';
import { telemetryEventSchema } from '../schemas.js';

export function createTelemetryRouter(registry: JunctionRegistry): Router {
  const router = Router();

  router.post('/api/telemetry/events', async (req, res) => {
    const body = parseWithSchema(telemetryEventSchema, req.body);
    const actor = await registry.ensureActorExists(body.junction_id);
    const result = await actor.handleTelemetry({
      eventId: body.event_id,
      eventType: body.event_type,
      vehicleId: body.vehicle_id,
      vehicleType: body.vehicle_type,
      direction: body.direction,
      sequenceNo: body.sequence_no,
      eventTs: body.timestamp,
    });

    if (result.status === 'DUPLICATE') {
      res.status(200).json({ status: 'DUPLICATE' });
      return;
    }

    res.status(202).json({
      status: 'ACCEPTED',
      outcome: result.outcome,
      queues: result.queues,
    });
  });

  return router;
}
