import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  auth,
  connectSocket,
  loginAdmin,
  signupFan,
  startTestServer,
  stopTestServer,
  tick,
  waitFor,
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

beforeEach(async () => {
  const res = await request(server.app).post('/api/matches/demo/simulate').set(auth(admin.token)).send({ action: 'reset' });
  expect(res.status).toBe(200);
});

async function predict(token: string, innings: number, over: number, bucket: string) {
  return request(server.app).post('/api/matches/demo/predictions').set(auth(token)).send({ innings, over, bucket });
}

const twoRuns = { batsmanRuns: 2, extras: 0, extraType: 'none', wicket: false };

describe('over predictions', () => {
  it('requires authentication and validates input', async () => {
    const noAuth = await request(server.app).post('/api/matches/demo/predictions').send({ innings: 1, over: 0, bucket: '6-10' });
    expect(noAuth.status).toBe(401);
    const fan = await signupFan(server, 'Validator');
    const badBucket = await predict(fan.token, 1, 0, '12+');
    expect(badBucket.status).toBe(400);
    const wrongInnings = await predict(fan.token, 2, 0, '6-10');
    expect(wrongInnings.status).toBe(409);
    const ok = await predict(fan.token, 1, 0, '6-10');
    expect(ok.status).toBe(201);
    expect(ok.body.prediction).toMatchObject({ innings: 1, over: 0, bucket: '6-10', points: 0, scored: false });
  });

  it('rejects duplicate predictions for the same over', async () => {
    const fan = await signupFan(server, 'Duplicate');
    const first = await predict(fan.token, 1, 0, '0-5');
    expect(first.status).toBe(201);
    const second = await predict(fan.token, 1, 0, '6-10');
    expect(second.status).toBe(409);
    expect(second.body.error).toBe('ALREADY_PREDICTED');
    // a different over is still allowed
    const next = await predict(fan.token, 1, 1, '6-10');
    expect(next.status).toBe(201);
  });

  it('locks predictions once the over begins and never lets locked predictions change', async () => {
    const fan = await signupFan(server, 'Locker');
    const ok = await predict(fan.token, 1, 0, '6-10');
    expect(ok.status).toBe(201);
    // first ball of over 0 is bowled
    expect((await tick(server, admin.token, twoRuns)).status).toBe(200);

    const late = await predict(fan.token, 1, 4, '11+'); // over 4 also cannot be predicted after over 0 started? It is future -> allowed
    expect(late.status).toBe(201);
    const lateOver1 = await predict((await signupFan(server, 'Late Fan')).token, 1, 0, '0-5');
    expect(lateOver1.status).toBe(409);
    expect(lateOver1.body.error).toBe('OVER_LOCKED');

    // No modification route exists; a second attempt for a locked over is also rejected
    const again = await predict(fan.token, 1, 0, '11+');
    expect(again.status).toBe(409);
    const stored = await request(server.app).get('/api/matches/demo/predictions').set(auth(fan.token));
    const forOver0 = stored.body.predictions.find((p: { over: number; innings: number }) => p.over === 0 && p.innings === 1);
    expect(forOver0.bucket).toBe('6-10');
    expect(stored.body.window).toMatchObject({ innings: 1, open: true });
  });

  it('scores exact (10), adjacent (3) and incorrect (0) predictions at over completion and updates the leaderboard', async () => {
    const fanExact = await signupFan(server, 'Exact Fan');
    const fanAdjacent = await signupFan(server, 'Adjacent Fan');
    const fanMiss = await signupFan(server, 'Miss Fan');

    expect((await predict(fanExact.token, 1, 0, '11+')).status).toBe(201);
    expect((await predict(fanAdjacent.token, 1, 0, '6-10')).status).toBe(201);
    expect((await predict(fanMiss.token, 1, 0, '0-5')).status).toBe(201);

    const conn = await connectSocket(server.url, {
      matchId: 'demo',
      since: (await request(server.app).get('/api/matches/demo')).body.lastSeq,
    });

    // 6 balls x 2 runs = 12 runs in over 0 -> bucket "11+"
    for (let i = 0; i < 6; i++) {
      const res = await tick(server, admin.token, twoRuns);
      expect(res.status).toBe(200);
    }

    await waitFor(() => conn.all.some((e) => e.type === 'over_complete'), 3000);
    const overEvent = conn.all.find((e) => e.type === 'over_complete') as Record<string, unknown>;
    expect(overEvent).toMatchObject({ innings: 1, over: 0, runs: 12, predictionsScored: 3 });

    // points persisted
    const board = await request(server.app).get('/api/matches/demo/leaderboard').set(auth(fanExact.token));
    expect(board.status).toBe(200);
    const entries = board.body.leaderboard as Array<{
      rank: number;
      userId: string;
      name: string;
      totalPoints: number;
      correctPredictions: number;
      exactPredictions: number;
      totalPredictions: number;
      scoredPredictions: number;
      accuracy: number;
    }>;
    const exact = entries.find((e) => e.userId === fanExact.user.id)!;
    const adjacent = entries.find((e) => e.userId === fanAdjacent.user.id)!;
    const miss = entries.find((e) => e.userId === fanMiss.user.id)!;

    expect(exact).toMatchObject({ totalPoints: 10, correctPredictions: 1, exactPredictions: 1, totalPredictions: 1, scoredPredictions: 1, accuracy: 100, rank: 1 });
    expect(adjacent).toMatchObject({ totalPoints: 3, correctPredictions: 1, exactPredictions: 0, accuracy: 100, rank: 2 });
    expect(miss).toMatchObject({ totalPoints: 0, correctPredictions: 0, exactPredictions: 0, accuracy: 0, rank: 3 });
    expect(board.body.userRank).toMatchObject({ userId: fanExact.user.id, totalPoints: 10, rank: 1 });

    // global board includes the same users
    expect(board.body.global.some((e: { userId: string }) => e.userId === fanExact.user.id)).toBe(true);

    // my prediction now shows scored + points
    const mine = await request(server.app).get('/api/matches/demo/predictions').set(auth(fanAdjacent.token));
    const p = mine.body.predictions.find((x: { over: number; innings: number }) => x.over === 0 && x.innings === 1);
    expect(p).toMatchObject({ points: 3, scored: true, bucket: '6-10' });

    // next over accepts new predictions
    expect((await predict(fanExact.token, 1, 1, '0-5')).status).toBe(201);
    conn.socket.disconnect();
  });

  it('scores an innings-ending partial over too', async () => {
    const fan = await signupFan(server, 'All Out Fan');
    expect((await predict(fan.token, 1, 0, '0-5')).status).toBe(201);
    // 10 wickets in 10 balls ends the innings mid-over
    for (let i = 0; i < 10; i++) {
      const res = await tick(server, admin.token, { batsmanRuns: 0, extras: 0, extraType: 'none', wicket: true, wicketType: 'bowled' });
      expect(res.status).toBe(200);
    }
    const board = await request(server.app).get('/api/matches/demo/leaderboard').set(auth(fan.token));
    const entry = board.body.leaderboard.find((e: { userId: string }) => e.userId === fan.user.id);
    expect(entry).toMatchObject({ totalPoints: 10, scoredPredictions: 1 });
  });
});
