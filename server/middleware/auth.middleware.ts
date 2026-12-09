import type { NextFunction, Request, Response } from 'express';
import { AUTH_COOKIE_NAME, verifyAuthToken, type AuthTokenPayload } from '../utils/jwt.ts';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.ts';

export interface AuthenticatedRequest extends Request {
  user?: AuthTokenPayload;
  authToken?: string;
}

export function extractTokenFromRequest(req: Request): { token: string | null; source: 'bearer' | 'cookie' | null } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) return { token, source: 'bearer' };
  }

  const cookieToken = req.cookies?.[AUTH_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim().length > 0) {
    return { token: cookieToken.trim(), source: 'cookie' };
  }

  return { token: null, source: null };
}

function isMutatingMethod(method: string): boolean {
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase());
}

function hasValidCsrfCheck(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'VoxScript') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
  if (origin && host) {
    try {
      const originUrl = new URL(origin);
      return originUrl.host === host;
    } catch {
      return false;
    }
  }
  return false;
}

export function requireAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const { token, source } = extractTokenFromRequest(req);
  if (!token) {
    next(new UnauthorizedError('Authentication required'));
    return;
  }

  if (source === 'cookie' && isMutatingMethod(req.method) && !hasValidCsrfCheck(req)) {
    next(new ForbiddenError('CSRF validation failed'));
    return;
  }

  try {
    const payload = verifyAuthToken(token);
    req.user = payload;
    req.authToken = token;
    next();
  } catch {
    next(new UnauthorizedError('Invalid or expired session token'));
  }
}
