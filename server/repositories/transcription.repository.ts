import { Prisma, type TranscriptionStatus } from '@prisma/client';
import { ensureDatabaseSchema, prisma } from '../config/database.ts';

export interface CreateTranscriptionRecordInput {
  userId: string;
  title: string;
  content: string;
  language: string;
  durationSeconds: number;
  wordCount: number;
  characterCount: number;
  status: TranscriptionStatus;
  segments?: Array<{
    text: string;
    startTime: number;
    endTime: number;
    isFinal: boolean;
    language: string;
  }>;
}

export interface ListTranscriptionsFilter {
  userId: string;
  page: number;
  limit: number;
  search?: string;
  date?: string;
  sort: 'newest' | 'oldest';
}

export const transcriptionRepository = {
  async create(input: CreateTranscriptionRecordInput) {
    await ensureDatabaseSchema();
    return prisma.transcription.create({
      data: {
        userId: input.userId,
        title: input.title,
        content: input.content,
        language: input.language,
        durationSeconds: input.durationSeconds,
        wordCount: input.wordCount,
        characterCount: input.characterCount,
        status: input.status,
        ...(input.segments && input.segments.length > 0
          ? {
              segments: {
                create: input.segments.map((seg) => ({
                  text: seg.text,
                  startTime: seg.startTime,
                  endTime: seg.endTime,
                  isFinal: seg.isFinal,
                  language: seg.language,
                })),
              },
            }
          : {}),
      },
      include: {
        segments: {
          orderBy: { startTime: 'asc' },
        },
      },
    });
  },

  async findPaginatedByUser(filter: ListTranscriptionsFilter) {
    await ensureDatabaseSchema();

    const where: Prisma.TranscriptionWhereInput = {
      userId: filter.userId,
    };

    if (filter.search) {
      where.OR = [
        { title: { contains: filter.search, mode: 'insensitive' } },
        { content: { contains: filter.search, mode: 'insensitive' } },
      ];
    }

    if (filter.date) {
      const start = new Date(`${filter.date}T00:00:00.000Z`);
      const end = new Date(`${filter.date}T23:59:59.999Z`);
      where.createdAt = {
        gte: start,
        lte: end,
      };
    }

    const skip = (filter.page - 1) * filter.limit;
    const orderBy: Prisma.TranscriptionOrderByWithRelationInput = {
      createdAt: filter.sort === 'oldest' ? 'asc' : 'desc',
    };

    const [items, total] = await Promise.all([
      prisma.transcription.findMany({
        where,
        orderBy,
        skip,
        take: filter.limit,
        select: {
          id: true,
          userId: true,
          title: true,
          language: true,
          durationSeconds: true,
          wordCount: true,
          characterCount: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.transcription.count({ where }),
    ]);

    return {
      items,
      total,
      page: filter.page,
      limit: filter.limit,
      totalPages: Math.max(1, Math.ceil(total / filter.limit)),
    };
  },

  async findById(id: string) {
    await ensureDatabaseSchema();
    return prisma.transcription.findUnique({
      where: { id },
      include: {
        segments: {
          orderBy: { startTime: 'asc' },
        },
      },
    });
  },

  async update(
    id: string,
    data: {
      title?: string;
      content?: string;
      language?: string;
      status?: TranscriptionStatus;
      wordCount?: number;
      characterCount?: number;
    }
  ) {
    await ensureDatabaseSchema();
    return prisma.transcription.update({
      where: { id },
      data,
      include: {
        segments: {
          orderBy: { startTime: 'asc' },
        },
      },
    });
  },

  async delete(id: string) {
    await ensureDatabaseSchema();
    return prisma.transcription.delete({
      where: { id },
    });
  },

  async getStatsByUser(userId: string) {
    await ensureDatabaseSchema();
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [aggregates, recentActivityCount, languages] = await Promise.all([
      prisma.transcription.aggregate({
        where: { userId },
        _count: { _all: true },
        _sum: {
          durationSeconds: true,
          wordCount: true,
        },
      }),
      prisma.transcription.count({
        where: {
          userId,
          createdAt: { gte: sevenDaysAgo },
        },
      }),
      prisma.transcription.findMany({
        where: { userId },
        distinct: ['language'],
        select: { language: true },
      }),
    ]);

    return {
      totalTranscriptions: aggregates._count._all,
      totalDurationSeconds: aggregates._sum.durationSeconds ?? 0,
      totalWords: aggregates._sum.wordCount ?? 0,
      recentActivityCount,
      languagesUsed: languages.map((l) => l.language),
    };
  },

  async findRecentByUser(userId: string, limit = 6) {
    await ensureDatabaseSchema();
    return prisma.transcription.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        userId: true,
        title: true,
        language: true,
        durationSeconds: true,
        wordCount: true,
        characterCount: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  },
};
