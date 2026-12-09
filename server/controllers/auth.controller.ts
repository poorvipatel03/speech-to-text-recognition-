import type { Request, Response } from 'express';
import { authService } from '../services/auth.service.ts';
import { clearAuthCookie, setAuthCookie } from '../utils/jwt.ts';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.ts';
import { UnauthorizedError } from '../utils/errors.ts';

export const authController = {
  async register(req: Request, res: Response): Promise<void> {
    const result = await authService.register(req.body);
    setAuthCookie(req, res, result.token);
    res.status(201).json({
      user: result.user,
      token: result.token,
    });
  },

  async login(req: Request, res: Response): Promise<void> {
    const result = await authService.login(req.body);
    setAuthCookie(req, res, result.token);
    res.status(200).json({
      user: result.user,
      token: result.token,
    });
  },

  async me(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!req.user) {
      throw new UnauthorizedError();
    }
    const user = await authService.getMe(req.user.sub);
    res.status(200).json({
      user,
      token: req.authToken,
    });
  },

  async updateMe(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!req.user) {
      throw new UnauthorizedError();
    }
    const user = await authService.updateProfile(req.user.sub, req.body);
    res.status(200).json({ user });
  },

  async changePassword(req: AuthenticatedRequest, res: Response): Promise<void> {
    if (!req.user) {
      throw new UnauthorizedError();
    }
    await authService.changePassword(req.user.sub, req.body);
    res.status(200).json({ message: 'Password updated successfully' });
  },

  async logout(req: Request, res: Response): Promise<void> {
    clearAuthCookie(req, res);
    res.status(200).json({ message: 'Signed out' });
  },
};
