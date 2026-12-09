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

let schemaInitialized = false;
let schemaInitPromise: Promise<void> | null = null;

const INIT_STATEMENTS: string[] = [
  `DO $$ BEGIN
    CREATE TYPE "TranscriptionStatus" AS ENUM ('DRAFT', 'COMPLETED', 'ARCHIVED');
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$;`,
  `CREATE TABLE IF NOT EXISTS "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "default_language" TEXT NOT NULL DEFAULT 'auto',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
  );`,
  `CREATE TABLE IF NOT EXISTS "transcriptions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'auto',
    "duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "word_count" INTEGER NOT NULL DEFAULT 0,
    "character_count" INTEGER NOT NULL DEFAULT 0,
    "status" "TranscriptionStatus" NOT NULL DEFAULT 'COMPLETED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "transcriptions_pkey" PRIMARY KEY ("id")
  );`,
  `CREATE TABLE IF NOT EXISTS "transcript_segments" (
    "id" TEXT NOT NULL,
    "transcription_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "start_time" DOUBLE PRECISION NOT NULL,
    "end_time" DOUBLE PRECISION NOT NULL,
    "is_final" BOOLEAN NOT NULL DEFAULT true,
    "language" TEXT NOT NULL DEFAULT 'auto',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "transcript_segments_pkey" PRIMARY KEY ("id")
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "users_email_key" ON "users"("email");`,
  `CREATE INDEX IF NOT EXISTS "users_email_idx" ON "users"("email");`,
  `CREATE INDEX IF NOT EXISTS "transcriptions_user_id_idx" ON "transcriptions"("user_id");`,
  `CREATE INDEX IF NOT EXISTS "transcriptions_created_at_idx" ON "transcriptions"("created_at");`,
  `CREATE INDEX IF NOT EXISTS "transcriptions_user_id_created_at_idx" ON "transcriptions"("user_id", "created_at" DESC);`,
  `CREATE INDEX IF NOT EXISTS "transcriptions_fts_idx" ON "transcriptions" USING GIN (
    to_tsvector('simple', coalesce("title", '') || ' ' || coalesce("content", ''))
  );`,
  `CREATE INDEX IF NOT EXISTS "transcript_segments_transcription_id_idx" ON "transcript_segments"("transcription_id");`,
  `DO $$ BEGIN
    ALTER TABLE "transcriptions"
      ADD CONSTRAINT "transcriptions_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$;`,
  `DO $$ BEGIN
    ALTER TABLE "transcript_segments"
      ADD CONSTRAINT "transcript_segments_transcription_id_fkey"
      FOREIGN KEY ("transcription_id") REFERENCES "transcriptions"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$;`,
];

export async function ensureDatabaseSchema(): Promise<void> {
  assertDatabaseReady();
  if (schemaInitialized) return;
  if (schemaInitPromise) {
    return schemaInitPromise;
  }

  schemaInitPromise = (async () => {
    try {
      const existing = await prisma.$queryRaw<Array<{ reg: string | null }>>`
        SELECT to_regclass('public.users')::text AS reg
      `;
      if (existing[0]?.reg) {
        schemaInitialized = true;
        return;
      }

      logger.info('Bootstrapping PostgreSQL tables and indexes for VoxScript');
      for (const sql of INIT_STATEMENTS) {
        await prisma.$executeRawUnsafe(sql);
      }
      schemaInitialized = true;
      logger.info('PostgreSQL schema ready');
    } catch (err) {
      schemaInitPromise = null;
      throw err;
    }
  })();

  return schemaInitPromise;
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
