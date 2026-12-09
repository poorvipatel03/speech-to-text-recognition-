import { env } from '../config/env.ts';
import { AppError } from '../utils/errors.ts';
import { logger } from '../utils/logger.ts';
import { computePcmRms, wrapPcm16kAsWav } from './gemini.provider.ts';
import {
  detectTranscriptLanguage,
  type TranscriptionCallbacks,
  type TranscriptionProvider,
  type TranscriptionSession,
  type TranscriptionSessionOptions,
} from './transcription.provider.ts';

const GROQ_TRANSCRIPTION_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';

export function resolveGroqWhisperModel(requestedModel?: string): string {
  const candidate = (requestedModel || process.env.GROQ_MODEL || env.GROQ_MODEL || '').trim();
  if (candidate && candidate.toLowerCase().includes('whisper')) {
    return candidate;
  }
  return 'whisper-large-v3-turbo';
}

export async function transcribeAudioWithGroq(params: {
  audioBuffer: Buffer;
  mimeType: string;
  filename: string;
  languageHint?: string;
  apiKey?: string;
  model?: string;
}): Promise<{ text: string; language: string }> {
  const apiKey = (params.apiKey || process.env.GROQ_API_KEY || env.GROQ_API_KEY)?.trim();
  if (!apiKey) {
    throw new AppError(
      'GROQ_API_KEY is not configured on the server.',
      503,
      'GROQ_KEY_MISSING'
    );
  }

  const model = resolveGroqWhisperModel(params.model);
  const form = new FormData();
  const blob = new Blob([new Uint8Array(params.audioBuffer)], {
    type: params.mimeType || 'audio/wav',
  });
  form.append('file', blob, params.filename || 'audio.wav');
  form.append('model', model);
  form.append('response_format', 'verbose_json');
  if (params.languageHint && params.languageHint !== 'auto' && params.languageHint !== 'hi-en') {
    form.append('language', params.languageHint);
  }
  if (params.languageHint === 'hi-en' || params.languageHint === 'auto') {
    form.append(
      'prompt',
      'Transcribe natural multilingual speech, including Hindi and English code-switching.'
    );
  }

  const response = await fetch(GROQ_TRANSCRIPTION_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: form,
  });

  const payload = (await response.json().catch(() => null)) as
    | { text?: string; language?: string; error?: { message?: string } }
    | null;

  if (!response.ok) {
    const errMsg =
      payload?.error?.message || `Groq Whisper request failed with HTTP ${response.status}`;
    const code =
      response.status === 401 || response.status === 403
        ? 'GROQ_AUTH_ERROR'
        : response.status === 429
          ? 'QUOTA_EXCEEDED'
          : 'GROQ_REQUEST_FAILED';
    const status = response.status >= 400 && response.status < 600 ? response.status : 502;
    throw new AppError(errMsg, status, code);
  }

  const text = (payload?.text || '').trim();
  const language =
    payload?.language || detectTranscriptLanguage(text, params.languageHint || 'auto');

  return { text, language };
}

export class GroqWhisperProvider implements TranscriptionProvider {
  public readonly name = 'groq';
  public readonly model: string;

  constructor(model?: string) {
    this.model = resolveGroqWhisperModel(model);
  }

