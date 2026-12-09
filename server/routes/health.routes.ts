import { Router } from 'express';
import { healthController } from '../controllers/health.controller.ts';
import { asyncHandler } from '../utils/asyncHandler.ts';

export const healthRouter = Router();

healthRouter.get('/', healthController.health);
healthRouter.get('/ready', asyncHandler(healthController.ready));
