# VoxScript

VoxScript is a real-time multilingual Speech-to-Text SaaS web application built with React, TypeScript, Express, WebSockets, Prisma, PostgreSQL, and the Google Gemini Live API (`@google/genai`). Users can speak naturally—including mixing Hindi and English within the same sentence—view live interim and finalized transcription streams, persist transcripts in PostgreSQL, and manage their archive with full CRUD and export workflows.

---

## Features

- **Real-Time Multilingual Streaming Transcription**: Captures 16 kHz mono PCM microphone audio via `AudioWorkletNode` (with `ScriptProcessorNode` fallback) and streams chunks continuously over an authenticated WebSocket (`/ws/transcribe`) to the server-side Gemini Live API.
- **Hindi-English Code-Switching**: Supports automatic language detection and mixed Hindi + English dictation (`hi-en`) alongside single-language modes.
- **Provider Abstraction**: Clean `TranscriptionProvider` interface with `GeminiTranscriptionProvider` (`gemini-3.5-transcribe-live` default, configurable via `GEMINI_MODEL`) and an optional `FasterWhisperProvider` adapter for self-hosted deployments.
- **Live Dictation Workspace**: Live waveform visualizer, tabular session timer, Start / Pause / Resume / Stop controls, distinct muted interim text vs. crisp finalized text, word/character counters, copy, TXT download, and timestamped SRT export.
- **PostgreSQL Persistence & Full CRUD**: Normalized Prisma schema (`users`, `transcriptions`, `transcript_segments`) with cascading deletes, B-tree indexes, and a PostgreSQL GIN full-text search index.
- **Dashboard & History Archive**: Tabular KPI cards, recent activity, debounced search, date filtering, sorting, pagination, bulk selection/deletion, and inline editing.
- **Security**: HTTP-only `Secure; SameSite=None; Partitioned` JWT cookies + in-memory Bearer fallback, CSRF origin/header validation, bcrypt password hashing, per-user ownership checks on every resource, rate limiting, Helmet headers, and strict server-side isolation of `GEMINI_API_KEY`.

---

## Screenshots

The repository includes all six production screens (`/`, `/dashboard`, `/workspace`, `/history`, `/history/:id`, `/settings`) supporting both light and dark themes. Capture live workspace screenshots after connecting `DATABASE_URL` and `GEMINI_API_KEY`:

- **Landing & Authentication**: Split product showcase and validated Sign In / Create Account panel.
- **Dashboard Overview**: Tabular KPI summary cards and recent transcription list.
- **Live Transcription Workspace**: Audio waveform, transport controls, interim/final streaming canvas, and TXT/SRT export actions.
- **History & Detail Views**: Paginated table (mobile card view on small screens) and inline transcript editor.

---

## Technology Stack

**Frontend**
- React 19, TypeScript, Vite 8
- Tailwind CSS v4 (Plus Jakarta Sans, DM Sans, JetBrains Mono)
- React Router v7, TanStack Query v5
- React Hook Form + Zod, Lucide React

**Backend**
- Node.js 22, TypeScript (`tsx`), Express 4
- WebSocket (`ws`)
- Prisma ORM v6 + PostgreSQL
- `@google/genai` (`v1beta` Live API)
- JWT (`jsonwebtoken`), `bcryptjs`, `helmet`, `cors`, `express-rate-limit`, `zod`

**Testing**
- Vitest, Supertest, Testing Library (`@testing-library/react`, `@testing-library/jest-dom`), jsdom

---

## Architecture Diagram

