import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Transcription, TranscriptSegment, User } from '@prisma/client';

const usersStore = new Map<string, User>();
const transcriptionsStore = new Map<string, Transcription & { segments: TranscriptSegment[] }>();
let idCounter = 1;

vi.mock('../../server/config/database.ts', () => ({
  isDatabaseConfigured: () => true,
  assertDatabaseReady: () => {},
  ensureDatabaseSchema: async () => {},
  checkDatabaseHealth: async () => ({ ok: true }),
  disconnectDatabase: async () => {},
  prisma: {},
}));

vi.mock('../../server/repositories/user.repository.ts', () => ({
  toPublicUser: (user: User) => {
    const { passwordHash: _ph, ...rest } = user;
    return rest;
  },
  userRepository: {
    async findByEmail(email: string) {
      for (const u of usersStore.values()) {
        if (u.email === email.toLowerCase()) return u;
      }
      return null;
    },
    async findById(id: string) {
      return usersStore.get(id) || null;
    },
    async create(data: { name: string; email: string; passwordHash: string }) {
      const id = `user-${idCounter++}`;
      const now = new Date();
      const user: User = {
        id,
        name: data.name,
        email: data.email.toLowerCase(),
        passwordHash: data.passwordHash,
        defaultLanguage: 'auto',
        createdAt: now,
        updatedAt: now,
      };
      usersStore.set(id, user);
      return user;
    },
    async updateProfile(id: string, data: { name: string; defaultLanguage: string }) {
      const existing = usersStore.get(id)!;
      const updated = { ...existing, ...data, updatedAt: new Date() };
      usersStore.set(id, updated);
      return updated;
    },
    async updatePassword(id: string, passwordHash: string) {
      const existing = usersStore.get(id)!;
      const updated = { ...existing, passwordHash, updatedAt: new Date() };
      usersStore.set(id, updated);
      return updated;
    },
  },
}));

vi.mock('../../server/repositories/transcription.repository.ts', () => ({
  transcriptionRepository: {
    async create(input: {
      userId: string;
      title: string;
      content: string;
      language: string;
      durationSeconds: number;
      wordCount: number;
      characterCount: number;
      status: Transcription['status'];
      segments?: Array<{
        text: string;
        startTime: number;
        endTime: number;
        isFinal: boolean;
        language: string;
      }>;
    }) {
      const id = `tx-${idCounter++}`;
      const now = new Date();
      const segments: TranscriptSegment[] = (input.segments || []).map((s, idx) => ({
        id: `seg-${idCounter++}-${idx}`,
        transcriptionId: id,
        text: s.text,
        startTime: s.startTime,
        endTime: s.endTime,
        isFinal: s.isFinal,
        language: s.language,
        createdAt: now,
      }));
      const record = {
        id,
        userId: input.userId,
        title: input.title,
        content: input.content,
        language: input.language,
        durationSeconds: input.durationSeconds,
        wordCount: input.wordCount,
        characterCount: input.characterCount,
        status: input.status,
        createdAt: now,
        updatedAt: now,
        segments,
      };
      transcriptionsStore.set(id, record);
      return record;
    },

    async findPaginatedByUser(filter: {
      userId: string;
      page: number;
      limit: number;
      search?: string;
      date?: string;
      sort: 'newest' | 'oldest';
    }) {
      let items = Array.from(transcriptionsStore.values()).filter(
        (t) => t.userId === filter.userId
      );
      if (filter.search) {
        const q = filter.search.toLowerCase();
        items = items.filter(
          (t) => t.title.toLowerCase().includes(q) || t.content.toLowerCase().includes(q)
        );
      }
      items.sort((a, b) =>
        filter.sort === 'oldest'
          ? a.createdAt.getTime() - b.createdAt.getTime()
          : b.createdAt.getTime() - a.createdAt.getTime()
      );
      const total = items.length;
      const start = (filter.page - 1) * filter.limit;
      return {
        items: items.slice(start, start + filter.limit).map(({ segments: _s, content: _c, ...rest }) => rest),
        total,
        page: filter.page,
        limit: filter.limit,
        totalPages: Math.max(1, Math.ceil(total / filter.limit)),
      };
    },

    async findById(id: string) {
      return transcriptionsStore.get(id) || null;
    },

    async update(id: string, data: Partial<Transcription>) {
      const existing = transcriptionsStore.get(id)!;
      const updated = { ...existing, ...data, updatedAt: new Date() };
      transcriptionsStore.set(id, updated);
      return updated;
    },

    async delete(id: string) {
      const existing = transcriptionsStore.get(id)!;
      transcriptionsStore.delete(id);
      return existing;
    },

    async getStatsByUser(userId: string) {
      const items = Array.from(transcriptionsStore.values()).filter((t) => t.userId === userId);
      return {
        totalTranscriptions: items.length,
        totalDurationSeconds: items.reduce((acc, i) => acc + i.durationSeconds, 0),
        totalWords: items.reduce((acc, i) => acc + i.wordCount, 0),
        recentActivityCount: items.length,
        languagesUsed: Array.from(new Set(items.map((i) => i.language))),
      };
    },

    async findRecentByUser(userId: string, limit = 6) {
      return Array.from(transcriptionsStore.values())
        .filter((t) => t.userId === userId)
        .slice(0, limit)
        .map(({ segments: _s, content: _c, ...rest }) => rest);
    },
  },
}));

