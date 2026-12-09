import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { env } from '../config/env.ts';
import { getTranscriptionProvider } from '../providers/index.ts';
import type { TranscriptionProvider, TranscriptionSession } from '../providers/transcription.provider.ts';
import { AUTH_COOKIE_NAME, verifyAuthToken, type AuthTokenPayload } from '../utils/jwt.ts';
import { logger } from '../utils/logger.ts';
import { wsClientMessageSchema, type WsServerMessage } from './protocol.ts';

const MAX_CONCURRENT_SESSIONS_PER_USER = 2;
const MAX_RECORDING_DURATION_MS = 60 * 60 * 1000; // 60 minutes
const MAX_BUFFERED_AMOUNT_BYTES = 512 * 1024;
const HEARTBEAT_INTERVAL_MS = 25_000;

interface AuthenticatedSocket extends WebSocket {
  user?: AuthTokenPayload;
  isAlive?: boolean;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (key) {
      result[key] = decodeURIComponent(val);
    }
  }
  return result;
}

export function validateWebSocketOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return !env.isProduction;

  const host = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
  try {
    const originUrl = new URL(origin);
    if (host && originUrl.host === host) {
      return true;
    }
    if (env.FRONTEND_URL) {
      const allowed = new URL(env.FRONTEND_URL);
      return originUrl.origin === allowed.origin;
    }
    return !env.isProduction;
  } catch {
    return false;
  }
}

export function authenticateWebSocketRequest(req: IncomingMessage): AuthTokenPayload | null {
  const url = new URL(req.url || '/', 'http://localhost');
  const queryToken = url.searchParams.get('token');
  const cookies = parseCookies(req.headers.cookie);
  const token = queryToken || cookies[AUTH_COOKIE_NAME];

  if (!token) return null;
  try {
    return verifyAuthToken(token);
  } catch {
    return null;
  }
}

function sendWs(ws: WebSocket, payload: WsServerMessage): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(payload));
}

