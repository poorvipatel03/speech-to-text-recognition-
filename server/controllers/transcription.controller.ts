import type { Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.ts';
import { transcriptionService } from '../services/transcription.service.ts';
import { UnauthorizedError, ValidationError } from '../utils/errors.ts';
import { listTranscriptionsQuerySchema } from '../validators/transcription.validator.ts';
import { transcribeUploadedAudio } from '../providers/audio-file.ts';

export const transcriptionController = {
  async list(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!req.user) throw new UnauthorizedError();
    const parsed = listTranscriptionsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || 'Invalid query parameters',
        parsed.error.issues
      );
    }
    const result = await transcriptionService.list(req.user.sub, parsed.data);
    res.status(200).json(result);
  },

  async getById(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!req.user) throw new UnauthorizedError();
    const id = String(req.params.id || '');
    const transcription = await transcriptionService.getOwnedById(req.user.sub, id);
    res.status(200).json({ transcription });
  },

  async create(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!req.user) throw new UnauthorizedError();
    const transcription = await transcriptionService.create(req.user.sub, req.body);
    res.status(201).json({ transcription });
  },

  async update(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!req.user) throw new UnauthorizedError();
    const id = String(req.params.id || '');
    const transcription = await transcriptionService.updateOwned(req.user.sub, id, req.body);
    res.status(200).json({ transcription });
  },

  async remove(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!req.user) throw new UnauthorizedError();
    const id = String(req.params.id || '');
    await transcriptionService.deleteOwned(req.user.sub, id);
    res.status(200).json({ deleted: true, id });
  },

  async transcribeAudio(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!req.user) throw new UnauthorizedError();
    const result = await transcribeUploadedAudio(req.body);
    res.status(200).json(result);
  },
};
