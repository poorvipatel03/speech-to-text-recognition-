import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket, { type WebSocketServer } from 'ws';
import { signAuthToken } from '../../server/utils/jwt.ts';
import { attachTranscriptionWebSocket } from '../../server/websocket/transcription.ws.ts';
import type {
  TranscriptionCallbacks,
  TranscriptionProvider,
  TranscriptionSession,
} from '../../server/providers/transcription.provider.ts';
import {
  classifyGeminiLiveError,
  computePcmRms,
  GeminiTranscriptionProvider,
  wrapPcm16kAsWav,
} from '../../server/providers/gemini.provider.ts';
import { GroqWhisperProvider } from '../../server/providers/groq.provider.ts';

function createMessageQueue(ws: WebSocket) {
  const queue: Record<string, unknown>[] = [];
  const waiters: Array<(msg: Record<string, unknown>) => void> = [];

  ws.on('message', (data) => {
    const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
    const waiter = waiters.shift();
    if (waiter) {
      waiter(parsed);
    } else {
      queue.push(parsed);
    }
  });

  return () =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const queued = queue.shift();
      if (queued) {
        resolve(queued);
        return;
      }
      const timer = setTimeout(() => {
        reject(new Error('Timed out waiting for WebSocket message'));
      }, 3000);
      waiters.push((msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
    });
}

