import { env } from '../config/env';

type Level = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const MIN_LEVEL: Level = env.NODE_ENV === 'production' ? 'info' : 'debug';

/**
 * Deliberately tiny. A structured logger (pino/winston) would be the right
 * call for a production service, but it is one more dependency and one more
 * thing to configure for a project this size — console + JSON is enough.
 */
function emit(level: Level, message: string, meta?: Record<string, unknown>): void {
  if (env.SILENT_LOGS) return;
  if (LEVEL_ORDER[level] < LEVEL_ORDER[MIN_LEVEL]) return;

  const line = {
    ts: new Date().toISOString(),
    level,
    message,
    ...(meta ?? {}),
  };

  const target = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  target(env.NODE_ENV === 'production' ? JSON.stringify(line) : formatPretty(line));
}

function formatPretty(line: Record<string, unknown>): string {
  const { ts, level, message, ...rest } = line as {
    ts: string;
    level: Level;
    message: string;
  } & Record<string, unknown>;
  const badge = { debug: 'DBG', info: 'INF', warn: 'WRN', error: 'ERR' }[level];
  const extras = Object.keys(rest).length ? ` ${JSON.stringify(rest)}` : '';
  return `${ts.slice(11, 19)} ${badge} ${message}${extras}`;
}

export const logger = {
  debug: (message: string, meta?: Record<string, unknown>) => emit('debug', message, meta),
  info: (message: string, meta?: Record<string, unknown>) => emit('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => emit('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => emit('error', message, meta),
};
