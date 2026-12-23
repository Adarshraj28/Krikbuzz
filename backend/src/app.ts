import http from 'node:http';
import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { Server as SocketServer } from 'socket.io';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { redisManager } from './config/redis';
import { bus } from './realtime/bus';
import { errorHandler, notFoundHandler } from './middleware/error';
import { authRouter } from './auth/routes';
import { matchesRouter } from './matches/routes';
import { adminRouter } from './admin/routes';
import { setupWebSocket } from './websocket/server';

export interface AppInstance {
  app: Express;
  httpServer: http.Server;
  io: SocketServer;
  close: () => Promise<void>;
}

export async function createApp(): Promise<AppInstance> {
  await redisManager.init();
  await bus.init();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.corsOrigins.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '16kb' }));

  // Lightweight request log (skipped in tests)
  if (!env.isTest) {
    app.use((req, res, next) => {
      const started = Date.now();
      res.on('finish', () => {
        if (req.path.startsWith('/api')) {
          // eslint-disable-next-line no-console
          console.log(`[http] ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - started}ms`);
        }
      });
      next();
    });
  }

  // Health
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/matches', matchesRouter);
  app.use('/api/admin', adminRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  const httpServer = http.createServer(app);
  const io = setupWebSocket(httpServer);

  return {
    app,
    httpServer,
    io,
    close: async () => {
      await new Promise<void>((resolve) => io.close(() => resolve()));
      await new Promise<void>((resolve) => {
        if (!httpServer.listening) return resolve();
        httpServer.close(() => resolve());
        httpServer.closeAllConnections?.();
      });
    },
  };
}

export async function disconnectAll(): Promise<void> {
  await prisma.$disconnect();
  await redisManager.close();
  bus.removeAll();
}
