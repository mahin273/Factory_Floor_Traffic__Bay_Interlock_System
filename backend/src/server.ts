import { recoverAllJunctions } from './application/recovery.js';
import { JunctionRegistry } from './application/registry.js';
import { createApp } from './http/app.js';
import { createPool } from './infra/db.js';
import { env } from './infra/env.js';
import { logger } from './infra/logger.js';
import { runMigrations } from './infra/migrate.js';
import { ensureJunctionASeeded } from './seed.js';

async function main(): Promise<void> {
  const pool = createPool();
  await runMigrations(pool);
  await ensureJunctionASeeded(pool);

  const registry = new JunctionRegistry(pool);
  await recoverAllJunctions(pool, registry);
  registry.startTimers();

  const app = createApp(registry);
  const server = app.listen(env.port, () => {
    logger.info({ port: env.port }, 'Factory Floor Traffic Interlock API listening');
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down server');
    server.close();
    await registry.shutdown();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error({ err }, 'Fatal startup error');
  process.exit(1);
});
