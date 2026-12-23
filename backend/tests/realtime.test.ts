import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  auth,
  connectSocket,
  loginAdmin,
  prisma,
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

async function resetDemo(): Promise<number> {
  const res = await request(server.app).post('/api/matches/demo/simulate').set(auth(admin.token)).send({ action: 'reset' });
  expect(res.status).toBe(200);
  expect(res.body.match.status).toBe('LIVE');
  // clear Redis rate limiter / chat state is not needed here
  return res.body.match.lastSeq as number;
}

const one = { batsmanRuns: 1, extras: 0, extraType: 'none', wicket: false };

beforeEach(async () => {
  await resetDemo();
});

describe('live ball pipeline', () => {
  it('persists every ball with strictly increasing seq and broadcasts in order', async () => {
    const detail = await request(server.app).get('/api/matches/demo');
    const baseSeq = detail.body.lastSeq as number;
    const conn = await connectSocket(server.url, { matchId: 'demo', since: baseSeq });
    expect(conn.events).toHaveLength(0);
    expect(conn.replayComplete.type).toBe('replay_complete');

    const latencies: number[] = [];
    const received: BallPayload[] = [];
    conn.socket.on('event', (ev: BallPayload) => {
      if (ev.type === 'ball') received.push(ev);
    });

    for (const runs of [1, 4, 0, 2, 6, 1]) {
      const started = Date.now();
      const res = await tick(server, admin.token, { ...one, batsmanRuns: runs });
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      await waitFor(() => received.length >= 1 && received[received.length - 1].seq >= res.body.ball.seq, 3000);
      latencies.push(Date.now() - started);
    }

    expect(received.map((b) => b.seq)).toEqual([baseSeq + 1, baseSeq + 2, baseSeq + 3, baseSeq + 4, baseSeq + 5, baseSeq + 6]);
    const first = received[0];
    expect(first).toMatchObject({ type: 'ball', matchId: 'demo', innings: 1, over: 0, ball: 1, totalRuns: 1 });
    // required contract fields exist
    for (const key of ['type', 'seq', 'matchId', 'innings', 'over', 'ball', 'totalRuns']) {
      expect(first).toHaveProperty(key);
    }

    // persisted in PostgreSQL with increasing seq
    const rows = await prisma.ball.findMany({ where: { matchId: 'demo', seq: { gt: baseSeq } }, orderBy: { seq: 'asc' } });
    expect(rows.map((r) => r.seq)).toEqual([baseSeq + 1, baseSeq + 2, baseSeq + 3, baseSeq + 4, baseSeq + 5, baseSeq + 6]);
    expect(rows.map((r) => r.totalRuns)).toEqual([1, 4, 0, 2, 6, 1]);

    // score after 6 legal balls: 1+4+0+2+6+1 = 14, 0 wickets, 1.0 overs
    const after = await request(server.app).get('/api/matches/demo');
    expect(after.body.match.totalRuns).toBe(14);
    expect(after.body.match.wickets).toBe(0);
    expect(after.body.match.legalBalls).toBe(6);
    expect(after.body.match.overs).toBe('1.0');
    expect(after.body.scorecard.runRate).toBe(14);
    // strike rotated after the first single: Rohan Kapoor faced balls 2-6 and scored 13
    expect(after.body.scorecard.batsmen.find((b: { name: string }) => b.name === 'Arjun Mehta').runs).toBe(1);
    expect(after.body.scorecard.batsmen.find((b: { name: string }) => b.name === 'Rohan Kapoor').runs).toBe(13);

    // over_complete event was broadcast with total over runs
    const overEvent = conn.all.find((e) => e.type === 'over_complete');
    expect(overEvent).toMatchObject({ over: 0, innings: 1, runs: 14 });

    expect(Math.max(...latencies)).toBeLessThan(1000);
    // GET balls?since returns only newer balls
    const ballsRes = await request(server.app).get(`/api/matches/demo/balls?since=${baseSeq + 4}`);
    expect(ballsRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([baseSeq + 5, baseSeq + 6]);

    conn.socket.disconnect();
  });

  it('tracks wides, no-balls, byes, leg-byes and wickets accurately through the pipeline', async () => {
    const base = (await request(server.app).get('/api/matches/demo')).body.lastSeq as number;
    const deliveries = [
      { extraType: 'wide', extras: 1, batsmanRuns: 0, wicket: false }, // +1, 0 legal
      { extraType: 'noball', extras: 1, batsmanRuns: 2, wicket: false }, // +3, 0 legal
      { extraType: 'none', batsmanRuns: 4, extras: 0, wicket: false }, // +4, legal 1
      { extraType: 'bye', extras: 2, batsmanRuns: 0, wicket: false }, // +2, legal 2
      { extraType: 'legbye', extras: 1, batsmanRuns: 0, wicket: false }, // +1, legal 3
      { extraType: 'none', batsmanRuns: 0, extras: 0, wicket: true, wicketType: 'bowled' }, // wicket, legal 4
    ];
    for (const del of deliveries) {
      const res = await tick(server, admin.token, del);
      expect(res.status).toBe(200);
    }
    const detail = await request(server.app).get('/api/matches/demo');
    expect(detail.body.match.totalRuns).toBe(1 + 3 + 4 + 2 + 1 + 0);
    expect(detail.body.match.legalBalls).toBe(4);
    expect(detail.body.match.wickets).toBe(1);
    expect(detail.body.match.overs).toBe('0.4');
    // 11 runs from 4 legal balls -> 16.5 run rate
    expect(detail.body.match.runRate).toBe(16.5);
    const rows = await prisma.ball.findMany({ where: { matchId: 'demo', seq: { gt: base } }, orderBy: { seq: 'asc' } });
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => r.extraType)).toEqual(['wide', 'noball', 'none', 'bye', 'legbye', 'none']);
    expect(rows[5].wicket).toBe(true);
    // scorecard extras accounting
    const card = detail.body.scorecard;
    expect(card.extras).toMatchObject({ wides: 1, noBalls: 1, byes: 2, legByes: 1, total: 5 });
    // Arjun faced the wide, no-ball (2 off the bat) and four; the leg-bye rotated strike to Rohan who was bowled
    expect(card.batsmen.find((b: { name: string }) => b.name === 'Arjun Mehta').runs).toBe(4 + 2);
    expect(card.lastWicket).toMatchObject({ batsman: 'Rohan Kapoor', wicketType: 'bowled' });
  });
});

