import { spawn, execSync, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';
import {
  auth,
  connectSocket,
  loginAdmin,
  startTestServer,
  stopTestServer,
  tick,
  waitFor,
  type BallPayload,
  type TestServer,
  type TestUser,
} from './helpers';

let server: TestServer;
let admin: TestUser;

beforeAll(async () => {
  server = await startTestServer();
  admin = await loginAdmin(server);
});

afterAll(async () => {
  await stopTestServer(server);
});

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function resetDemo(): Promise<number> {
  const res = await request(server.app).post('/api/matches/demo/simulate').set(auth(admin.token)).send({ action: 'reset' });
  expect(res.status).toBe(200);
  await sleep(50);
  return res.body.match.lastSeq as number;
}

describe('load: 50 simultaneous WebSocket clients', () => {
  it('delivers every ball to all 50 clients in order within one second, then replays reconnects without gaps', async () => {
    const base = await resetDemo();
    const CLIENTS = 50;
    const BALLS = 10;

    interface Client {
      socket: ReturnType<typeof ioClient>;
      received: BallPayload[];
      receivedAt: Map<number, number>;
    }

    // Connect all 50 clients concurrently.
    const connections = await Promise.all(
      Array.from({ length: CLIENTS }, () => connectSocket(server.url, { matchId: 'demo', since: base })),
    );
    const clients: Client[] = connections.map((c) => ({
      socket: c.socket,
      received: c.events,
      receivedAt: new Map<number, number>(),
    }));
    for (const c of clients) {
      c.socket.on('event', (ev: BallPayload) => {
        if (ev.type === 'ball') c.receivedAt.set(ev.seq, Date.now());
      });
    }

    const latencies: number[] = [];
    for (let i = 0; i < BALLS; i++) {
      const started = Date.now();
      const res = await tick(server, admin.token, { batsmanRuns: (i % 4) + 1, extras: 0, extraType: 'none', wicket: false });
      expect(res.status).toBe(200);
      const seq = res.body.ball.seq as number;
      expect(seq).toBe(base + i + 1);
      await waitFor(() => clients.every((c) => c.receivedAt.has(seq)), 3000, 10);
      for (const c of clients) {
        latencies.push((c.receivedAt.get(seq) as number) - started);
      }
    }
    await sleep(150);

    // Every client got every ball, in order, exactly once.
    const expected = Array.from({ length: BALLS }, (_, i) => base + i + 1);
    for (const c of clients) {
      const seqs = c.received.map((b) => b.seq);
      expect(seqs).toEqual(expected);
    }

    latencies.sort((a, b) => a - b);
    const report = {
      clients: CLIENTS,
      balls: BALLS,
      deliveries: latencies.length,
      p50Ms: percentile(latencies, 50),
      p95Ms: percentile(latencies, 95),
      p99Ms: percentile(latencies, 99),
      maxMs: latencies[latencies.length - 1],
    };
    // eslint-disable-next-line no-console
    console.log(`[load] 50-client broadcast latency: ${JSON.stringify(report)}`);
    expect(latencies[latencies.length - 1]).toBeLessThan(1000);

    // Reconnection during active deliveries: disconnect 10 clients, bowl 3 balls, reconnect with their last seq.
    const reconnecting = clients.slice(0, 10);
    for (const c of reconnecting) c.socket.disconnect();
    const lastSeenBeforeDrop = base + BALLS;
    for (let i = 0; i < 3; i++) {
      await tick(server, admin.token, { batsmanRuns: 1, extras: 0, extraType: 'none', wicket: false });
    }
    const reconnects = await Promise.all(
      reconnecting.map(() => connectSocket(server.url, { matchId: 'demo', since: lastSeenBeforeDrop })),
    );
    for (const r of reconnects) {
      expect(r.events.map((b) => b.seq)).toEqual([lastSeenBeforeDrop + 1, lastSeenBeforeDrop + 2, lastSeenBeforeDrop + 3]);
    }
    const liveAfter: BallPayload[] = [];
    reconnects[0].socket.on('event', (ev: BallPayload) => {
      if (ev.type === 'ball') liveAfter.push(ev);
    });
    await tick(server, admin.token, { batsmanRuns: 2, extras: 0, extraType: 'none', wicket: false });
    await waitFor(() => liveAfter.length === 1, 2000);
    expect(liveAfter[0].seq).toBe(lastSeenBeforeDrop + 4);

    for (const c of clients) c.socket.disconnect();
    for (const r of reconnects) r.socket.disconnect();
  }, 60000);
});

describe('multi-instance: two backend processes share Redis pub/sub', () => {
  const PORT_A = 4111;
  const PORT_B = 4112;
  const procs: ChildProcess[] = [];

  function spawnBackend(port: number): ChildProcess {
    const backendDir = path.resolve(__dirname, '..');
    const env = {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      DATABASE_URL: process.env.DATABASE_URL,
      REDIS_URL: process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
      JWT_SECRET: 'krikbuzz-test-secret',
      ADMIN_EMAIL: 'admin@krikbuzz.local',
      ADMIN_PASSWORD: 'admin12345',
      SIMULATOR_AUTOSTART: 'false',
      AI_PROVIDER: 'none',
      GROQ_API_KEY: '',
      GEMINI_API_KEY: '',
    };
    const child = spawn('npx', ['tsx', 'src/server.ts'], {
      cwd: backendDir,
      env,
      shell: true,
      stdio: 'ignore',
    });
    procs.push(child);
    return child;
  }

  async function waitHealthy(port: number): Promise<void> {
    await waitFor(async () => {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/health`);
        return res.ok;
      } catch {
        return false;
      }
    }, 30000, 250);
  }

  async function killAll(): Promise<void> {
    for (const p of procs.splice(0)) {
      try {
        if (process.platform === 'win32' && p.pid) {
          execSync(`taskkill /PID ${p.pid} /T /F`, { stdio: 'ignore' });
        } else {
          p.kill('SIGKILL');
        }
      } catch {}
    }
    await sleep(300);
  }

  afterAll(async () => {
    await killAll();
  });

  it('broadcasts balls across instances and replays across them', async () => {
    spawnBackend(PORT_A);
    spawnBackend(PORT_B);
    await Promise.all([waitHealthy(PORT_A), waitHealthy(PORT_B)]);

    // Admin login on instance A; reset the demo match
    const loginRes = await fetch(`http://127.0.0.1:${PORT_A}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@krikbuzz.local', password: 'admin12345' }),
    });
    const { token } = (await loginRes.json()) as { token: string };
    const resetRes = await fetch(`http://127.0.0.1:${PORT_A}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: 'reset' }),
    });
    const resetBody = (await resetRes.json()) as { match: { lastSeq: number } };
    const base = resetBody.match.lastSeq;

    const tickOn = async (port: number, runs: number) => {
      const started = Date.now();
      const res = await fetch(`http://127.0.0.1:${port}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'tick', delivery: { batsmanRuns: runs, extras: 0, extraType: 'none', wicket: false } }),
      });
      expect(res.status).toBe(200);
      return started;
    };

    const connA = await connectSocket(`http://127.0.0.1:${PORT_A}`, { matchId: 'demo', since: base });
    const connB = await connectSocket(`http://127.0.0.1:${PORT_B}`, { matchId: 'demo', since: base });
    const gotA: Array<{ seq: number; at: number }> = [];
    const gotB: Array<{ seq: number; at: number }> = [];
    connA.socket.on('event', (ev: BallPayload) => ev.type === 'ball' && gotA.push({ seq: ev.seq, at: Date.now() }));
    connB.socket.on('event', (ev: BallPayload) => ev.type === 'ball' && gotB.push({ seq: ev.seq, at: Date.now() }));

    // Ball produced on instance A -> client on instance B receives it via Redis
    const t1 = await tickOn(PORT_A, 3);
    await waitFor(() => gotA.length >= 1 && gotB.length >= 1, 3000, 10);
    const latencyA = gotA[0].at - t1;
    const latencyB = gotB[0].at - t1;
    expect(gotA[0].seq).toBe(base + 1);
    expect(gotB[0].seq).toBe(base + 1);
    expect(latencyA).toBeLessThan(1000);
    expect(latencyB).toBeLessThan(1000);

    // Ball produced on instance B -> client on instance A receives it via Redis
    const t2 = await tickOn(PORT_B, 2);
    await waitFor(() => gotA.length >= 2 && gotB.length >= 2, 3000, 10);
    const crossLatencyA = gotA[1].at - t2;
    expect(gotA[1].seq).toBe(base + 2);
    expect(gotB[1].seq).toBe(base + 2);
    expect(crossLatencyA).toBeLessThan(1000);

    // Reconnect to the OTHER instance with since: replay must come from PostgreSQL, then live continues
    connB.socket.disconnect();
    await tickOn(PORT_A, 1);
    const replay = await connectSocket(`http://127.0.0.1:${PORT_B}`, { matchId: 'demo', since: base + 2 });
    expect(replay.events.map((b) => b.seq)).toEqual([base + 3]);

    // eslint-disable-next-line no-console
    console.log(
      `[load] multi-instance latency (ms): A->A ${latencyA}, A->B ${latencyB}, B->A ${crossLatencyA}`,
    );

    connA.socket.disconnect();
    replay.socket.disconnect();
  }, 90000);
});
