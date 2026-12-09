import type { Request, Response } from 'express';
import { checkDatabaseHealth } from '../config/database.ts';

export const healthController = {
  health(_req: Request, res: Response): void {
    res.status(200).json({
      status: 'ok',
      service: 'voxscript',
      timestamp: new Date().toISOString(),
    });
  },

  async ready(_req: Request, res: Response): Promise<void> {
    const db = await checkDatabaseHealth();
    if (!db.ok) {
      res.status(503).json({
        status: 'degraded',
        database: db.reason || 'unavailable',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    res.status(200).json({
      status: 'ready',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  },
};