  async createSession(
    callbacks: TranscriptionCallbacks,
    options?: TranscriptionSessionOptions
  ): Promise<TranscriptionSession> {
    const apiKey = (process.env.GROQ_API_KEY || env.GROQ_API_KEY)?.trim();
    if (!apiKey) {
      throw Object.assign(
        new Error(
          'GROQ_API_KEY is not configured on the server. Add your free Groq API key in environment secrets.'
        ),
        { code: 'GROQ_KEY_MISSING' }
      );
    }

    const SPEECH_RMS_THRESHOLD = 0.004;
    const BYTES_PER_SECOND = 32000;
    const INTERIM_STEP_BYTES = Math.floor(BYTES_PER_SECOND * 1.5);
    const MAX_UTTERANCE_BYTES = Math.floor(BYTES_PER_SECOND * 6.0);
    const SILENCE_FINALIZE_MS = 800;

    let closed = false;
    let paused = false;
    let utteranceChunks: Buffer[] = [];
    let utteranceBytes = 0;
    let hasSpeechInBuffer = false;
    let bytesSinceInterim = 0;
    let lastSpeechAt = 0;
    let queue: Promise<void> = Promise.resolve();
    let interimPending = false;

    const transcribeBuffer = async (pcmData: Buffer, isFinal: boolean) => {
      if (closed || pcmData.length < 3200) return;
      try {
        const wavBuffer = wrapPcm16kAsWav(pcmData);
        const { text, language } = await transcribeAudioWithGroq({
          audioBuffer: wavBuffer,
          mimeType: 'audio/wav',
          filename: 'chunk.wav',
          languageHint: options?.languageHint,
          apiKey,
          model: this.model,
        });
        if (!text) return;
        if (isFinal) {
          callbacks.onFinal({ text, language });
        } else if (!closed) {
          callbacks.onInterim({ text, language });
        }
      } catch (err) {
        logger.warn('Groq Whisper chunk error', { err });
        const code =
          err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
            ? err.code
            : 'GROQ_REQUEST_FAILED';
        const message = err instanceof Error ? err.message : 'Groq transcription failed';
        if (isFinal || code === 'GROQ_AUTH_ERROR') {
          callbacks.onError({
            code,
            message,
            recoverable: code !== 'GROQ_AUTH_ERROR',
          });
        }
      }
    };

    const enqueueFinalize = () => {
      if (!hasSpeechInBuffer || utteranceBytes < 3200) {
        utteranceChunks = [];
        utteranceBytes = 0;
        hasSpeechInBuffer = false;
        bytesSinceInterim = 0;
        return;
      }
      const pcmData = Buffer.concat(utteranceChunks);
      utteranceChunks = [];
      utteranceBytes = 0;
      hasSpeechInBuffer = false;
      bytesSinceInterim = 0;
      queue = queue.then(() => transcribeBuffer(pcmData, true));
    };

    const enqueueInterim = () => {
      if (interimPending || !hasSpeechInBuffer || utteranceBytes < 6400) return;
      const snapshot = Buffer.concat(utteranceChunks);
      bytesSinceInterim = 0;
      interimPending = true;
      queue = queue
        .then(() => transcribeBuffer(snapshot, false))
        .finally(() => {
          interimPending = false;
        });
    };

    return {
      model: this.model,
      sendAudio(base64Pcm16k: string) {
        if (closed || paused) return;
        const chunk = Buffer.from(base64Pcm16k, 'base64');
        if (chunk.length === 0) return;

        const rms = computePcmRms(chunk);
        const now = Date.now();
        if (rms >= SPEECH_RMS_THRESHOLD) {
          hasSpeechInBuffer = true;
          lastSpeechAt = now;
        }
        if (!hasSpeechInBuffer) return;

        utteranceChunks.push(chunk);
        utteranceBytes += chunk.length;
        bytesSinceInterim += chunk.length;

        if (utteranceBytes >= MAX_UTTERANCE_BYTES) {
          enqueueFinalize();
          return;
        }
        if (
          rms < SPEECH_RMS_THRESHOLD &&
          lastSpeechAt > 0 &&
          now - lastSpeechAt >= SILENCE_FINALIZE_MS
        ) {
          enqueueFinalize();
          return;
        }
        if (bytesSinceInterim >= INTERIM_STEP_BYTES) {
          enqueueInterim();
        }
      },
      pause() {
        paused = true;
        enqueueFinalize();
      },
      resume() {
        paused = false;
      },
      async flush() {
        enqueueFinalize();
        await queue;
      },
      async close() {
        if (closed) return;
        enqueueFinalize();
        await queue;
        closed = true;
        callbacks.onClose();
      },
    };
  }
}
