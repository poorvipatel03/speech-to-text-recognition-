import type { Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.ts';
import { transcriptionService } from '../services/transcription.service.ts';
import { UnauthorizedError } from '../utils/errors.ts';

export const dashboardController = {
  async stats(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!req.user) throw new UnauthorizedError();
    const stats = await transcriptionService.getDashboardStats(req.user.sub);
    res.status(200).json(stats);
  },

  async recent(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!req.user) throw new UnauthorizedError();
    const recent = await transcriptionService.getRecent(req.user.sub);
    res.status(200).json(recent);
  },
};
