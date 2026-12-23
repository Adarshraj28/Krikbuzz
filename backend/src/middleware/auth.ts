import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { HttpError } from './error';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: 'FAN' | 'ADMIN';
  createdAt: Date;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export interface TokenPayload {
  sub: string;
}

export function signToken(userId: string): string {
  return jwt.sign({ sub: userId } satisfies TokenPayload, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function verifyToken(token: string): TokenPayload {
  const decoded = jwt.verify(token, env.jwtSecret) as jwt.JwtPayload;
  if (!decoded || typeof decoded.sub !== 'string') throw new Error('Invalid token payload');
  return { sub: decoded.sub };
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) return header.slice(7).trim() || null;
  const q = req.query.token;
  if (typeof q === 'string' && q) return q;
  return null;
}

/** Resolve a user from a raw JWT string. Role always comes from the database. */
export async function userFromToken(token: string): Promise<AuthUser | null> {
  try {
    const payload = verifyToken(token);
    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) return null;
    return { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt };
  } catch {
    return null;
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractBearer(req);
    if (!token) throw new HttpError(401, 'Authentication required', 'UNAUTHORIZED');
    const user = await userFromToken(token);
    if (!user) throw new HttpError(401, 'Invalid or expired token', 'UNAUTHORIZED');
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractBearer(req);
    if (token) {
      const user = await userFromToken(token);
      if (user) req.user = user;
    }
    next();
  } catch {
    next();
  }
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    next(new HttpError(401, 'Authentication required', 'UNAUTHORIZED'));
    return;
  }
  if (req.user.role !== 'ADMIN') {
    next(new HttpError(403, 'Admin access required', 'FORBIDDEN'));
    return;
  }
  next();
}
