import { env } from '../config/env.ts';
import { GeminiTranscriptionProvider } from './gemini.provider.ts';
import { FasterWhisperProvider } from './faster-whisper.provider.ts';
import type { TranscriptionProvider } from './transcription.provider.ts';

export function getTranscriptionProvider(): TranscriptionProvider {
  if (env.TRANSCRIPTION_PROVIDER === 'faster-whisper') {
    return new FasterWhisperProvider();
  }
  return new GeminiTranscriptionProvider();
}
