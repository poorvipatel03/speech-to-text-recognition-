import type { TranscriptionStatus } from '@prisma/client';
import { transcriptionRepository } from '../repositories/transcription.repository.ts';
import { ForbiddenError, NotFoundError } from '../utils/errors.ts';
import { computeTextMetrics, sanitizePlainText } from '../utils/text.ts';

export const transcriptionService = {
  async create(
    userId: string,
    input: {
      title: string;
      content: string;
      language: string;
      durationSeconds: number;
      status: TranscriptionStatus;
      segments?: Array<{
        text: string;
        startTime: number;
        endTime: number;
        isFinal: boolean;
        language: string;
      }>;
    }
  ) {
    const cleanTitle = sanitizePlainText(input.title);
    const cleanContent = sanitizePlainText(input.content);
    const metrics = computeTextMetrics(cleanContent);

    return transcriptionRepository.create({
      userId,
      title: cleanTitle,
      content: cleanContent,
      language: sanitizePlainText(input.language) || 'auto',
      durationSeconds: input.durationSeconds,
      wordCount: metrics.wordCount,
      characterCount: metrics.characterCount,
      status: input.status,
      segments: input.segments?.map((seg) => ({
        ...seg,
        text: sanitizePlainText(seg.text),
      })),
    });
  },

  async list(
    userId: string,
    query: {
      page: number;
      limit: number;
      search?: string;
      date?: string;
      sort: 'newest' | 'oldest';
    }
  ) {
    return transcriptionRepository.findPaginatedByUser({
      userId,
      ...query,
    });
  },

  async getOwnedById(userId: string, id: string) {
    const record = await transcriptionRepository.findById(id);
    if (!record) {
      throw new NotFoundError('Transcription not found');
    }
    if (record.userId !== userId) {
      throw new ForbiddenError('You do not have access to this transcription');
    }
    return record;
  },

  async updateOwned(
    userId: string,
    id: string,
    input: {
      title?: string;
      content?: string;
      language?: string;
      status?: TranscriptionStatus;
    }
  ) {
    await this.getOwnedById(userId, id);

    const updateData: {
      title?: string;
      content?: string;
      language?: string;
      status?: TranscriptionStatus;
      wordCount?: number;
      characterCount?: number;
    } = {};

    if (input.title !== undefined) {
      updateData.title = sanitizePlainText(input.title);
    }
    if (input.content !== undefined) {
      const cleanContent = sanitizePlainText(input.content);
      const metrics = computeTextMetrics(cleanContent);
      updateData.content = cleanContent;
      updateData.wordCount = metrics.wordCount;
      updateData.characterCount = metrics.characterCount;
    }
    if (input.language !== undefined) {
      updateData.language = sanitizePlainText(input.language);
    }
    if (input.status !== undefined) {
      updateData.status = input.status;
    }

    return transcriptionRepository.update(id, updateData);
  },

  async deleteOwned(userId: string, id: string) {
    await this.getOwnedById(userId, id);
    await transcriptionRepository.delete(id);
  },

  async getDashboardStats(userId: string) {
    return transcriptionRepository.getStatsByUser(userId);
  },

  async getRecent(userId: string) {
    const items = await transcriptionRepository.findRecentByUser(userId, 6);
    return { items };
  },
};
