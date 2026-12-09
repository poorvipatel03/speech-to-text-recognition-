import { Router } from 'express';
import { authController } from '../controllers/auth.controller.ts';
import { requireAuth } from '../middleware/auth.middleware.ts';
import { authRateLimiter } from '../middleware/rateLimit.middleware.ts';
import { validateBody } from '../middleware/validate.middleware.ts';
import {
  changePasswordSchema,
  loginSchema,
  registerSchema,
  updateProfileSchema,
} from '../validators/auth.validator.ts';
import { asyncHandler } from '../utils/asyncHandler.ts';

export const authRouter = Router();

authRouter.post(
  '/register',
  authRateLimiter,
  validateBody(registerSchema),
  asyncHandler(authController.register)
);

authRouter.post(
  '/login',
  authRateLimiter,
  validateBody(loginSchema),
  asyncHandler(authController.login)
);

authRouter.get('/me', requireAuth, asyncHandler(authController.me));

authRouter.put(
  '/me',
  requireAuth,
  validateBody(updateProfileSchema),
  asyncHandler(authController.updateMe)
);

authRouter.put(
  '/password',
  requireAuth,
  validateBody(changePasswordSchema),
  asyncHandler(authController.changePassword)
);

authRouter.post('/logout', asyncHandler(authController.logout));
