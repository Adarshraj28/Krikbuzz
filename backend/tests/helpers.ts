import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';
import { createApp, disconnectAll, type AppInstance } from '../src/app';
import { seedDatabase } from '../src/seed';
import { prisma } from '../src/config/prisma';
import { env } from '../src/config/env';
import { rateLimiter } from '../src/middleware/rateLimit';

export interface TestServer extends AppInstance {
  url: string;
  port: number;
}

export async function startTestServer(): Promise<TestServer> {
  await seedDatabase();
  const instance = await createApp();
  await new Promise<void>((resolve) => instance.httpServer.listen(0, '127.0.0.1', () => resolve()));
  const port = (instance.httpServer.address() as AddressInfo).port;
  return { ...instance, port, url: `http://127.0.0.1:${port}` };
}

export async function stopTestServer(server: TestServer): Promise<void> {
  await server.close();
  await disconnectAll();
}

let userCounter = 0;

export function uniqueEmail(prefix = 'fan'): string {
  userCounter += 1;
  return `${prefix}.${Date.now()}.${userCounter}@example.com`;
}

export interface TestUser {
  token: string;
  user: { id: string; name: string; email: string; role: 'FAN' | 'ADMIN' };
  email: string;
  password: string;
}

export async function signupFan(server: TestServer, name = 'Cricket Fan', email = uniqueEmail()): Promise<TestUser> {
  const password = 'password123';
  const res = await request(server.app).post('/api/auth/signup').send({ name, email, password });
  if (res.status !== 201) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.token, user: res.body.user, email, password };
}

export async function loginAdmin(server: TestServer): Promise<TestUser> {
  const res = await request(server.app)
    .post('/api/auth/login')
    .send({ email: env.adminEmail, password: env.adminPassword });
  if (res.status !== 200) throw new Error(`admin login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.token, user: res.body.user, email: env.adminEmail, password: env.adminPassword };
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export interface BallPayload {
  type: string;
  seq: number;
  matchId: string;
  innings: number;
  over: number;
  ball: number;
  totalRuns: number;
  [key: string]: unknown;
}

export function tick(
  server: TestServer,
  adminToken: string,
  delivery?: Partial<{ batsmanRuns: number; extras: number; extraType: string; wicket: boolean; wicketType: string | null }>,
  matchId = 'demo',
) {
  return request(server.app)
    .post(`/api/matches/${matchId}/simulate`)
    .set(auth(adminToken))
    .send({ action: 'tick', ...(delivery ? { delivery } : {}) });
}

/** Connect a spectator socket and resolve after replay_complete. */
export function connectSocket(
  url: string,
  opts: { matchId?: string; since?: number; token?: string } = {},
): Promise<{ socket: Socket; events: BallPayload[]; all: Array<Record<string, unknown>>; replayComplete: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(url, {
      path: '/ws',
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      query: {
        matchId: opts.matchId ?? 'demo',
        ...(opts.since !== undefined ? { since: String(opts.since) } : {}),
      },
      auth: opts.token ? { token: opts.token } : {},
      timeout: 5000,
    });
    const events: BallPayload[] = [];
    const all: Array<Record<string, unknown>> = [];
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        socket.disconnect();
        reject(new Error('socket connect/replay timeout'));
      }
    }, 8000);
    socket.on('event', (ev: Record<string, unknown>) => {
      all.push(ev);
      if (ev.type === 'ball') events.push(ev as BallPayload);
      if (ev.type === 'replay_complete' && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ socket, events, all, replayComplete: ev });
      }
    });
    socket.on('connect_error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        socket.disconnect();
        reject(err);
      }
    });
  });
}

export async function waitFor(predicate: () => boolean | Promise<boolean>, timeoutMs = 5000, intervalMs = 25): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error('waitFor timed out');
}

export { prisma, rateLimiter };
