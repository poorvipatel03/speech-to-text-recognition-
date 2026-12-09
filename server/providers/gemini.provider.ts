import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { env } from '../config/env.ts';
import { logger } from '../utils/logger.ts';
import {
  detectTranscriptLanguage,
  type TranscriptionCallbacks,
  type TranscriptionProvider,
  type TranscriptionSession,
  type TranscriptionSessionOptions,
} from './transcription.provider.ts';
import { GroqWhisperProvider } from './groq.provider.ts';

// Dedicated module-scope Live API client using v1beta as required by Gemini Live API.
let cachedLiveAi: { apiKey: string; client: GoogleGenAI } | null = null;
let cachedDefaultAi: { apiKey: string; client: GoogleGenAI } | null = null;

function getLiveAiClient(apiKey: string): GoogleGenAI {
  if (!cachedLiveAi || cachedLiveAi.apiKey !== apiKey) {
    cachedLiveAi = {
      apiKey,
      client: new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
    };
  }
  return cachedLiveAi.client;
}

function getDefaultAiClient(apiKey: string): GoogleGenAI {
  if (!cachedDefaultAi || cachedDefaultAi.apiKey !== apiKey) {
    cachedDefaultAi = {
      apiKey,
      client: new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
    };
  }
  return cachedDefaultAi.client;
}

export function classifyGeminiLiveError(
  err: unknown,
  model: string
): { code: string; message: string } {
  const raw = err instanceof Error ? err.message : String(err || 'Upstream Gemini Live error');

  if (/free tier is not available|set up billing|billing/i.test(raw)) {
    return {
      code: 'BILLING_REQUIRED',
      message:
        'The Gemini API free tier is not available for the current project across Gemini models. Attach a free personal AI Studio API key or a billing-enabled key in Settings > Secrets, then retry.',
    };
  }

  if (/API_KEY_INVALID|invalid api key|PERMISSION_DENIED|\b403\b/i.test(raw)) {
    return {
      code: 'GEMINI_AUTH_ERROR',
      message:
        'Gemini API authentication failed. Verify your GEMINI_API_KEY in Settings > Secrets and try again.',
    };
  }

  if (/RESOURCE_EXHAUSTED|\b429\b|quota/i.test(raw)) {
    return {
      code: 'QUOTA_EXCEEDED',
      message:
        'Gemini API quota exceeded. Wait a moment or attach a billing-enabled API key in Settings > Secrets.',
    };
  }

  if (/NOT_FOUND|\b404\b|not supported for bidiGenerateContent/i.test(raw)) {
    return {
      code: 'MODEL_NOT_FOUND',
      message: `Selected Gemini model (${model}) is unavailable. Verify GEMINI_MODEL.`,
    };
  }

  return {
    code: 'PROVIDER_CONNECT_FAILED',
    message: raw,
  };
}

