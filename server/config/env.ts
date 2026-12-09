import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().optional(),
  JWT_SECRET: z.string().optional(),
  COOKIE_SECRET: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-3.5-transcribe-live'),
  TRANSCRIPTION_PROVIDER: z.enum(['gemini', 'faster-whisper', 'groq']).default('gemini'),
  FASTER_WHISPER_URL: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default('whisper-large-v3-turbo'),
  FRONTEND_URL: z.string().optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

const parsed = envSchema.parse(process.env);

const runtimeJwtFallback = crypto.randomBytes(32).toString('hex');
const runtimeCookieFallback = crypto.randomBytes(32).toString('hex');

export const env = {
  ...parsed,
  JWT_SECRET: parsed.JWT_SECRET && parsed.JWT_SECRET.length >= 16 ? parsed.JWT_SECRET : runtimeJwtFallback,
  COOKIE_SECRET:
    parsed.COOKIE_SECRET && parsed.COOKIE_SECRET.length >= 16
      ? parsed.COOKIE_SECRET
      : runtimeCookieFallback,
  isProduction: parsed.NODE_ENV === 'production',
};
