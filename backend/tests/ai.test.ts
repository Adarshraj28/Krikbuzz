import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { auth, connectSocket, loginAdmin, prisma, startTestServer, stopTestServer, tick, waitFor, type TestServer, type TestUser } from './helpers';
import { REFUSAL } from '../src/ai/ask';
import { setAiProviderForTests } from '../src/ai/provider';
import { drainAiQueue } from '../src/workers/aiQueue';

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

async function resetDemo(): Promise<void> {
  const res = await request(server.app).post('/api/matches/demo/simulate').set(auth(admin.token)).send({ action: 'reset' });
  expect(res.status).toBe(200);
}

async function ask(question: string) {
  return request(server.app).post('/api/matches/demo/ask').send({ question });
}

const none = (extra: Record<string, unknown> = {}) => ({ batsmanRuns: 0, extras: 0, extraType: 'none', wicket: false, ...extra });

beforeEach(async () => {
  setAiProviderForTests(null);
  await resetDemo();
});

/**
 * Deterministic 5-ball state:
 * ball 1: Arjun Mehta 6, ball 2: Arjun 4 (10), ball 3: Arjun 1 (11) -> strike swaps,
 * ball 4: Rohan Kapoor 2, ball 5: Rohan Kapoor out (bowled, Sanjay Balaji).
 * Score: 13/1 in 0.5 overs; Arjun Mehta 11 (3 balls) not out; Vikram Singh new batsman.
 */
async function buildKnownState(): Promise<void> {
  const deliveries = [
    none({ batsmanRuns: 6 }),
    none({ batsmanRuns: 4 }),
    none({ batsmanRuns: 1 }),
    none({ batsmanRuns: 2 }),
    none({ wicket: true, wicketType: 'bowled' }),
  ];
  for (const d of deliveries) {
    const res = await tick(server, admin.token, d);
    expect(res.status).toBe(200);
  }
}

describe('Ask the Match (grounded answers from stored data)', () => {
  it('answers statistics from the database', async () => {
    await buildKnownState();

    const top = await ask('Who is the top scorer?');
    expect(top.status).toBe(200);
    expect(top.body.answer).toContain('Arjun Mehta');
    expect(top.body.answer).toContain('11');
    expect(top.body.source).toBe('database');

    const batter = await ask('How many runs does Arjun Mehta have?');
    expect(batter.body.answer).toMatch(/Arjun Mehta.*11 runs from 3 balls/);

    const wickets = await ask('How many wickets have fallen?');
    expect(wickets.body.answer).toContain('1 wicket');
    expect(wickets.body.answer).toContain('13/1');
    expect(wickets.body.answer).toContain('0.5');

    const rr = await ask('What is the current run rate?');
    expect(rr.body.answer).toContain('15.6');

    const best = await ask('Who has taken the most wickets?');
    expect(best.body.answer).toContain('Sanjay Balaji');
    expect(best.body.answer).toContain('1 wicket');

    const striker = await ask('How many runs does the current batsman have?');
    expect(striker.body.answer).toMatch(/Vikram Singh/);

    const batting = await ask('Who is batting?');
    expect(batting.body.answer).toContain('Vikram Singh');
    expect(batting.body.answer).toContain('Arjun Mehta (11 runs from 3 balls)');

    const bowler = await ask('Who is bowling?');
    expect(bowler.body.answer).toContain('Sanjay Balaji');

    const target = await ask('How many runs are needed to win?');
    expect(target.body.answer).toMatch(/does not contain a chase target yet/i);
  });

  it('refuses unsupported or out-of-scope questions', async () => {
    await buildKnownState();
    for (const q of ['Who won the 2011 World Cup?', 'What is the weather in Mumbai?', 'What will the score be tomorrow?', 'Who is the best footballer?']) {
      const res = await ask(q);
      expect(res.status).toBe(200);
      expect(res.body.answer).toBe(REFUSAL);
      expect(res.body.intent).toBe('unsupported');
    }
  });

  it('rejects AI answers that invent numbers and keeps the verified database answer', async () => {
    await buildKnownState();
    setAiProviderForTests({
      name: 'hallucinating-model',
      available: true,
      async generate() {
        return 'Arjun Mehta is the top scorer with 99 runs from 12 balls.';
      },
    });
    const res = await ask('Who is the top scorer?');
    expect(res.body.source).toBe('database');
    expect(res.body.answer).toContain('11');
    expect(res.body.answer).not.toContain('99');
  });

  it('uses the LLM only to rephrase a grounded answer', async () => {
    await buildKnownState();
    setAiProviderForTests({
      name: 'grounded-model',
      available: true,
      async generate() {
        return 'Arjun Mehta leads the scoring for Mumbai Titans with 11 runs.';
      },
    });
    const res = await ask('Who is the top scorer?');
    expect(res.body.source).toBe('ai');
    expect(res.body.answer).toContain('Arjun Mehta');
    expect(res.body.answer).toContain('11');
  });
});

