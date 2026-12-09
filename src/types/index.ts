export interface User {
  id: string;
  name: string;
  email: string;
  defaultLanguage?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface TranscriptSegment {
  id: string;
  transcriptionId?: string;
  text: string;
  startTime: number;
  endTime: number;
  isFinal: boolean;
  language: string;
  createdAt?: string;
}

export type TranscriptionStatus = 'DRAFT' | 'COMPLETED' | 'ARCHIVED';

export interface Transcription {
  id: string;
  userId: string;
  title: string;
  content: string;
  language: string;
  durationSeconds: number;
  wordCount: number;
  characterCount: number;
  status: TranscriptionStatus;
  segments?: TranscriptSegment[];
  createdAt: string;
  updatedAt: string;
}

export interface DashboardStats {
  totalTranscriptions: number;
  totalDurationSeconds: number;
  totalWords: number;
  recentActivityCount: number;
  languagesUsed: string[];
}

export interface PaginatedTranscriptions {
  items: Transcription[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export type RecordingState = 'idle' | 'connecting' | 'recording' | 'paused' | 'stopping' | 'error';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export type WsClientMessage =
  | { type: 'session.start'; languageHint?: string }
  | { type: 'audio.chunk'; audio: string; timestampMs?: number }
  | { type: 'session.pause' }
  | { type: 'session.resume' }
  | { type: 'session.stop' };

export type WsServerMessage =
  | { type: 'connection.status'; status: ConnectionState; provider?: string; model?: string; message?: string }
  | { type: 'recording.started'; sessionId: string; model: string; startedAt: string }
  | { type: 'recording.paused'; sessionId: string }
  | { type: 'recording.resumed'; sessionId: string }
  | { type: 'transcription.interim'; text: string; language?: string; startTime?: number }
  | { type: 'transcription.final'; segmentId: string; text: string; language: string; startTime: number; endTime: number }
  | { type: 'recording.completed'; sessionId: string; durationSeconds: number }
  | { type: 'recording.error'; code: string; message: string; recoverable?: boolean };
