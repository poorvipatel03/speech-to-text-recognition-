import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.ts';
import { authRouter } from './routes/auth.routes.ts';
import { healthRouter } from './routes/health.routes.ts';
import { transcriptionRouter } from './routes/transcription.routes.ts';
import { dashboardRouter } from './routes/dashboard.routes.ts';
import { apiRateLimiter } from './middleware/rateLimit.middleware.ts';
import { errorHandler, notFoundHandler } from './middleware/error.middleware.ts';
import { logger } from './utils/logger.ts';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      frameguard: false,
    })
  );

  const allowedOrigins = new Set<string>();
  if (env.FRONTEND_URL) {
    allowedOrigins.add(env.FRONTEND_URL.replace(/\/$/, ''));
  }

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalized = origin.replace(/\/$/, '');
        if (!env.isProduction || allowedOrigins.size === 0 || allowedOrigins.has(normalized)) {
          callback(null, true);
          return;
        }
        callback(new Error('CORS origin not allowed'));
      },
      credentials: true,
    })
  );

  app.use(cookieParser(env.COOKIE_SECRET));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      if (req.path.startsWith('/api/')) {
        logger.debug('HTTP request', {
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Date.now() - start,
        });
      }
    });
    next();
  });

  app.use('/api', apiRateLimiter);
  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/transcriptions', transcriptionRouter);
  app.use('/api/dashboard', dashboardRouter);

  app.use('/api/*', notFoundHandler);
  app.use(errorHandler);

  return app;
}
