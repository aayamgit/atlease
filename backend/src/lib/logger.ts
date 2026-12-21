import { createRequire } from 'node:module';
import { pino, type LoggerOptions } from 'pino';
import { env } from '../config/env';

/** Readable logs in local development. pino-pretty is a dev dependency, so production images skip it. */
function prettyTransport(): Pick<LoggerOptions, 'transport'> {
  if (env.NODE_ENV !== 'development') return {};
  try {
    createRequire(import.meta.url).resolve('pino-pretty');
  } catch {
    return {};
  }
  return { transport: { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss' } } };
}

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      '*.accessToken',
      '*.refreshToken',
      '*.code',
      '*.token',
    ],
    censor: '[redacted]',
  },
  ...prettyTransport(),
});
