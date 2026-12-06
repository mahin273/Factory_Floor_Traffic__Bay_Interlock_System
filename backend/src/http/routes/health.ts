import { Router } from 'express';
import { JunctionRegistry } from '../../application/registry.js';

const APP_VERSION = '0.1.0';

export function createHealthRouter(
  registry: JunctionRegistry,
  startedAt = Date.now(),
): Router {
  const router = Router();

  router.get('/health', async (_req, res) => {
    const now = registry.clock.now();
    const dbStart = Date.now();
    try {
      await registry.pool.query('SELECT 1');
      const latencyMs = Date.now() - dbStart;
      const junctions = await registry.getHealthJunctions();
      res.status(200).json({
        status: 'ok',
        version: APP_VERSION,
        time: now,
        uptime_s: Math.floor((Date.now() - startedAt) / 1000),
        db: { ok: true, latency_ms: latencyMs },
        sse_clients: registry.sseHub.clientCount(),
        junctions,
      });
    } catch {
      const latencyMs = Date.now() - dbStart;
      res.status(503).json({
        status: 'degraded',
        version: APP_VERSION,
        time: now,
        uptime_s: Math.floor((Date.now() - startedAt) / 1000),
        db: { ok: false, latency_ms: latencyMs },
        sse_clients: registry.sseHub.clientCount(),
        junctions: [],
      });
    }
  });

  return router;
}
