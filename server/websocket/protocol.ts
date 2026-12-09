import { z } from 'zod';

export const MAX_AUDIO_CHUNK_BASE64_LENGTH = 64 * 1024; // 64 KB base64 (~2s of 16kHz PCM)

export const wsClientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('session.start'),
    languageHint: z.string().max(24).optional(),
  }),
  z.object({
    type: z.literal('audio.chunk'),
    audio: z
      .string()
      .min(1, 'Audio chunk cannot be empty')
      .max(MAX_AUDIO_CHUNK_BASE64_LENGTH, 'Audio chunk exceeds maximum size'),
    timestampMs: z.number().nonnegative().optional(),
  }),
  z.object({
    type: z.literal('session.pause'),
  }),
  z.object({
    type: z.literal('session.resume'),
  }),
  z.object({
    type: z.literal('session.stop'),
  }),
]);

export type WsClientMessage = z.infer<typeof wsClientMessageSchema>;

export type WsServerMessage =
  | {
      type: 'connection.status';
      status: 'connected' | 'disconnected' | 'error';
      provider?: string;
      model?: string;
      message?: string;
    }
  | { type: 'recording.started'; sessionId: string; model: string; startedAt: string }
  | { type: 'recording.paused'; sessionId: string }
  | { type: 'recording.resumed'; sessionId: string }
  | { type: 'transcription.interim'; text: string; language?: string; startTime?: number }
  | {
      type: 'transcription.final';
      segmentId: string;
      text: string;
      language: string;
      startTime: number;
      endTime: number;
    }
  | { type: 'recording.completed'; sessionId: string; durationSeconds: number }
  | { type: 'recording.error'; code: string; message: string; recoverable?: boolean };
