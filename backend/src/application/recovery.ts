import { Pool } from 'pg';
import { logger } from '../infra/logger.js';
import { listAll } from '../infra/repos/junctionsRepo.js';
import { JunctionRegistry } from './registry.js';

export async function recoverAllJunctions(
  pool: Pool,
  registry: JunctionRegistry,
): Promise<number> {
  const records = await listAll(pool);
  for (const record of records) {
    const actor = registry.getActor(record.config.id);
    await actor.recover();
    logger.info({ junctionId: record.config.id }, 'Recovered junction on startup');
  }
  return records.length;
}
