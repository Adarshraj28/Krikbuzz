import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import { logger } from '../config/logger';

export class HttpError extends Error {
  status: number;
  code?: string;
  details?: unknown;
  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ error: 'NOT_FOUND', message: 'Route not found' });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Invalid request data',
      issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }
  if (err instanceof HttpError) {
    const details = err.details as { retryAfterMs?: number } | undefined;
    if (err.status === 429 && typeof details?.retryAfterMs === 'number') {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(details.retryAfterMs / 1000))));
    }
    res.status(err.status).json({ error: err.code ?? 'ERROR', message: err.message, ...(err.details ? { details: err.details } : {}) });
    return;
  }
  // Prisma known errors
  const prismaErr = err as { code?: string; message?: string };
  if (prismaErr?.code === 'P2002') {
    res.status(409).json({ error: 'CONFLICT', message: 'Resource already exists' });
    return;
  }
  if (prismaErr?.code === 'P2025') {
    res.status(404).json({ error: 'NOT_FOUND', message: 'Resource not found' });
    return;
  }
  logger.error({ err: (err as Error)?.message, stack: (err as Error)?.stack, path: req.path }, 'unhandled error');
  res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Something went wrong' });
}
