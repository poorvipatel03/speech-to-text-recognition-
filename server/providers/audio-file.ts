import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.ts';
import { logger } from '../utils/logger.ts';
import { AppError } from '../utils/errors.ts';
import { classifyGeminiLiveError } from './gemini.provider.ts';
import { resolveGroqWhisperModel, transcribeAudioWithGroq } from './groq.provider.ts';
import { FasterWhisperProvider } from './faster-whisper.provider.ts';
import { detectTranscriptLanguage } from './transcription.provider.ts';

export interface TranscribeAudioFileInput {
  audioBase64: string;
  mimeType: string;
  filename: string;
  languageHint?: string;
}

export interface TranscribeAudioFileResult {
  text: string;
  language: string;
  provider: string;
  model: string;
}

async function transcribeWavViaFasterWhisper(
  wavBuffer: Buffer,
  languageHint?: string
): Promise<TranscribeAudioFileResult> {
  const endpointUrl = (process.env.FASTER_WHISPER_URL || env.FASTER_WHISPER_URL || '').trim();
  if (!endpointUrl) {
    throw new AppError(
      'FASTER_WHISPER_URL is not configured on the server.',
      503,
      'PROVIDER_NOT_CONFIGURED'
    );
  }

  // Strip 44-byte RIFF WAV header when present to extract 16kHz PCM16LE frames
  const pcmBuffer =
    wavBuffer.length > 44 && wavBuffer.subarray(0, 4).toString('ascii') === 'RIFF'
      ? wavBuffer.subarray(44)
      : wavBuffer;

  const provider = new FasterWhisperProvider(endpointUrl);
  const collected: string[] = [];
  let detectedLang = languageHint || 'auto';

  const session = await provider.createSession(
    {
      onInterim: (evt) => {
        if (evt.text.trim()) collected.push(evt.text.trim());
        if (evt.language) detectedLang = evt.language;
      },
      onFinal: (evt) => {
        if (evt.text.trim()) collected.push(evt.text.trim());
        if (evt.language) detectedLang = evt.language;
      },
      onError: (err) => {
        logger.warn('Faster-Whisper audio file error', { err });
      },
      onClose: () => {},
    },
    { languageHint }
  );

  try {
    const chunkBytes = 16000;
    for (let offset = 0; offset < pcmBuffer.length; offset += chunkBytes) {
      const slice = pcmBuffer.subarray(offset, offset + chunkBytes);
      session.sendAudio(slice.toString('base64'));
    }
    // Pad trailing silence so chunked servers flush the final buffered utterance
    const padBytes = 48000;
    session.sendAudio(Buffer.alloc(padBytes).toString('base64'));
    await new Promise((r) => setTimeout(r, 2500));
  } finally {
    await session.close();
  }

  const text = collected.join(' ').trim();
  return {
    text,
    language: detectTranscriptLanguage(text, detectedLang),
    provider: 'faster-whisper',
    model: provider.model,
  };
}

export async function transcribeUploadedAudio(
  input: TranscribeAudioFileInput
): Promise<TranscribeAudioFileResult> {
  const audioBuffer = Buffer.from(input.audioBase64, 'base64');
  if (audioBuffer.length === 0) {
    throw new AppError('Uploaded audio buffer is empty.', 400, 'EMPTY_AUDIO');
  }

  const activeProvider = process.env.TRANSCRIPTION_PROVIDER || env.TRANSCRIPTION_PROVIDER;
  const groqKey = (process.env.GROQ_API_KEY || env.GROQ_API_KEY)?.trim();
  const geminiKey = (process.env.GEMINI_API_KEY || env.GEMINI_API_KEY)?.trim();

  if (activeProvider === 'groq' || (!geminiKey && groqKey)) {
    const res = await transcribeAudioWithGroq({
      audioBuffer,
      mimeType: input.mimeType,
      filename: input.filename,
      languageHint: input.languageHint,
      apiKey: groqKey,
    });
    return {
      text: res.text,
      language: res.language,
      provider: 'groq',
      model: resolveGroqWhisperModel(),
    };
  }

  if (activeProvider === 'faster-whisper') {
    return transcribeWavViaFasterWhisper(audioBuffer, input.languageHint);
  }

  if (!geminiKey || geminiKey === 'MY_GEMINI_API_KEY') {
    throw new AppError(
      'No transcription API key is configured. Add GEMINI_API_KEY or GROQ_API_KEY in server Secrets.',
      503,
      'GEMINI_KEY_MISSING'
    );
  }

  const ai = new GoogleGenAI({
    apiKey: geminiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const prompt =
    input.languageHint === 'hi'
      ? 'Transcribe the spoken Hindi audio verbatim in Devanagari script. Output only the spoken transcript text.'
      : input.languageHint === 'en'
        ? 'Transcribe the spoken English audio verbatim. Output only the spoken transcript text.'
        : 'Transcribe the spoken audio verbatim, preserving natural Hindi and English code-switching where spoken. Output only the exact spoken transcript text.';

  const candidates = ['gemini-3.5-transcribe', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastErr: { code: string; message: string } | null = null;

  for (const model of candidates) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: input.mimeType || 'audio/wav',
                data: input.audioBase64,
              },
            },
            { text: prompt },
          ],
        },
      });
      const text = (response.text || '').trim();
      return {
        text,
        language: detectTranscriptLanguage(text, input.languageHint || 'auto'),
        provider: 'gemini',
        model,
      };
    } catch (err) {
      const classified = classifyGeminiLiveError(err, model);
      lastErr = classified;
      if (classified.code === 'GEMINI_AUTH_ERROR') {
        throw new AppError(classified.message, 401, classified.code);
      }
    }
  }

  if (groqKey) {
    const res = await transcribeAudioWithGroq({
      audioBuffer,
      mimeType: input.mimeType,
      filename: input.filename,
      languageHint: input.languageHint,
      apiKey: groqKey,
    });
    return {
      text: res.text,
      language: res.language,
      provider: 'groq',
      model: resolveGroqWhisperModel(),
    };
  }

  throw new AppError(
    lastErr?.message || 'Unable to transcribe uploaded audio with the configured provider.',
    lastErr?.code === 'BILLING_REQUIRED' ? 402 : 502,
    lastErr?.code || 'TRANSCRIPTION_FAILED'
  );
}
