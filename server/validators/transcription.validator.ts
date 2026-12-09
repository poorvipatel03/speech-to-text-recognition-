import { z } from 'zod';

export const segmentInputSchema = z.object({
  text: z.string().trim().min(1).max(10_000),
  startTime: z.number().nonnegative(),
  endTime: z.number().nonnegative(),
  isFinal: z.boolean().default(true),
  language: z.string().trim().max(24).default('auto'),
});

export const createTranscriptionSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(160, 'Title is too long'),
  content: z.string().trim().min(1, 'Transcript content cannot be empty').max(500_000),
  language: z.string().trim().max(24).default('auto'),
  durationSeconds: z.coerce.number().int().nonnegative().max(86_400).default(0),
  status: z.enum(['DRAFT', 'COMPLETED', 'ARCHIVED']).default('COMPLETED'),
  segments: z.array(segmentInputSchema).max(5000).optional(),
});

export const updateTranscriptionSchema = z
  .object({
    title: z.string().trim().min(1, 'Title cannot be empty').max(160).optional(),
    content: z.string().trim().min(1, 'Content cannot be empty').max(500_000).optional(),
    language: z.string().trim().max(24).optional(),
    status: z.enum(['DRAFT', 'COMPLETED', 'ARCHIVED']).optional(),
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.content !== undefined ||
      data.language !== undefined ||
      data.status !== undefined,
    { message: 'At least one field must be provided for update' }
  );

export const listTranscriptionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().trim().max(200).optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date filter must use YYYY-MM-DD format')
    .optional(),
  sort: z.enum(['newest', 'oldest']).default('newest'),
});

export const transcribeAudioSchema = z.object({
  audioBase64: z.string().min(16, 'Audio payload is empty').max(15_000_000, 'Audio file too large (max ~10 MB WAV)'),
  mimeType: z.string().trim().max(64).default('audio/wav'),
  filename: z.string().trim().max(180).default('audio.wav'),
  languageHint: z.string().trim().max(24).optional(),
});
