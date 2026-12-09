import { env } from '../config/env.ts';
import { GeminiTranscriptionProvider } from './gemini.provider.ts';
import { FasterWhisperProvider } from './faster-whisper.provider.ts';
import { GroqWhisperProvider } from './groq.provider.ts';
import type { TranscriptionProvider } from './transcription.provider.ts';

export function getTranscriptionProvider(): TranscriptionProvider {
  if (env.TRANSCRIPTION_PROVIDER === 'faster-whisper') {
    return new FasterWhisperProvider();
  }
  if (env.TRANSCRIPTION_PROVIDER === 'groq') {
    return new GroqWhisperProvider();
  }
  return new GeminiTranscriptionProvider();
}