describe('reconnect and replay', () => {
  it('replays every missed ball in order when reconnecting with since=<last seq>', async () => {
    const base = (await request(server.app).get('/api/matches/demo')).body.lastSeq as number;
    const client = await connectSocket(server.url, { matchId: 'demo', since: base });
    const live: BallPayload[] = [];
    client.socket.on('event', (ev: BallPayload) => {
      if (ev.type === 'ball') live.push(ev);
    });

    // 3 live balls (seq base+1..base+3)
    for (let i = 0; i < 3; i++) {
      await tick(server, admin.token, { ...one, batsmanRuns: i + 1 });
    }
    await waitFor(() => live.length === 3, 3000);
    const lastSeen = live[live.length - 1].seq;
    expect(lastSeen).toBe(base + 3);
    client.socket.disconnect();

    // 2 balls happen while the fan is offline (base+4, base+5)
    await tick(server, admin.token, { ...one, batsmanRuns: 2 });
    await tick(server, admin.token, { ...one, batsmanRuns: 3 });

    // reconnect with since=lastSeen: must receive base+4 and base+5, then continue live
    const reconnected = await connectSocket(server.url, { matchId: 'demo', since: lastSeen });
    expect(reconnected.events.map((e) => e.seq)).toEqual([base + 4, base + 5]);
    expect(reconnected.events.every((e) => e.replayed === true)).toBe(true);
    expect(reconnected.events.map((e) => e.totalRuns)).toEqual([2, 3]);
    expect(reconnected.replayComplete).toMatchObject({ missed: 2, lastSeq: base + 5 });

    const after: BallPayload[] = [];
    reconnected.socket.on('event', (ev: BallPayload) => {
      if (ev.type === 'ball') after.push(ev);
    });
    await tick(server, admin.token, { ...one, batsmanRuns: 4 });
    await waitFor(() => after.length === 1, 3000);
    expect(after[0].seq).toBe(base + 6);
    expect(after[0].totalRuns).toBe(4);
    reconnected.socket.disconnect();
  });

  it('never duplicates or misses balls when live events race with replay', async () => {
    const base = (await request(server.app).get('/api/matches/demo')).body.lastSeq as number;
    // generate 4 balls first so there is history to replay
    for (let i = 0; i < 4; i++) await tick(server, admin.token, { ...one, batsmanRuns: 1 });

    // connect and tick concurrently (live events arrive while the socket is replaying)
    const connecting = connectSocket(server.url, { matchId: 'demo', since: base });
    const ticks = (async () => {
      for (let i = 0; i < 3; i++) await tick(server, admin.token, { ...one, batsmanRuns: 2 });
    })();
    const [conn] = await Promise.all([connecting, ticks]);
    await waitFor(() => conn.events.length >= 7, 3000);
    // allow any late live events to arrive
    await new Promise((r) => setTimeout(r, 150));
    const seqs = conn.events.map((e) => e.seq);
    expect(seqs).toEqual([base + 1, base + 2, base + 3, base + 4, base + 5, base + 6, base + 7]);
    expect(new Set(seqs).size).toBe(seqs.length);
    conn.socket.disconnect();
  });

  it('rejects sockets without a valid match', async () => {
    await expect(connectSocket(server.url, { matchId: 'does-not-exist' })).rejects.toThrow(/MATCH_NOT_FOUND/);
    const conn = await connectSocket(server.url, { matchId: 'demo', token: 'bad.token.here' }).catch((e) => e);
    expect(conn).toBeInstanceOf(Error);
  });
});
