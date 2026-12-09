import type { NextFunction, Request, Response } from 'express';
import { AppError, ValidationError } from '../utils/errors.ts';
import { logger } from '../utils/logger.ts';

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ error: 'API endpoint not found', code: 'NOT_FOUND' });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof ValidationError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      details: err.details,
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
    });
    return;
  }

  // Handle malformed JSON bodies cleanly
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({
      error: 'Malformed JSON request body',
      code: 'INVALID_JSON',
    });
    return;
  }

  // Handle Prisma errors gracefully
  if (
    err &&
    typeof err === 'object' &&
    'name' in err &&
    (err.name === 'PrismaClientInitializationError' || err.name === 'PrismaClientKnownRequestError')
  ) {
    const code = 'code' in err && typeof err.code === 'string' ? err.code : '';
    if (code === 'P2002') {
      res.status(409).json({
        error: 'A record with this value already exists.',
        code: 'CONFLICT',
      });
      return;
    }
    if (code === 'P2025') {
      res.status(404).json({
        error: 'Requested record was not found.',
        code: 'NOT_FOUND',
      });
      return;
    }
    logger.error('Database operation failed', { err });
    res.status(503).json({
      error: 'Database service is unavailable. Verify PostgreSQL connection and migrations.',
      code: 'DATABASE_UNAVAILABLE',
    });
    return;
  }

  logger.error('Unhandled server error', { err });
  res.status(500).json({
    error: 'Internal server error',
    code: 'INTERNAL_ERROR',
  });
}
