import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { auth, loginAdmin, signupFan, startTestServer, stopTestServer, uniqueEmail, type TestServer } from './helpers';

let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(async () => {
  await stopTestServer(server);
});

describe('API contract: health and auth', () => {
  it('GET /api/health returns {status:"ok"}', async () => {
    const res = await request(server.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('POST /api/auth/signup creates a FAN and returns token + user', async () => {
    const email = uniqueEmail('signup');
    const res = await request(server.app).post('/api/auth/signup').send({ email, password: 'password123', name: 'Cricket Fan', role: 'ADMIN' });
    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user).toMatchObject({ email, name: 'Cricket Fan', role: 'FAN' });
    expect(res.body.user.passwordHash).toBeUndefined();
    // persisted with hashed password
    const row = await (await import('./helpers')).prisma.user.findUnique({ where: { email } });
    expect(row?.passwordHash).toBeTruthy();
    expect(row?.passwordHash).not.toBe('password123');
  });

  it('rejects duplicate emails and invalid input', async () => {
    const fan = await signupFan(server, 'Dup User');
    const dup = await request(server.app).post('/api/auth/signup').send({ email: fan.email, password: 'password123', name: 'Dup User' });
    expect(dup.status).toBe(409);
    const bad = await request(server.app).post('/api/auth/signup').send({ email: 'not-an-email', password: 'short', name: 'X' });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('VALIDATION_ERROR');
  });

  it('POST /api/auth/login works and rejects invalid credentials', async () => {
    const fan = await signupFan(server, 'Login User');
    const ok = await request(server.app).post('/api/auth/login').send({ email: fan.email, password: fan.password });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
    expect(ok.body.user.email).toBe(fan.email);

    const wrong = await request(server.app).post('/api/auth/login').send({ email: fan.email, password: 'wrong-password' });
    expect(wrong.status).toBe(401);
    const unknown = await request(server.app).post('/api/auth/login').send({ email: uniqueEmail('ghost'), password: 'password123' });
    expect(unknown.status).toBe(401);
  });

  it('GET /api/auth/me returns the DB role for the token', async () => {
    const fan = await signupFan(server, 'Me User');
    const res = await request(server.app).get('/api/auth/me').set(auth(fan.token));
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: fan.user.id, role: 'FAN' });
    const noToken = await request(server.app).get('/api/auth/me');
    expect(noToken.status).toBe(401);
    const badToken = await request(server.app).get('/api/auth/me').set(auth('not.a.jwt'));
    expect(badToken.status).toBe(401);
  });

  it('admin route is protected: 401 without token, 403 for FAN, allowed for ADMIN', async () => {
    const fan = await signupFan(server, 'Not Admin');
    const noAuth = await request(server.app).post('/api/matches/demo/simulate').send({ action: 'start' });
    expect(noAuth.status).toBe(401);
    const forbidden = await request(server.app).post('/api/matches/demo/simulate').set(auth(fan.token)).send({ action: 'start' });
    expect(forbidden.status).toBe(403);
    const admin = await loginAdmin(server);
    expect(admin.user.role).toBe('ADMIN');
    const ok = await request(server.app).post('/api/matches/demo/simulate').set(auth(admin.token)).send({ action: 'start' });
    expect(ok.status).toBe(200);
    expect(ok.body.ok).toBe(true);
    expect(ok.body.simulatorRunning).toBe(true);

    const users = await request(server.app).get('/api/admin/users').set(auth(admin.token));
    expect(users.status).toBe(200);
    expect(Array.isArray(users.body.users)).toBe(true);
    const fanUsers = await request(server.app).get('/api/admin/users').set(auth(fan.token));
    expect(fanUsers.status).toBe(403);
  });

  it('GET /api/matches lists matches with the demo match', async () => {
    const res = await request(server.app).get('/api/matches');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.matches)).toBe(true);
    const demo = res.body.matches.find((m: { id: string }) => m.id === 'demo');
    expect(demo).toBeTruthy();
    expect(demo).toHaveProperty('teamA');
    expect(demo).toHaveProperty('legalBalls');
  });
});
