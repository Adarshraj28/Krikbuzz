import pino from 'pino';
import { env } from './env';

export const logger = pino({
  level: env.isTest ? 'silent' : (process.env.LOG_LEVEL ?? 'info'),
  base: { service: 'krikbuzz-backend' },
});
