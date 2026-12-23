import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { asyncHandler, HttpError } from '../middleware/error';
import { optionalAuth, requireAdmin, requireAuth } from '../middleware/auth';
import { loadMatchContext, matchSummary } from './context';
import { ballToJson } from './serializers';
import { EXTRA_TYPES, type DeliveryInput } from '../cricket/engine';
import { computePredictionWindow } from '../predictions/service';
import { matchPredictionsRouter, matchLeaderboardRouter } from '../predictions/routes';
import { matchChatRouter } from '../chat/routes';
import { askMatch } from '../ai/ask';
import { ensureLiveForTick, processDelivery, resetMatchCycle } from '../simulator/service';
import { generateDelivery } from '../simulator/generator';
import { env } from '../config/env';

export const matchesRouter = Router();

const askLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: env.isTest ? 100000 : 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'RATE_LIMITED', message: 'Too many questions. Try again in a minute.' },
});

// ---------------------------------------------------------------------------
// GET /api/matches
// ---------------------------------------------------------------------------
matchesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const matches = await prisma.match.findMany();
    const order: Record<string, number> = { LIVE: 0, UPCOMING: 1, COMPLETED: 2 };
    matches.sort((a, b) => {
      const byStatus = (order[a.status] ?? 9) - (order[b.status] ?? 9);
      if (byStatus !== 0) return byStatus;
      if (a.status === 'COMPLETED') return b.createdAt.getTime() - a.createdAt.getTime();
      return a.createdAt.getTime() - b.createdAt.getTime();
    });
    res.json({ matches: matches.map((m) => matchSummary(m)) });
  }),
);

// ---------------------------------------------------------------------------
// GET /api/matches/:id - live match centre snapshot
// ---------------------------------------------------------------------------
matchesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const ctx = await loadMatchContext(String(req.params.id));
    if (!ctx) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');
    res.json({
      match: matchSummary(ctx.match),
      scorecard: ctx.scorecard,
      summaries: ctx.summaries,
      recentBalls: ctx.balls.slice(-60).map((b) => ({
        seq: b.seq,
        innings: b.innings,
        over: b.over,
        ball: b.ball,
        batsman: b.batsman,
        bowler: b.bowler,
        batsmanRuns: b.batsmanRuns,
        extras: b.extras,
        extraType: b.extraType,
        totalRuns: b.totalRuns,
        wicket: b.wicket,
        wicketType: b.wicketType,
        commentary: b.commentary,
        createdAt: b.createdAt,
      })),
      lastSeq: ctx.match.lastSeq,
      predictionWindow: computePredictionWindow(ctx.match, ctx.balls),
    });
  }),
);

// ---------------------------------------------------------------------------
// GET /api/matches/:id/balls?since=<seq>
// ---------------------------------------------------------------------------
matchesRouter.get(
  '/:id/balls',
  asyncHandler(async (req, res) => {
    const matchId = String(req.params.id);
    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!match) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');

    const sinceRaw = req.query.since;
    const hasSince = typeof sinceRaw === 'string' && sinceRaw.trim() !== '';
    const since = hasSince ? Math.max(0, Number.parseInt(String(sinceRaw), 10) || 0) : null;
    const limitRaw = Number.parseInt(String(req.query.limit ?? ''), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 5000) : hasSince ? 5000 : 200;

    let balls;
    if (since !== null) {
      balls = await prisma.ball.findMany({
        where: { matchId, seq: { gt: since } },
        orderBy: { seq: 'asc' },
        take: limit,
      });
    } else {
      // No cursor: return the most recent deliveries, oldest first.
      const latest = await prisma.ball.findMany({
        where: { matchId },
        orderBy: { seq: 'desc' },
        take: limit,
      });
      balls = latest.reverse();
    }
    res.json({ balls: balls.map(ballToJson) });
  }),
);

// ---------------------------------------------------------------------------
// GET /api/matches/:id/summaries
// ---------------------------------------------------------------------------
matchesRouter.get(
  '/:id/summaries',
  asyncHandler(async (req, res) => {
    const matchId = String(req.params.id);
    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!match) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');
    const summaries = await prisma.inningsSummary.findMany({ where: { matchId }, orderBy: [{ cycle: 'desc' }, { innings: 'asc' }], take: 20 });
    res.json({ summaries });
  }),
);

// ---------------------------------------------------------------------------
// POST /api/matches/:id/ask
// ---------------------------------------------------------------------------
const askSchema = z.object({ question: z.string().trim().min(2, 'Ask a question').max(300) });

matchesRouter.post(
  '/:id/ask',
  optionalAuth,
  askLimiter,
  asyncHandler(async (req, res) => {
    const matchId = String(req.params.id);
    const { question } = askSchema.parse(req.body);
    const result = await askMatch(matchId, question);
    if (!result) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');
    res.json({ answer: result.answer, source: result.source, intent: result.intent });
  }),
);

// ---------------------------------------------------------------------------
// POST /api/matches/:id/simulate (admin only)
// ---------------------------------------------------------------------------
const deliverySchema = z.object({
  batsmanRuns: z.number().int().min(0).max(10).default(0),
  extras: z.number().int().min(0).max(10).default(0),
  extraType: z.enum(EXTRA_TYPES as [string, ...string[]]).default('none'),
  wicket: z.boolean().default(false),
  wicketType: z.string().max(40).nullable().optional(),
});

const simulateSchema = z.object({
  action: z.enum(['start', 'stop', 'reset', 'tick']).default('start'),
  delivery: deliverySchema.optional(),
});

matchesRouter.post(
  '/:id/simulate',
  requireAuth,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const matchId = String(req.params.id);
    const { action, delivery } = simulateSchema.parse(req.body ?? {});
    const existing = await prisma.match.findUnique({ where: { id: matchId } });
    if (!existing) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');

    if (action === 'start' || action === 'stop') {
      const updated = await prisma.match.update({
        where: { id: matchId },
        data: { simulatorRunning: action === 'start' },
      });
      res.json({ ok: true, action, simulatorRunning: updated.simulatorRunning, match: matchSummary(updated) });
      return;
    }

    if (action === 'reset') {
      const { match, reset } = await resetMatchCycle(matchId);
      res.json({ ok: true, action, reset, match });
      return;
    }

    // action === 'tick': one immediate delivery
    await ensureLiveForTick(matchId);
    const input: DeliveryInput = delivery
      ? {
          batsmanRuns: delivery.batsmanRuns,
          extras: delivery.extras,
          extraType: delivery.extraType as DeliveryInput['extraType'],
          wicket: delivery.wicket,
          wicketType: delivery.wicket ? (delivery.wicketType ?? 'out') : null,
        }
      : generateDelivery();
    const result = await processDelivery(matchId, input);
    res.json({
      ok: true,
      action,
      ball: result.ball,
      match: result.match,
      events: result.events,
      inningEnded: result.inningEnded,
      matchEnded: result.matchEnded,
    });
  }),
);

// Nested routers
matchesRouter.use('/:id/predictions', matchPredictionsRouter);
matchesRouter.use('/:id/leaderboard', matchLeaderboardRouter);
matchesRouter.use('/:id/chat', matchChatRouter);