describe('AI commentary (async, non-blocking)', () => {
  it('generates AI commentary asynchronously without delaying the ball broadcast', async () => {
    let release!: (value: string) => void;
    const gate = new Promise<string>((resolve) => {
      release = resolve;
    });
    setAiProviderForTests({
      name: 'slow-model',
      available: true,
      async generate() {
        return gate;
      },
    });

    const conn = await connectSocket(server.url, {
      matchId: 'demo',
      since: (await request(server.app).get('/api/matches/demo')).body.lastSeq,
    });

    const started = Date.now();
    const res = await tick(server, admin.token, none({ batsmanRuns: 4 }));
    const tickMs = Date.now() - started;
    expect(res.status).toBe(200);
    // Ball was broadcast immediately with fallback commentary and AI still pending
    await waitFor(() => conn.all.some((e) => e.type === 'ball'), 3000);
    const ballEvent = conn.all.find((e) => e.type === 'ball') as Record<string, unknown>;
    expect(ballEvent.commentarySource).toBe('fallback');
    expect(tickMs).toBeLessThan(1000);
    const pending = await prisma.ball.findUnique({ where: { id: res.body.ball.id } });
    expect(pending?.commentaryStatus).toBe('pending');

    // Now let the AI finish: grounded line referencing only known facts
    release('Arjun Mehta cracks it through the covers for four!');
    await waitFor(() => conn.all.some((e) => e.type === 'commentary'), 4000);
    const commentaryEvent = conn.all.find((e) => e.type === 'commentary') as Record<string, unknown>;
    expect(commentaryEvent).toMatchObject({ seq: res.body.ball.seq, commentarySource: 'ai' });
    expect(String(commentaryEvent.commentary)).toContain('four');
    const updated = await prisma.ball.findUnique({ where: { id: res.body.ball.id } });
    expect(updated).toMatchObject({ commentarySource: 'ai', commentaryStatus: 'done' });
    conn.socket.disconnect();
  });

  it('rejects hallucinated commentary and keeps deterministic fallback', async () => {
    setAiProviderForTests({
      name: 'number-hallucinator',
      available: true,
      async generate() {
        return 'Arjun Mehta now has 73 runs this tournament!';
      },
    });
    const res = await tick(server, admin.token, none({ batsmanRuns: 1 }));
    expect(res.status).toBe(200);
    // 73 is not part of this delivery's facts -> fallback must remain
    await drainAiQueue(5000);
    const ball = await prisma.ball.findUnique({ where: { id: res.body.ball.id } });
    expect(ball?.commentarySource).toBe('fallback');
    expect(ball?.commentary).toContain('1 run');
    expect(ball?.commentary).not.toContain('73');
  });

  it('works with deterministic commentary when no AI provider is configured', async () => {
    const res = await tick(server, admin.token, none({ wicket: true, wicketType: 'bowled' }));
    await drainAiQueue(5000);
    const ball = await prisma.ball.findUnique({ where: { id: res.body.ball.id } });
    expect(ball?.commentarySource).toBe('fallback');
    expect(ball?.commentary).toMatch(/OUT/);
    expect(ball?.commentary).toContain('Arjun Mehta');
  });
});

