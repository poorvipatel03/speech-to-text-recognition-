import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createApp } from './server/app.ts';
import { env } from './server/config/env.ts';
import { disconnectDatabase } from './server/config/database.ts';
import { attachTranscriptionWebSocket } from './server/websocket/transcription.ws.ts';
import { logger } from './server/utils/logger.ts';

async function bootstrap() {
  const app = createApp();
  const server = http.createServer(app);
  const wss = attachTranscriptionWebSocket(server);

  if (!env.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  server.listen(env.PORT, '0.0.0.0', () => {
    logger.info(`VoxScript server listening on http://0.0.0.0:${env.PORT}`, {
      env: env.NODE_ENV,
      model: env.GEMINI_MODEL,
    });
  });

  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully`);
    wss.clients.forEach((client) => client.close(1001, 'Server shutting down'));
    wss.close();
    server.close(async () => {
      await disconnectDatabase();
      logger.info('HTTP server and database connections closed');
      process.exit(0);
    });
    setTimeout(() => {
      logger.warn('Forced shutdown after timeout');
      process.exit(1);
    }, 10_000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error('Failed to start VoxScript server', { err });
  process.exit(1);
});
