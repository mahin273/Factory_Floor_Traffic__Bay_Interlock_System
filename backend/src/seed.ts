import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import {
  createInitialJunctionState,
  DEFAULT_TIMINGS,
} from './domain/config.js';
import { JunctionConfig } from './domain/types.js';
import { createPool, withTx } from './infra/db.js';
import { env } from './infra/env.js';
import { runMigrations } from './infra/migrate.js';
import { appendMany } from './infra/repos/auditRepo.js';
import { insertJunction, listSummaries } from './infra/repos/junctionsRepo.js';

export const DEFAULT_JUNCTION_A_CONFIG: JunctionConfig = {
  id: 'A',
  name: 'Junction A',
  phases: [
    { id: 'NS', directions: ['NORTH', 'SOUTH'] },
    { id: 'EW', directions: ['EAST', 'WEST'] },
  ],
  timings: {
    ...DEFAULT_TIMINGS,
    ackTimeoutMs: env.ackTimeoutMs,
  },
};

export async function ensureJunctionASeeded(pool: Pool): Promise<boolean> {
  const existing = await listSummaries(pool);
  if (existing.length > 0) {
    return false;
  }
  const now = Date.now();
  const initial = createInitialJunctionState(DEFAULT_JUNCTION_A_CONFIG, now);
  await withTx(pool, async (client) => {
    const { rows } = await client.query<{ cnt: string }>(
      'SELECT COUNT(*)::text AS cnt FROM junctions',
    );
    if (Number(rows[0]?.cnt ?? 0) > 0) return;

    await insertJunction(client, DEFAULT_JUNCTION_A_CONFIG, initial, now);
    await appendMany(client, DEFAULT_JUNCTION_A_CONFIG.id, now, [
      {
        eventType: 'JUNCTION_CREATED',
        refId: DEFAULT_JUNCTION_A_CONFIG.id,
        causeId: null,
        direction: null,
        vehicleType: null,
        modeBefore: initial.mode,
        modeAfter: initial.mode,
        stage: initial.stage,
        actor: 'seed',
        result: 'SEEDED',
        payload: {
          name: DEFAULT_JUNCTION_A_CONFIG.name,
          phases: DEFAULT_JUNCTION_A_CONFIG.phases,
        },
      },
    ]);
  });
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pool = createPool();
  runMigrations(pool)
    .then(() => ensureJunctionASeeded(pool))
    .then((seeded) => {
      console.log(seeded ? 'Seeded Junction A' : 'Junctions already present');
      return pool.end();
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await pool.end();
      process.exit(1);
    });
}