describe('innings summary and match lifecycle', () => {
  it('creates an innings summary, ends the match and auto-resets the demo cycle with increasing seq', async () => {
    const conn = await connectSocket(server.url, {
      matchId: 'demo',
      since: (await request(server.app).get('/api/matches/demo')).body.lastSeq,
    });
    const base = (await request(server.app).get('/api/matches/demo')).body.lastSeq as number;

    // 10 wickets: innings 1 ends all out for 0, second innings starts with target 1
    for (let i = 0; i < 10; i++) {
      const res = await tick(server, admin.token, none({ wicket: true, wicketType: 'bowled' }));
      expect(res.status).toBe(200);
    }
    await waitFor(() => conn.all.some((e) => e.type === 'innings_end'), 3000);
    const inningsEnd = conn.all.find((e) => e.type === 'innings_end') as { summary: { innings: number; summary: string; highlights: string[] } };
    expect(inningsEnd.summary.innings).toBe(1);
    expect(inningsEnd.summary.summary).toContain('Mumbai Titans scored 0/10');
    expect(inningsEnd.summary.highlights).toHaveLength(3);

    const mid = await request(server.app).get('/api/matches/demo');
    expect(mid.body.match).toMatchObject({ status: 'LIVE', currentInnings: 2, totalRuns: 0, wickets: 0, target: 1, firstInningsRuns: 0 });
    expect(mid.body.summaries).toHaveLength(1);
    expect(mid.body.summaries[0].highlights).toHaveLength(3);

    // Ask the Match can use the stored summary
    const summaryAnswer = await ask('Give me the innings summary');
    expect(summaryAnswer.body.answer).toContain('Mumbai Titans scored 0/10');

    // First ball of the chase: 1 run reaches the target of 1 -> match ends
    const finalBall = await tick(server, admin.token, none({ batsmanRuns: 1 }));
    expect(finalBall.status).toBe(200);
    expect(finalBall.body.matchEnded).toBe(true);
    await waitFor(() => conn.all.some((e) => e.type === 'match_end'), 3000);
    const done = await request(server.app).get('/api/matches/demo');
    expect(done.body.match.status).toBe('COMPLETED');
    expect(done.body.match.resultText).toBe('Chennai Chargers won by 10 wickets');

    // Next tick automatically starts a fresh cycle; seq keeps increasing
    const next = await tick(server, admin.token, none({ batsmanRuns: 1 }));
    expect(next.status).toBe(200);
    // the completed chase ball was seq base+11; reset happens first, so this ball is base+12
    expect(next.body.ball.seq).toBe(base + 12);
    const fresh = await request(server.app).get('/api/matches/demo');
    expect(fresh.body.match).toMatchObject({ status: 'LIVE', currentInnings: 1, totalRuns: 1, wickets: 0, legalBalls: 1 });
    expect(fresh.body.match.cycle).toBeGreaterThan(done.body.match.cycle);

    // Ask about the new cycle is clean (no stale top scorer)
    const top = await ask('Who is the top scorer?');
    expect(top.body.answer).toContain('Arjun Mehta');
    expect(top.body.answer).toContain('1 run');
    conn.socket.disconnect();
  });

  it('refines the innings summary with AI when the provider returns grounded JSON', async () => {
    setAiProviderForTests({
      name: 'summary-model',
      available: true,
      async generate() {
        return JSON.stringify({
          summary: 'Mumbai Titans were bowled out for 0 in 1.4 overs, with Chennai Chargers bowlers taking all 10 wickets.',
          highlights: [
            'Chennai Chargers bowlers shared all 10 wickets.',
            'Mumbai Titans were dismissed for 0 runs in 1.4 overs.',
            'The target for Chennai Chargers is 1 run.',
          ],
        });
      },
    });
    for (let i = 0; i < 10; i++) {
      await tick(server, admin.token, none({ wicket: true, wicketType: 'bowled' }));
    }
    await drainAiQueue(6000);
    await waitFor(async () => {
      const res = await request(server.app).get('/api/matches/demo');
      return res.body.summaries[0]?.source === 'ai';
    }, 4000);
    const res = await request(server.app).get('/api/matches/demo');
    expect(res.body.summaries[0].source).toBe('ai');
    expect(res.body.summaries[0].highlights).toHaveLength(3);
  });
});