export function wrapPcm16kAsWav(pcmBuffer: Buffer, sampleRate = 16000): Buffer {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * 2;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

export function computePcmRms(pcmBuffer: Buffer): number {
  const sampleCount = Math.floor(pcmBuffer.length / 2);
  if (sampleCount === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sample = pcmBuffer.readInt16LE(i * 2) / 32768;
    sumSq += sample * sample;
  }
  return Math.sqrt(sumSq / sampleCount);
}

function buildLiveConfig(model: string, languageHint?: string) {
  const isDedicatedTranscribeModel = model.includes('transcribe');
  const languageCodes =
    languageHint && languageHint !== 'auto' && languageHint !== 'hi-en'
      ? [languageHint]
      : [];

  if (isDedicatedTranscribeModel) {
    return {
      responseModalities: [Modality.TEXT],
      inputAudioTranscription: {
        languageCodes,
      },
    };
  }

  return {
    responseModalities: [Modality.AUDIO],
    inputAudioTranscription: {},
    systemInstruction:
      'Listen silently to the user speech and do not generate conversational replies unless needed; focus on accurate multilingual input transcription.',
  };
}

function buildAudioTranscribePrompt(model: string, languageHint?: string): string {
  const langClause =
    languageHint === 'hi'
      ? 'The speaker is speaking Hindi (output Devanagari script).'
      : languageHint === 'en'
        ? 'The speaker is speaking English.'
        : 'The speaker may speak English, Hindi, or switch between Hindi and English within the same sentence.';

  if (model.includes('transcribe')) {
    return `Transcribe the spoken audio verbatim. ${langClause} Output only the spoken transcript text.`;
  }

  return (
    `Transcribe the spoken words in this audio clip verbatim. ${langClause} ` +
    'Return ONLY the exact transcript text with no commentary, labels, or timestamps. ' +
    'If the clip contains only silence or background noise with no clear speech, return an empty string.'
  );
}

const FALLBACK_ELIGIBLE_CODES = new Set([
  'BILLING_REQUIRED',
  'MODEL_NOT_FOUND',
  'QUOTA_EXCEEDED',
]);

async function connectLiveSession(
  liveAi: GoogleGenAI,
  model: string,
  callbacks: TranscriptionCallbacks,
  options?: TranscriptionSessionOptions
): Promise<TranscriptionSession> {
  let closed = false;
  let lastFinalText = '';

  const session = await liveAi.live.connect({
    model,
    config: buildLiveConfig(model, options?.languageHint),
    callbacks: {
      onmessage: (message: LiveServerMessage) => {
        if (closed) return;
        const content = message.serverContent as
          | (LiveServerMessage['serverContent'] & {
              interimInputTranscription?: { text?: string; languageCode?: string };
              inputTranscription?: { text?: string; languageCode?: string };
            })
          | undefined;

        const interimText = content?.interimInputTranscription?.text;
        if (interimText && interimText.trim().length > 0) {
          const lang =
            content?.interimInputTranscription?.languageCode ||
            detectTranscriptLanguage(interimText, options?.languageHint || 'auto');
          callbacks.onInterim({
            text: interimText,
            language: lang,
          });
        }

        const finalText = content?.inputTranscription?.text;
        if (finalText && finalText.trim().length > 0) {
          const normalized = finalText.trim();
          if (normalized !== lastFinalText) {
            lastFinalText = normalized;
            const lang =
              content?.inputTranscription?.languageCode ||
              detectTranscriptLanguage(normalized, options?.languageHint || 'auto');
            callbacks.onFinal({
              text: normalized,
              language: lang,
            });
          }
        }
      },
      onerror: (err: unknown) => {
        if (closed) return;
        logger.error('Gemini Live session error', { err, model });
        const classified = classifyGeminiLiveError(err, model);
        callbacks.onError({
          code: classified.code === 'PROVIDER_CONNECT_FAILED' ? 'PROVIDER_STREAM_ERROR' : classified.code,
          message: classified.message,
          recoverable: false,
        });
      },
      onclose: () => {
        if (closed) return;
        closed = true;
        callbacks.onClose();
      },
    },
  });

  return {
    model,
    sendAudio(base64Pcm16k: string) {
      if (closed) return;
      session.sendRealtimeInput({
        audio: {
          data: base64Pcm16k,
          mimeType: 'audio/pcm;rate=16000',
        },
      });
    },
    async close() {
      if (closed) return;
      closed = true;
      try {
        session.close();
      } catch (err) {
        logger.warn('Error closing Gemini Live session', { err });
      }
    },
  };
}

async function createChunkedStreamingSession(
  ai: GoogleGenAI,
  model: string,
  callbacks: TranscriptionCallbacks,
  options?: TranscriptionSessionOptions
): Promise<TranscriptionSession> {
  // Probe model availability on the current project/key with a tiny silent 160ms WAV clip.
  const silentProbeWav = wrapPcm16kAsWav(Buffer.alloc(5120));
  await ai.models.generateContent({
    model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: 'audio/wav',
            data: silentProbeWav.toString('base64'),
          },
        },
        {
          text: buildAudioTranscribePrompt(model, options?.languageHint),
        },
      ],
    },
  });

  const SPEECH_RMS_THRESHOLD = 0.006;
  const BYTES_PER_SECOND = 32000; // 16kHz * 2 bytes
  const INTERIM_STEP_BYTES = Math.floor(BYTES_PER_SECOND * 1.4);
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
    const wavBase64 = wrapPcm16kAsWav(pcmData).toString('base64');
    const prompt = buildAudioTranscribePrompt(model, options?.languageHint);

    try {
      const response = await ai.models.generateContent({
        model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'audio/wav',
                data: wavBase64,
              },
            },
            { text: prompt },
          ],
        },
      });
      const text = (response.text || '').trim();
      if (!text || /^(\[?silence\]?|no speech|\.\.\.)$/i.test(text)) {
        return;
      }
      const language = detectTranscriptLanguage(text, options?.languageHint || 'auto');
      if (isFinal) {
        callbacks.onFinal({ text, language });
      } else if (!closed) {
        callbacks.onInterim({ text, language });
      }
    } catch (err) {
      const classified = classifyGeminiLiveError(err, model);
      if (isFinal || classified.code !== 'PROVIDER_CONNECT_FAILED') {
        callbacks.onError({
          code: classified.code,
          message: classified.message,
          recoverable: classified.code !== 'GEMINI_AUTH_ERROR' && classified.code !== 'BILLING_REQUIRED',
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
    model,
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

      if (!hasSpeechInBuffer) {
        return;
      }

      utteranceChunks.push(chunk);
      utteranceBytes += chunk.length;
      bytesSinceInterim += chunk.length;

      if (utteranceBytes >= MAX_UTTERANCE_BYTES) {
        enqueueFinalize();
        return;
      }

      if (rms < SPEECH_RMS_THRESHOLD && lastSpeechAt > 0 && now - lastSpeechAt >= SILENCE_FINALIZE_MS) {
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

export class GeminiTranscriptionProvider implements TranscriptionProvider {
  public readonly name = 'gemini';
  public readonly model: string;

  constructor(model = env.GEMINI_MODEL) {
    this.model = model;
  }

  async createSession(
    callbacks: TranscriptionCallbacks,
    options?: TranscriptionSessionOptions
  ): Promise<TranscriptionSession> {
    const apiKey = (process.env.GEMINI_API_KEY || env.GEMINI_API_KEY)?.trim();
    const groqKey = (process.env.GROQ_API_KEY || env.GROQ_API_KEY)?.trim();

    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      if (groqKey) {
        logger.info('GEMINI_API_KEY missing; using GroqWhisperProvider for live transcription');
        return new GroqWhisperProvider().createSession(callbacks, options);
      }
      throw Object.assign(
        new Error(
          'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in environment secrets to enable live speech transcription.'
        ),
        { code: 'GEMINI_KEY_MISSING' }
      );
    }

    const liveAi = getLiveAiClient(apiKey);
    const defaultAi = getDefaultAiClient(apiKey);

    const liveCandidates = [this.model];
    if (this.model !== 'gemini-4-live') {
      liveCandidates.push('gemini-4-live');
    }

    let lastClassified: { code: string; message: string } | null = null;

    for (const candidate of liveCandidates) {
      try {
        return await connectLiveSession(liveAi, candidate, callbacks, options);
      } catch (err) {
        const classified = classifyGeminiLiveError(err, candidate);
        lastClassified = classified;
        logger.warn('Live transcription model connect failed, checking fallback options', {
          model: candidate,
          code: classified.code,
        });
        if (!FALLBACK_ELIGIBLE_CODES.has(classified.code)) {
          throw Object.assign(new Error(classified.message), { code: classified.code });
        }
      }
    }

    const chunkedCandidates = ['gemini-3.5-transcribe', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
    for (const candidate of chunkedCandidates) {
      try {
        const session = await createChunkedStreamingSession(defaultAi, candidate, callbacks, options);
        logger.info('Using streaming chunked Gemini audio transcription fallback', {
          model: candidate,
        });
        return session;
      } catch (err) {
        const classified = classifyGeminiLiveError(err, candidate);
        lastClassified = classified;
        logger.warn('Chunked transcription model probe failed', {
          model: candidate,
          code: classified.code,
        });
        if (!FALLBACK_ELIGIBLE_CODES.has(classified.code)) {
          throw Object.assign(new Error(classified.message), { code: classified.code });
        }
      }
    }

    if (groqKey) {
      logger.info('Gemini models unavailable on current project; switching to GroqWhisperProvider');
      return new GroqWhisperProvider().createSession(callbacks, options);
    }

    const finalError = lastClassified || {
      code: 'PROVIDER_CONNECT_FAILED',
      message: 'Failed to initialize Gemini transcription session.',
    };
    throw Object.assign(new Error(finalError.message), { code: finalError.code });
  }
}
