export interface TranscriptionInterimEvent {
  text: string;
  language?: string;
}

export interface TranscriptionFinalEvent {
  text: string;
  language?: string;
}

export interface TranscriptionErrorEvent {
  code: string;
  message: string;
  recoverable?: boolean;
}

export interface TranscriptionCallbacks {
  onInterim: (event: TranscriptionInterimEvent) => void;
  onFinal: (event: TranscriptionFinalEvent) => void;
  onError: (error: TranscriptionErrorEvent) => void;
  onClose: () => void;
}

export interface TranscriptionSessionOptions {
  languageHint?: string;
}

export interface TranscriptionSession {
  readonly model?: string;
  sendAudio(base64Pcm16k: string): void;
  pause?(): void;
  resume?(): void;
  flush?(): Promise<void>;
  close(): Promise<void>;
}

export interface TranscriptionProvider {
  readonly name: string;
  readonly model: string;
  createSession(
    callbacks: TranscriptionCallbacks,
    options?: TranscriptionSessionOptions
  ): Promise<TranscriptionSession>;
}

export function detectTranscriptLanguage(text: string, fallback = 'auto'): string {
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const hasLatin = /[A-Za-z]/.test(text);

  if (hasDevanagari && hasLatin) return 'hi-en';
  if (hasDevanagari) return 'hi';
  if (hasLatin) {
    // Detect common Hinglish Romanized markers alongside English
    const hinglishHints = /\b(hai|hain|kar|karna|kya|baje|kal|aaj|nahi|haan|theek|acha|achha|mera|meri|hum|aap|kaise|kab|kyun|yaar|bhai)\b/i;
    if (hinglishHints.test(text)) return 'hi-en';
    return 'en';
  }
  return fallback;
}