describe('WebSocket Authentication, Streaming Protocol, and Provider Error Handling', () => {
  let server: http.Server;
  let wss: WebSocketServer;
  let port: number;
  const closeSpy = vi.fn(async () => {});
  let shouldThrowOnConnect = false;
  let lastCallbacks: TranscriptionCallbacks | null = null;

  const mockProvider: TranscriptionProvider = {
    name: 'gemini',
    model: 'gemini-3.5-transcribe-live',
    async createSession(callbacks): Promise<TranscriptionSession> {
      if (shouldThrowOnConnect) {
        throw Object.assign(new Error('Provider auth failed'), { code: 'GEMINI_KEY_MISSING' });
      }
      lastCallbacks = callbacks;
      return {
        sendAudio: () => {
          callbacks.onInterim({ text: 'Kal meeting', language: 'hi-en' });
          callbacks.onFinal({ text: 'Kal meeting 10 AM par hai', language: 'hi-en' });
        },
        close: closeSpy,
      };
    },
  };

  beforeAll(async () => {
    server = http.createServer();
    wss = attachTranscriptionWebSocket(server, mockProvider);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
  });

  afterAll(async () => {
    wss.clients.forEach((client) => client.terminate());
    wss.close();
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('rejects unauthenticated WebSocket connections with 401', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/transcribe`);
    const statusCode = await new Promise<number | undefined>((resolve) => {
      ws.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode);
      });
      ws.on('error', () => {});
    });
    expect(statusCode).toBe(401);
  });

  it('validates malformed WebSocket messages and streams interim/final transcription', async () => {
    shouldThrowOnConnect = false;
    closeSpy.mockClear();
    const token = signAuthToken({ sub: 'u-1', email: 'u1@example.com', name: 'User One' });
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/transcribe?token=${token}`);
    const nextMsg = createMessageQueue(ws);

    const statusMsg = await nextMsg();
    expect(statusMsg.type).toBe('connection.status');
    expect(statusMsg.status).toBe('connected');

    ws.send('not-json');
    const jsonErr = await nextMsg();
    expect(jsonErr.type).toBe('recording.error');
    expect(jsonErr.code).toBe('INVALID_JSON');

    ws.send(JSON.stringify({ type: 'session.start', languageHint: 'hi-en' }));
    const started = await nextMsg();
    expect(started.type).toBe('recording.started');

    ws.send(
      JSON.stringify({ type: 'audio.chunk', audio: Buffer.from([1, 2, 3, 4]).toString('base64') })
    );
    const interim = await nextMsg();
    expect(interim.type).toBe('transcription.interim');
    expect(interim.text).toBe('Kal meeting');

    const final = await nextMsg();
    expect(final.type).toBe('transcription.final');
    expect(final.text).toBe('Kal meeting 10 AM par hai');
    expect(final.language).toBe('hi-en');

    ws.send(JSON.stringify({ type: 'session.pause' }));
    const paused = await nextMsg();
    expect(paused.type).toBe('recording.paused');

    ws.send(JSON.stringify({ type: 'session.resume' }));
    const resumed = await nextMsg();
    expect(resumed.type).toBe('recording.resumed');

    ws.send(JSON.stringify({ type: 'session.stop' }));
    const completed = await nextMsg();
    expect(completed.type).toBe('recording.completed');
    expect(closeSpy).toHaveBeenCalledTimes(1);

    ws.close();
  });

  it('handles provider connection errors and unexpected client disconnects cleanly', async () => {
    const token = signAuthToken({ sub: 'u-2', email: 'u2@example.com', name: 'User Two' });

    shouldThrowOnConnect = true;
    const wsErr = new WebSocket(`ws://127.0.0.1:${port}/ws/transcribe?token=${token}`);
    const nextErrMsg = createMessageQueue(wsErr);
    await nextErrMsg(); // connection.status
    wsErr.send(JSON.stringify({ type: 'session.start' }));
    const errMsg = await nextErrMsg();
    expect(errMsg.type).toBe('recording.error');
    expect(errMsg.code).toBe('GEMINI_KEY_MISSING');
    wsErr.close();

    shouldThrowOnConnect = false;
    closeSpy.mockClear();
    const wsDrop = new WebSocket(`ws://127.0.0.1:${port}/ws/transcribe?token=${token}`);
    const nextDropMsg = createMessageQueue(wsDrop);
    await nextDropMsg(); // connection.status
    wsDrop.send(JSON.stringify({ type: 'session.start' }));
    await nextDropMsg(); // recording.started

    lastCallbacks?.onError({ code: 'UPSTREAM_DROP', message: 'Upstream reset', recoverable: true });
    const streamErr = await nextDropMsg();
    expect(streamErr.code).toBe('UPSTREAM_DROP');

    wsDrop.terminate();
    await new Promise((r) => setTimeout(r, 50));
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('GeminiTranscriptionProvider throws clear GEMINI_KEY_MISSING error when key is absent', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const provider = new GeminiTranscriptionProvider();
    await expect(
      provider.createSession({
        onInterim: () => {},
        onFinal: () => {},
        onError: () => {},
        onClose: () => {},
      })
    ).rejects.toMatchObject({ code: 'GEMINI_KEY_MISSING' });
    if (prevKey) process.env.GEMINI_API_KEY = prevKey;
  });

  it('classifies upstream Gemini Live billing, auth, quota, and model errors cleanly', () => {
    expect(
      classifyGeminiLiveError(
        new Error(
          'Live connection closed before setup completed (code 1008): The Gemini API free tier is not available for this project. To use the Gemini API, please set up billing to upgrade to the '
        ),
        'gemini-3.5-transcribe-live'
      )
    ).toMatchObject({
      code: 'BILLING_REQUIRED',
    });

    expect(
      classifyGeminiLiveError(new Error('PERMISSION_DENIED (403)'), 'gemini-3.5-transcribe-live')
    ).toMatchObject({
      code: 'GEMINI_AUTH_ERROR',
    });

    expect(
      classifyGeminiLiveError(new Error('RESOURCE_EXHAUSTED 429'), 'gemini-3.5-transcribe-live')
    ).toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });

    expect(
      classifyGeminiLiveError(new Error('NOT_FOUND 404'), 'gemini-3.5-transcribe-live')
    ).toMatchObject({
      code: 'MODEL_NOT_FOUND',
    });
  });

  it('wraps 16kHz PCM audio into valid RIFF/WAV headers and computes RMS correctly', () => {
    const silent = Buffer.alloc(3200);
    const wav = wrapPcm16kAsWav(silent);
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(wav.length).toBe(44 + silent.length);
    expect(computePcmRms(silent)).toBe(0);

    const loud = Buffer.alloc(3200);
    for (let i = 0; i < 1600; i++) {
      loud.writeInt16LE(16384, i * 2);
    }
    expect(computePcmRms(loud)).toBeCloseTo(0.5, 2);
  });

  it('GroqWhisperProvider throws clear GROQ_KEY_MISSING error when key is absent', async () => {
    const prevKey = process.env.GROQ_API_KEY;
    delete process.env.GROQ_API_KEY;
    const provider = new GroqWhisperProvider();
    await expect(
      provider.createSession({
        onInterim: () => {},
        onFinal: () => {},
        onError: () => {},
        onClose: () => {},
      })
    ).rejects.toMatchObject({ code: 'GROQ_KEY_MISSING' });
    if (prevKey) process.env.GROQ_API_KEY = prevKey;
  });
});
