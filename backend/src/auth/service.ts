import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { HttpError } from '../middleware/error';
import { signToken } from '../middleware/auth';

export const signupSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(120),
  password: z.string().min(8, 'Password must be at least 8 characters').max(72),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required').max(72),
});

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: 'FAN' | 'ADMIN';
  createdAt: Date;
}

function toPublicUser(user: { id: string; name: string; email: string; role: 'FAN' | 'ADMIN'; createdAt: Date }): PublicUser {
  return { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt };
}

/** Signup always creates a FAN. Any role sent by the client is ignored. */
export async function signup(input: z.infer<typeof signupSchema>): Promise<{ token: string; user: PublicUser }> {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) throw new HttpError(409, 'An account with this email already exists', 'EMAIL_TAKEN');
  const passwordHash = await bcrypt.hash(input.password, 10);
  const user = await prisma.user.create({
    data: { name: input.name, email: input.email, passwordHash, role: 'FAN' },
  });
  return { token: signToken(user.id), user: toPublicUser(user) };
}

export async function login(input: z.infer<typeof loginSchema>): Promise<{ token: string; user: PublicUser }> {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  if (!user) throw new HttpError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  const ok = await bcrypt.compare(input.password, user.passwordHash);
  if (!ok) throw new HttpError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  return { token: signToken(user.id), user: toPublicUser(user) };
}
