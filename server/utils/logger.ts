import { env } from '../config/env.ts';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVELS: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'currentpassword',
  'newpassword',
  'token',
  'authorization',
  'cookie',
  'gemini_api_key',
  'apikey',
  'secret',
  'jwt_secret',
  'audio',
]);

function sanitizeMeta(meta: unknown): unknown {
  if (meta === null || meta === undefined) return undefined;
  if (typeof meta !== 'object') return meta;
  if (Array.isArray(meta)) return meta.map(sanitizeMeta);

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      out[key] = '[REDACTED]';
    } else if (value instanceof Error) {
      out[key] = { name: value.name, message: value.message };
    } else if (typeof value === 'object' && value !== null) {
      out[key] = sanitizeMeta(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

function writeLog(level: LogLevel, message: string, meta?: unknown): void {
  if (LEVELS[level] < LEVELS[env.LOG_LEVEL]) return;
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...(meta !== undefined ? { meta: sanitizeMeta(meta) } : {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  debug: (message: string, meta?: unknown) => writeLog('debug', message, meta),
  info: (message: string, meta?: unknown) => writeLog('info', message, meta),
  warn: (message: string, meta?: unknown) => writeLog('warn', message, meta),
  error: (message: string, meta?: unknown) => writeLog('error', message, meta),
};
