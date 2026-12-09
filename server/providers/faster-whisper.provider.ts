import WebSocket from 'ws';
import { env } from '../config/env.ts';
import { logger } from '../utils/logger.ts';
import {
  detectTranscriptLanguage,
  type TranscriptionCallbacks,
  type TranscriptionProvider,
  type TranscriptionSession,
  type TranscriptionSessionOptions,
} from './transcription.provider.ts';

/**
 * Optional adapter for a self-hosted Faster-Whisper WebSocket transcription service.
 * Configure TRANSCRIPTION_PROVIDER=faster-whisper and FASTER_WHISPER_URL=ws://...
 */
export class FasterWhisperProvider implements TranscriptionProvider {
  public readonly name = 'faster-whisper';
  public readonly model = 'whisper-large-v3';
  private readonly endpointUrl: string;

  constructor(endpointUrl = env.FASTER_WHISPER_URL || '') {
    this.endpointUrl = endpointUrl;
  }

  async createSession(
    callbacks: TranscriptionCallbacks,
    options?: TranscriptionSessionOptions
  ): Promise<TranscriptionSession> {
    if (!this.endpointUrl) {
      throw Object.assign(
        new Error('FASTER_WHISPER_URL is not configured for FasterWhisperProvider.'),
        { code: 'PROVIDER_NOT_CONFIGURED' }
      );
    }

    const socket = new WebSocket(this.endpointUrl);
    let closed = false;

    await new Promise<void>((resolve, reject) => {
      const onOpen = () => {
        socket.off('error', onErr);
        socket.send(
          JSON.stringify({
            type: 'config',
            sampleRate: 16000,
            encoding: 'pcm_s16le',
            language: options?.languageHint || 'auto',
          })
        );
        resolve();
      };
      const onErr = (err: Error) => {
        socket.off('open', onOpen);
        reject(err);
      };
      socket.once('open', onOpen);
      socket.once('error', onErr);
    });

    let flushResolver: (() => void) | null = null;
    let lastChunkAt = 0;

    socket.on('message', (raw) => {
      if (closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          isFinal?: boolean;
          text?: string;
          language?: string;
        };
        if (msg.type === 'flushed') {
          flushResolver?.();
          flushResolver = null;
          return;
        }
        if (!msg.text?.trim()) return;
        const lang =
          msg.language || detectTranscriptLanguage(msg.text, options?.languageHint || 'auto');
        if (msg.isFinal) {
          callbacks.onFinal({ text: msg.text.trim(), language: lang });
        } else {
          callbacks.onInterim({ text: msg.text, language: lang });
        }
      } catch (err) {
        logger.warn('Failed to parse Faster-Whisper message', { err });
      }
    });

    socket.on('error', (err) => {
      if (closed) return;
      flushResolver?.();
      flushResolver = null;
      callbacks.onError({
        code: 'FASTER_WHISPER_ERROR',
        message: err.message || 'Faster-Whisper connection error',
        recoverable: false,
      });
    });

    socket.on('close', () => {
      if (closed) return;
      closed = true;
      flushResolver?.();
      flushResolver = null;
      callbacks.onClose();
    });

    return {
      model: this.model,
      sendAudio(base64Pcm16k: string) {
        if (closed || socket.readyState !== WebSocket.OPEN) return;
        lastChunkAt = Date.now();
        socket.send(Buffer.from(base64Pcm16k, 'base64'));
      },
      async flush() {
        if (closed || socket.readyState !== WebSocket.OPEN || lastChunkAt === 0) return;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            flushResolver = null;
            resolve();
          }, 3000);
          flushResolver = () => {
            clearTimeout(timer);
            resolve();
          };
          socket.send(JSON.stringify({ type: 'flush' }));
        });
      },
      async close() {
        if (closed) return;
        closed = true;
        flushResolver?.();
        flushResolver = null;
        if (socket.readyState === WebSocket.OPEN) {
          socket.close(1000, 'Session ended');
        }
      },
    };
  }
}