const { createApp } = await import('../../server/app.ts');
const app = createApp();

describe('Auth, Authorization, CRUD, and Dashboard REST APIs', () => {
  beforeEach(() => {
    usersStore.clear();
    transcriptionsStore.clear();
    idCounter = 1;
  });

  it('registers a user, enforces duplicate email check, and logs in', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Aarav Patel', email: 'aarav@example.com', password: 'Password123!' });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe('aarav@example.com');
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.token).toBeTruthy();
    expect(res.headers['set-cookie']).toBeDefined();

    const dup = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Aarav', email: 'aarav@example.com', password: 'Password123!' });
    expect(dup.status).toBe(409);

    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'aarav@example.com', password: 'WrongPassword' });
    expect(badLogin.status).toBe(401);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'aarav@example.com', password: 'Password123!' });
    expect(login.status).toBe(200);
    expect(login.body.token).toBeTruthy();
  });

  it('blocks unauthenticated access and CSRF cookie mutations without header', async () => {
    const unauth = await request(app).get('/api/transcriptions');
    expect(unauth.status).toBe(401);

    const reg = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Maya Rao', email: 'maya@example.com', password: 'Password123!' });
    const cookie = reg.headers['set-cookie'];

    const csrfBlocked = await request(app)
      .post('/api/transcriptions')
      .set('Cookie', cookie)
      .send({ title: 'Test', content: 'Hello world' });
    expect(csrfBlocked.status).toBe(403);

    const csrfAllowed = await request(app)
      .post('/api/transcriptions')
      .set('Cookie', cookie)
      .set('X-Requested-With', 'VoxScript')
      .send({ title: 'Valid Call', content: 'Kal morning call hai' });
    expect(csrfAllowed.status).toBe(201);
  });

  it('performs full transcription CRUD, dashboard stats, and blocks cross-user IDOR', async () => {
    const userA = await request(app)
      .post('/api/auth/register')
      .send({ name: 'User A', email: 'a@example.com', password: 'Password123!' });
    const tokenA = userA.body.token as string;

    const userB = await request(app)
      .post('/api/auth/register')
      .send({ name: 'User B', email: 'b@example.com', password: 'Password123!' });
    const tokenB = userB.body.token as string;

    // Create transcription as User A
    const created = await request(app)
      .post('/api/transcriptions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'Product Sync',
        content: 'Kal 10 baje architecture review karenge',
        language: 'hi-en',
        durationSeconds: 45,
        segments: [
          {
            text: 'Kal 10 baje architecture review karenge',
            startTime: 0,
            endTime: 4.5,
            isFinal: true,
            language: 'hi-en',
          },
        ],
      });
    expect(created.status).toBe(201);
    const txId = created.body.transcription.id as string;
    expect(created.body.transcription.wordCount).toBe(6);

    // User B cannot view, update, or delete User A's transcription
    const idorGet = await request(app)
      .get(`/api/transcriptions/${txId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(idorGet.status).toBe(403);

    const idorUpdate = await request(app)
      .put(`/api/transcriptions/${txId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ title: 'Hacked' });
    expect(idorUpdate.status).toBe(403);

    const idorDelete = await request(app)
      .delete(`/api/transcriptions/${txId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(idorDelete.status).toBe(403);

    // User A retrieves list, detail, and dashboard stats
    const list = await request(app)
      .get('/api/transcriptions?search=Product')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);

    const stats = await request(app)
      .get('/api/dashboard/stats')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(stats.status).toBe(200);
    expect(stats.body.totalTranscriptions).toBe(1);
    expect(stats.body.totalDurationSeconds).toBe(45);
    expect(stats.body.totalWords).toBe(6);

    // User A updates transcription
    const updated = await request(app)
      .put(`/api/transcriptions/${txId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ title: 'Updated Sync', content: 'Updated multilingual content here' });
    expect(updated.status).toBe(200);
    expect(updated.body.transcription.title).toBe('Updated Sync');
    expect(updated.body.transcription.wordCount).toBe(4);

    // User A deletes transcription
    const deleted = await request(app)
      .delete(`/api/transcriptions/${txId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(deleted.status).toBe(200);

    const afterDelete = await request(app)
      .get(`/api/transcriptions/${txId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(afterDelete.status).toBe(404);
  });
});
