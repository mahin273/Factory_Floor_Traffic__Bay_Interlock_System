import fs from 'node:fs';
import path from 'node:path';

function loadEnvIfPresent(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '..', '.env'),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      if (typeof process.loadEnvFile === 'function') {
        process.loadEnvFile(filePath);
      }
      break;
    }
  }
}

loadEnvIfPresent();

export const env = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl:
    process.env.DATABASE_URL ??
    'postgres://traffic:traffic@localhost:5432/traffic',
  testDatabaseUrl:
    process.env.TEST_DATABASE_URL ??
    'postgres://traffic:traffic@localhost:5432/traffic_test',
  ackTimeoutMs: Number(process.env.ACK_TIMEOUT_MS ?? 3000),
  logLevel: process.env.LOG_LEVEL ?? 'info',
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  databaseSsl: process.env.DATABASE_SSL === 'true',
};