export function attachTranscriptionWebSocket(
  httpServer: http.Server,
  providerOverride?: TranscriptionProvider
) {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 128 * 1024,
  });

  const activeUserSessions = new Map<string, number>();

  const incrementUserSessions = (userId: string): boolean => {
    const count = activeUserSessions.get(userId) || 0;
    if (count >= MAX_CONCURRENT_SESSIONS_PER_USER) {
      return false;
    }
    activeUserSessions.set(userId, count + 1);
    return true;
  };

  const decrementUserSessions = (userId: string) => {
    const count = activeUserSessions.get(userId) || 0;
    if (count <= 1) {
      activeUserSessions.delete(userId);
    } else {
      activeUserSessions.set(userId, count - 1);
    }
  };

  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      const sock = client as AuthenticatedSocket;
      if (sock.isAlive === false) {
        sock.terminate();
        continue;
      }
      sock.isAlive = false;
      sock.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);

  wss.on('close', () => {
    clearInterval(heartbeat);
  });

  httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (pathname !== '/ws/transcribe') {
      return;
    }

    if (!validateWebSocketOrigin(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const user = authenticateWebSocketRequest(req);
    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      const authWs = ws as AuthenticatedSocket;
      authWs.user = user;
      wss.emit('connection', authWs, req);
    });
  });

  wss.on('connection', (ws: AuthenticatedSocket) => {
    const user = ws.user;
    if (!user) {
      ws.close(1008, 'Unauthorized');
      return;
    }

    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const provider = providerOverride || getTranscriptionProvider();
    let session: TranscriptionSession | null = null;
    let sessionId: string | null = null;
    let isPaused = false;
    let sessionRegistered = false;
    let activeElapsedMs = 0;
    let lastResumeMs = 0;
    let lastSegmentEndSec = 0;
    let maxDurationTimer: NodeJS.Timeout | null = null;
    let cleanedUp = false;

    const getCurrentActiveSeconds = () => {
      const running = !isPaused && lastResumeMs > 0 ? Date.now() - lastResumeMs : 0;
      return Math.max(0, (activeElapsedMs + running) / 1000);
    };

    const cleanupSession = async () => {
      if (cleanedUp) return;
      cleanedUp = true;

      if (maxDurationTimer) {
        clearTimeout(maxDurationTimer);
        maxDurationTimer = null;
      }
      if (sessionRegistered) {
        decrementUserSessions(user.sub);
        sessionRegistered = false;
      }
      if (session) {
        const s = session;
        session = null;
        await s.close();
      }
    };

    sendWs(ws, {
      type: 'connection.status',
      status: 'connected',
      provider: provider.name,
      model: provider.model,
    });

    ws.on('message', async (raw) => {
      let json: unknown;
      try {
        json = JSON.parse(raw.toString());
      } catch {
        sendWs(ws, {
          type: 'recording.error',
          code: 'INVALID_JSON',
          message: 'WebSocket message must be valid JSON.',
          recoverable: true,
        });
        return;
      }

      const parsed = wsClientMessageSchema.safeParse(json);
      if (!parsed.success) {
        sendWs(ws, {
          type: 'recording.error',
          code: 'INVALID_MESSAGE',
          message: parsed.error.issues[0]?.message || 'Malformed WebSocket message.',
          recoverable: true,
        });
        return;
      }

      const msg = parsed.data;

      if (msg.type === 'session.start') {
        if (session) {
          sendWs(ws, {
            type: 'recording.error',
            code: 'SESSION_ALREADY_ACTIVE',
            message: 'A transcription session is already active on this connection.',
            recoverable: true,
          });
          return;
        }

        if (!incrementUserSessions(user.sub)) {
          sendWs(ws, {
            type: 'recording.error',
            code: 'CONCURRENT_SESSION_LIMIT',
            message: 'Maximum concurrent transcription sessions reached for your account.',
            recoverable: false,
          });
          return;
        }
        sessionRegistered = true;

        try {
          sessionId = crypto.randomUUID();
          cleanedUp = false;
          isPaused = false;
          activeElapsedMs = 0;
          lastResumeMs = Date.now();
          lastSegmentEndSec = 0;

          session = await provider.createSession(
            {
              onInterim: (evt) => {
                sendWs(ws, {
                  type: 'transcription.interim',
                  text: evt.text,
                  language: evt.language,
                  startTime: lastSegmentEndSec,
                });
              },
              onFinal: (evt) => {
                const startTime = lastSegmentEndSec;
                const currentSec = getCurrentActiveSeconds();
                const endTime = Math.max(currentSec, startTime + 0.5);
                lastSegmentEndSec = endTime;
                sendWs(ws, {
                  type: 'transcription.final',
                  segmentId: crypto.randomUUID(),
                  text: evt.text,
                  language: evt.language || 'auto',
                  startTime: Number(startTime.toFixed(2)),
                  endTime: Number(endTime.toFixed(2)),
                });
              },
              onError: (err) => {
                sendWs(ws, {
                  type: 'recording.error',
                  code: err.code,
                  message: err.message,
                  recoverable: err.recoverable,
                });
              },
              onClose: () => {
                void cleanupSession();
              },
            },
            { languageHint: msg.languageHint }
          );

          maxDurationTimer = setTimeout(() => {
            sendWs(ws, {
              type: 'recording.error',
              code: 'MAX_DURATION_REACHED',
              message: 'Maximum 60-minute session duration reached.',
              recoverable: false,
            });
            void cleanupSession();
          }, MAX_RECORDING_DURATION_MS);

          sendWs(ws, {
            type: 'recording.started',
            sessionId,
            model: session.model || provider.model,
            startedAt: new Date().toISOString(),
          });
        } catch (err) {
          decrementUserSessions(user.sub);
          sessionRegistered = false;
          session = null;
          const code =
            err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
              ? err.code
              : 'PROVIDER_CONNECT_FAILED';
          const message =
            err instanceof Error ? err.message : 'Failed to initialize live transcription session.';
          logger.error('Failed to start transcription session', { userId: user.sub, code, message });
          sendWs(ws, {
            type: 'recording.error',
            code,
            message,
            recoverable: false,
          });
        }
        return;
      }

      if (msg.type === 'audio.chunk') {
        if (!session || isPaused) return;
        if (ws.bufferedAmount > MAX_BUFFERED_AMOUNT_BYTES) {
          sendWs(ws, {
            type: 'recording.error',
            code: 'BACKPRESSURE_LIMIT',
            message: 'Audio stream buffer saturated; slowing down chunk processing.',
            recoverable: true,
          });
          return;
        }
        try {
          session.sendAudio(msg.audio);
        } catch (err) {
          logger.error('Error forwarding audio chunk', { userId: user.sub, err });
          sendWs(ws, {
            type: 'recording.error',
            code: 'AUDIO_FORWARD_ERROR',
            message: 'Unable to forward audio chunk to transcription engine.',
            recoverable: true,
          });
        }
        return;
      }

      if (msg.type === 'session.pause') {
        if (!session || isPaused) return;
        isPaused = true;
        if (lastResumeMs > 0) {
          activeElapsedMs += Date.now() - lastResumeMs;
          lastResumeMs = 0;
        }
        session.pause?.();
        if (sessionId) {
          sendWs(ws, { type: 'recording.paused', sessionId });
        }
        return;
      }

      if (msg.type === 'session.resume') {
        if (!session || !isPaused) return;
        isPaused = false;
        lastResumeMs = Date.now();
        session.resume?.();
        if (sessionId) {
          sendWs(ws, { type: 'recording.resumed', sessionId });
        }
        return;
      }

      if (msg.type === 'session.stop') {
        const durationSeconds = Math.round(getCurrentActiveSeconds());
        const finishedId = sessionId || '';
        if (session?.flush) {
          try {
            await session.flush();
          } catch (err) {
            logger.warn('Error flushing transcription session on stop', { userId: user.sub, err });
          }
        }
        await cleanupSession();
        sendWs(ws, {
          type: 'recording.completed',
          sessionId: finishedId,
          durationSeconds,
        });
      }
    });

    ws.on('close', () => {
      void cleanupSession();
    });

    ws.on('error', (err) => {
      logger.warn('WebSocket client error', { userId: user.sub, err });
      void cleanupSession();
    });
  });

  return wss;
}
