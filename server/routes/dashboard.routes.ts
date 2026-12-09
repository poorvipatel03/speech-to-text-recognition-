import { Router } from 'express';
import { dashboardController } from '../controllers/dashboard.controller.ts';
import { requireAuth } from '../middleware/auth.middleware.ts';
import { asyncHandler } from '../utils/asyncHandler.ts';

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth);

dashboardRouter.get('/stats', asyncHandler(dashboardController.stats));
dashboardRouter.get('/recent', asyncHandler(dashboardController.recent));
