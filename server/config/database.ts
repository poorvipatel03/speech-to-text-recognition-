import { PrismaClient } from '@prisma/client';
import { env } from './env.ts';
import { ServiceUnavailableError } from '../utils/errors.ts';
import { logger } from '../utils/logger.ts';

declare global {
  var _voxscriptPrisma: PrismaClient | undefined;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(env.DATABASE_URL && env.DATABASE_URL.trim().length > 0);
}

function createPrismaClient(): PrismaClient {
  return new PrismaClient({
    log: env.LOG_LEVEL === 'debug' ? ['warn', 'error'] : ['error'],
  });
}

export const prisma: PrismaClient =
  global._voxscriptPrisma || createPrismaClient();

if (!env.isProduction) {
  global._voxscriptPrisma = prisma;
}

export function assertDatabaseReady(): void {
  if (!isDatabaseConfigured()) {
    throw new ServiceUnavailableError(
      'PostgreSQL database is not configured (DATABASE_URL is not set). Configure DATABASE_URL to enable account and transcript persistence.'
    );
  }
}

export async function checkDatabaseHealth(): Promise<{ ok: boolean; reason?: string }> {
  if (!isDatabaseConfigured()) {
    return { ok: false, reason: 'DATABASE_URL not configured' };
  }
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true };
  } catch (err) {
    logger.error('Database readiness check failed', { err });
    return { ok: false, reason: 'Database connection failed' };
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (isDatabaseConfigured()) {
    await prisma.$disconnect();
  }
}
