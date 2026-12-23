import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  auth,
  connectSocket,
  loginAdmin,
  rateLimiter,
  signupFan,
  startTestServer,
  stopTestServer,
  waitFor,
  type TestServer,
  type TestUser,
} from './helpers';
import { setAiProviderForTests } from '../src/ai/provider';

let server: TestServer;
let admin: TestUser;

beforeAll(async () => {
  server = await startTestServer();
  admin = await loginAdmin(server);
});

afterAll(async () => {
  setAiProviderForTests(null);
  await stopTestServer(server);
});

beforeEach(() => {
  rateLimiter.reset();
});

describe('fan chat', () => {
  it('requires authentication', async () => {
    const res = await request(server.app).post('/api/matches/demo/chat').send({ text: 'What a shot!' });
    expect(res.status).toBe(401);
  });

  it('accepts a clean message, persists it and broadcasts it over WebSocket', async () => {
    const fan = await signupFan(server, 'Chat Fan');
    const conn = await connectSocket(server.url, {
      matchId: 'demo',
      since: (await request(server.app).get('/api/matches/demo')).body.lastSeq,
    });

    const res = await request(server.app).post('/api/matches/demo/chat').set(auth(fan.token)).send({ text: 'What a shot!' });
    expect(res.status).toBe(201);
    expect(res.body.message).toMatchObject({ text: 'What a shot!', name: 'Chat Fan', moderationStatus: 'APPROVED' });

    await waitFor(() => conn.all.some((e) => e.type === 'chat'), 3000);
    const chatEvent = conn.all.find((e) => e.type === 'chat') as { message: Record<string, unknown> };
    expect(chatEvent.message).toMatchObject({ text: 'What a shot!', name: 'Chat Fan', userId: fan.user.id });

    const history = await request(server.app).get('/api/matches/demo/chat');
    expect(history.status).toBe(200);
    expect(history.body.messages.some((m: { id: string }) => m.id === res.body.message.id)).toBe(true);
    expect(history.body.messages.every((m: { moderationStatus: string }) => m.moderationStatus === 'APPROVED')).toBe(true);
    conn.socket.disconnect();
  });

  it('rejects abusive messages with HTTP 422 and does not broadcast them', async () => {
    const fan = await signupFan(server, 'Abusive Fan');
    const conn = await connectSocket(server.url, {
      matchId: 'demo',
      since: (await request(server.app).get('/api/matches/demo')).body.lastSeq,
    });

    const abusive = await request(server.app).post('/api/matches/demo/chat').set(auth(fan.token)).send({ text: 'You are an idiot and a loser' });
    expect(abusive.status).toBe(422);
    expect(abusive.body.error).toBe('MESSAGE_REJECTED');

    const spam = await request(server.app).post('/api/matches/demo/chat').set(auth(fan.token)).send({ text: 'Free money at https://spam.example.com' });
    expect(spam.status).toBe(422);

    await new Promise((r) => setTimeout(r, 250));
    expect(conn.all.some((e) => e.type === 'chat')).toBe(false);

    // rejected messages are kept for admin moderation review only
    const adminRes = await request(server.app).get('/api/admin/chat?status=REJECTED').set(auth(admin.token));
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.messages.some((m: { userId: string; text: string }) => m.userId === fan.user.id && /idiot/.test(m.text))).toBe(true);
    const history = await request(server.app).get('/api/matches/demo/chat');
    expect(history.body.messages.some((m: { userId: string }) => m.userId === fan.user.id)).toBe(false);
    conn.socket.disconnect();
  });

  it('uses AI moderation when available and rejects flagged messages with 422', async () => {
    setAiProviderForTests({
      name: 'mock-moderator',
      available: true,
      async generate() {
        return 'UNSAFE';
      },
    });
    const fan = await signupFan(server, 'Flagged Fan');
    const flagged = await request(server.app).post('/api/matches/demo/chat').set(auth(fan.token)).send({ text: 'Rival team fans are the worst' });
    expect(flagged.status).toBe(422);
    expect(flagged.body.message).toMatch(/flagged by AI moderation/);

    setAiProviderForTests({
      name: 'mock-safe',
      available: true,
      async generate() {
        return 'SAFE';
      },
    });
    const ok = await request(server.app).post('/api/matches/demo/chat').set(auth(fan.token)).send({ text: 'Great cover drive!' });
    expect(ok.status).toBe(201);
    setAiProviderForTests(null);
  });

  it('fails safely to local rules when the AI provider is unavailable', async () => {
    setAiProviderForTests({
      name: 'broken-ai',
      available: true,
      async generate() {
        throw new Error('provider down');
      },
    });
    const fan = await signupFan(server, 'Fallback Fan');
    const clean = await request(server.app).post('/api/matches/demo/chat').set(auth(fan.token)).send({ text: 'What a finish!' });
    expect(clean.status).toBe(201);
    const abusive = await request(server.app).post('/api/matches/demo/chat').set(auth(fan.token)).send({ text: 'shut up you moron' });
    expect(abusive.status).toBe(422);
    setAiProviderForTests(null);
  });

  it('enforces a limit of 5 messages per 10 seconds per user', async () => {
    const fan = await signupFan(server, 'Spammer');
    for (let i = 0; i < 5; i++) {
      const res = await request(server.app).post('/api/matches/demo/chat').set(auth(fan.token)).send({ text: `Come on team ${i}` });
      expect(res.status).toBe(201);
    }
    const sixth = await request(server.app).post('/api/matches/demo/chat').set(auth(fan.token)).send({ text: 'One too many' });
    expect(sixth.status).toBe(429);
    expect(sixth.body.error).toBe('RATE_LIMITED');
    expect(sixth.headers['retry-after']).toBeDefined();
    // rejected attempts (422) also count, and another user is unaffected
    const other = await signupFan(server, 'Other Fan');
    const ok = await request(server.app).post('/api/matches/demo/chat').set(auth(other.token)).send({ text: 'Hello from another fan' });
    expect(ok.status).toBe(201);
  });
});
