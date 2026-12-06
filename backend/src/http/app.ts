import cors from 'cors';
import express, { Express } from 'express';
import { JunctionRegistry } from '../application/registry.js';
import { errorMiddleware, notFoundHandler } from './errors.js';
import { createControllerRouter } from './routes/controller.js';
import { createHealthRouter } from './routes/health.js';
import { createJunctionsRouter } from './routes/junctions.js';
import { createTelemetryRouter } from './routes/telemetry.js';

export function createApp(registry: JunctionRegistry): Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '256kb' }));

  app.use(createHealthRouter(registry));
  app.use(createJunctionsRouter(registry));
  app.use(createTelemetryRouter(registry));
  app.use(createControllerRouter(registry));

  app.use(notFoundHandler);
  app.use(errorMiddleware);

  return app;
}
