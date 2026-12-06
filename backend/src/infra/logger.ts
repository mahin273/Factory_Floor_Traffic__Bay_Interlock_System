import pino from 'pino';
import { env } from './env.js';

export const logger = pino({
  level: process.env.NODE_ENV === 'test' ? 'silent' : env.logLevel,
});
