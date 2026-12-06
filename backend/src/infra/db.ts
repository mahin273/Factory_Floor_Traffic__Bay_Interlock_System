import { Pool, PoolClient, types } from 'pg';
import { env } from './env.js';

// BIGINT (OID 20) stores epoch-ms values; parse safely into JS numbers.
types.setTypeParser(20, (val: string) => Number(val));

export function createPool(connectionString = env.databaseUrl): Pool {
  const isLocal =
    connectionString.includes('localhost') ||
    connectionString.includes('127.0.0.1');
  const useSsl =
    env.databaseSsl ||
    connectionString.includes('sslmode=require') ||
    (process.env.NODE_ENV === 'production' && !isLocal);

  return new Pool({
    connectionString,
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });
}

export async function withTx<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback error if connection already closed
    }
    throw err;
  } finally {
    client.release();
  }
}