```text
+-----------------------------------------------------------------------+
| Browser (React + Vite)                                                |
|  - getUserMedia -> AudioWorklet (16kHz Int16 PCM)                     |
|  - WebSocket Client (/ws/transcribe)                                  |
|  - REST Client (TanStack Query + React Hook Form)                     |
+-----------------------+------------------------------+----------------+
                        | HTTPS REST                   | WSS Audio Stream
                        v                              v
+-----------------------------------------------------------------------+
| Node.js + Express + ws Server (Port 3000)                             |
|  - Auth, CSRF, Rate Limit, Zod Validation, Ownership Checks           |
|  - WebSocket Session Manager (Backpressure, Concurrency Cap, Clock)   |
|  - TranscriptionProvider Abstraction                                  |
+-----------------------+------------------------------+----------------+
                        | Prisma ORM                   | @google/genai
                        v                              v
+-------------------------------+      +--------------------------------+
| PostgreSQL (Neon / Cloud SQL) |      | Gemini Live API (v1beta)       |
|  - users                      |      |  - gemini-3.5-transcribe-live  |
|  - transcriptions (GIN FTS)   |      |  - or FasterWhisperProvider    |
|  - transcript_segments        |      +--------------------------------+
+-------------------------------+
```

---

## Folder Structure

```text
├── prisma/
│   ├── schema.prisma
│   └── migrations/
├── server/
│   ├── config/          # Env validation and Prisma singleton
│   ├── controllers/     # HTTP request/response handlers
│   ├── middleware/      # Auth, CSRF, rate limit, validation, error handling
│   ├── providers/       # TranscriptionProvider, Gemini, FasterWhisper
│   ├── repositories/    # Parameterized Prisma data access
│   ├── routes/          # Express routers
│   ├── services/        # Business logic & ownership authorization
│   ├── utils/           # JWT, bcrypt, logger, text metrics, errors
│   ├── validators/      # Zod schemas
│   ├── websocket/       # Authenticated /ws/transcribe protocol & server
│   └── app.ts           # Express app factory
├── src/
│   ├── components/      # Reusable UI primitives & ErrorBoundary
│   ├── context/         # Auth, Theme, Toast providers
│   ├── hooks/           # useLiveTranscription WebSocket + audio hook
│   ├── layouts/         # Responsive AppLayout with sidebar
│   ├── lib/             # API client, PCM audio resampling, SRT/utils
│   ├── pages/           # Landing/Auth, Dashboard, Workspace, History, Detail, Settings
│   └── types/           # Shared TypeScript contracts
├── tests/
│   ├── backend/         # Supertest REST + WebSocket integration tests
│   └── frontend/        # RTL component & audio/utility unit tests
├── server.ts            # Full-stack entrypoint (Vite dev / static prod + WS)
├── Dockerfile
└── .env.example
```

---

## Installation & Running Locally

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your credentials:

```bash
cp .env.example .env
```

| Variable | Description | Default |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string (Neon/Cloud SQL/local) | — |
| `JWT_SECRET` | Secret for signing HS256 JWT tokens (32+ chars) | Ephemeral dev key |
| `COOKIE_SECRET` | Secret for cookie signing | Ephemeral dev key |
| `GEMINI_API_KEY` | Server-side Google Gemini API key | — |
| `GEMINI_MODEL` | Live transcription model ID | `gemini-3.5-transcribe-live` |
| `TRANSCRIPTION_PROVIDER` | `gemini` or `faster-whisper` | `gemini` |
| `FASTER_WHISPER_URL` | Optional self-hosted Faster-Whisper WS URL | `""` |
| `PORT` | HTTP/WebSocket listening port | `3000` |
| `NODE_ENV` | `development`, `production`, or `test` | `development` |
| `FRONTEND_URL` | Allowed CORS origin in production | `http://localhost:3000` |
| `LOG_LEVEL` | `debug`, `info`, `warn`, `error` | `info` |

### 3. Database Setup & Migrations

```bash
npx prisma generate
npx prisma migrate deploy
```

### 4. Start Development Server

```bash
npm run dev
```

The server listens on `http://localhost:3000`, serving both `/api/*`, `/ws/transcribe`, and the Vite React frontend.

---

## Testing

Run TypeScript type checking, production build, and the automated Vitest suite:

```bash
npm run lint
npm run build
npm test
```

---

## REST API Documentation

