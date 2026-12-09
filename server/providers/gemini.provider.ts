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

// Dedicated module-scope Live API client using v1beta as required by Gemini Live API.
let cachedLiveAi: GoogleGenAI | null = null;

function getLiveAiClient(apiKey: string): GoogleGenAI {
  if (!cachedLiveAi) {
    cachedLiveAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedLiveAi;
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
    const apiKey = env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      throw Object.assign(
        new Error(
          'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in environment secrets to enable live speech transcription.'
        ),
        { code: 'GEMINI_KEY_MISSING' }
      );
    }

    const liveAi = getLiveAiClient(apiKey);
    let closed = false;
    let lastFinalText = '';

    const session = await liveAi.live.connect({
      model: this.model,
      config: buildLiveConfig(this.model, options?.languageHint),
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
          logger.error('Gemini Live session error', { err, model: this.model });
          const message =
            err instanceof Error ? err.message : 'Upstream Gemini Live transcription error';
          callbacks.onError({
            code: 'PROVIDER_STREAM_ERROR',
            message,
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
}