- `GET /api/health` — Liveness probe (`200 OK`).
- `GET /api/health/ready` — PostgreSQL readiness probe (`200` or `503`).
- `POST /api/auth/register` — Create user account (`name`, `email`, `password`).
- `POST /api/auth/login` — Authenticate and set HTTP-only JWT cookie + token.
- `GET /api/auth/me` — Fetch authenticated user profile.
- `PUT /api/auth/me` — Update profile name and default language.
- `PUT /api/auth/password` — Change password (`currentPassword`, `newPassword`).
- `POST /api/auth/logout` — Clear session cookie.
- `GET /api/dashboard/stats` — User totals (count, duration, words, 7-day activity).
- `GET /api/dashboard/recent` — 6 most recent transcriptions (compact projection).
- `GET /api/transcriptions` — Paginated list (`page`, `limit`, `search`, `date`, `sort`).
- `GET /api/transcriptions/:id` — Full transcript with ordered timestamped segments.
- `POST /api/transcriptions` — Save completed transcript and segments.
- `PUT /api/transcriptions/:id` — Update title, content, language, or status.
- `DELETE /api/transcriptions/:id` — Delete transcript (cascades to segments).

---

## WebSocket Protocol (`/ws/transcribe`)

Authenticate via HTTP-only `voxscript_token` cookie or `?token=<jwt>` query parameter.

**Client → Server**
- `{ "type": "session.start", "languageHint": "auto" }`
- `{ "type": "audio.chunk", "audio": "<base64-pcm16-16khz>", "timestampMs": 12345 }`
- `{ "type": "session.pause" }`
- `{ "type": "session.resume" }`
- `{ "type": "session.stop" }`

**Server → Client**
- `{ "type": "connection.status", "status": "connected", "provider": "gemini", "model": "gemini-3.5-transcribe-live" }`
- `{ "type": "recording.started", "sessionId": "...", "model": "...", "startedAt": "..." }`
- `{ "type": "recording.paused", "sessionId": "..." }`
- `{ "type": "recording.resumed", "sessionId": "..." }`
- `{ "type": "transcription.interim", "text": "...", "language": "hi-en", "startTime": 0 }`
- `{ "type": "transcription.final", "segmentId": "...", "text": "...", "language": "hi-en", "startTime": 0, "endTime": 3.4 }`
- `{ "type": "recording.completed", "sessionId": "...", "durationSeconds": 12 }`
- `{ "type": "recording.error", "code": "...", "message": "...", "recoverable": false }`

---

## Deployment (Google Cloud Run + Neon PostgreSQL)

1. Provision a Neon PostgreSQL database and copy the pooled/direct `DATABASE_URL`.
2. Build and push the container image:

```bash
gcloud builds submit --tag gcr.io/YOUR_PROJECT_ID/voxscript
```

3. Deploy to Cloud Run with WebSocket session timeout and environment secrets:

```bash
gcloud run deploy voxscript \
  --image gcr.io/YOUR_PROJECT_ID/voxscript \
  --platform managed \
  --region asia-east1 \
  --allow-unauthenticated \
  --port 3000 \
  --timeout 3600 \
  --set-env-vars "NODE_ENV=production,GEMINI_MODEL=gemini-3.5-transcribe-live,FRONTEND_URL=https://YOUR_CLOUD_RUN_URL" \
  --set-secrets "DATABASE_URL=DATABASE_URL:latest,JWT_SECRET=JWT_SECRET:latest,COOKIE_SECRET=COOKIE_SECRET:latest,GEMINI_API_KEY=GEMINI_API_KEY:latest"
```

---

## Known Limitations

- In the local AI Studio preview container where `DATABASE_URL` and `GEMINI_API_KEY` are not yet set in Secrets, `/api/health/ready` reports `503 degraded` and database-backed routes return `503` until `DATABASE_URL` is configured and migrations are applied. Similarly, live Gemini streaming requires a valid `GEMINI_API_KEY` on the server.
- No live remote GitHub repository is connected inside this sandbox; milestone commits are created locally in Git and can be pushed once a remote origin is configured.
