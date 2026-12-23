import { Router } from 'express';
import { prisma } from '../config/prisma';
import { redisManager } from '../config/redis';
import { asyncHandler, HttpError } from '../middleware/error';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { loadMatchContext, matchSummary } from '../matches/context';
import { simulatorWorker } from '../simulator/worker';
import { aiQueueStats } from '../workers/aiQueue';
import { getAiProvider } from '../ai/provider';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireAdmin);

/** GET /api/admin/users */
adminRouter.get(
  '/users',
  asyncHandler(async (_req, res) => {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, email: true, role: true, createdAt: true },
      take: 500,
    });
    res.json({ users });
  }),
);

/** GET /api/admin/chat?status=APPROVED|REJECTED|PENDING&matchId= */
adminRouter.get(
  '/chat',
  asyncHandler(async (req, res) => {
    const status = String(req.query.status ?? '').toUpperCase();
    const matchId = typeof req.query.matchId === 'string' && req.query.matchId ? req.query.matchId : undefined;
    const where: Record<string, unknown> = {};
    if (status === 'APPROVED' || status === 'REJECTED' || status === 'PENDING') where.moderationStatus = status;
    if (matchId) where.matchId = matchId;
    const rows = await prisma.chatMessage.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: { user: { select: { name: true, email: true } } },
    });
    res.json({
      messages: rows.map((m) => ({
        id: m.id,
        matchId: m.matchId,
        userId: m.userId,
        name: m.user.name,
        email: m.user.email,
        text: m.text,
        moderationStatus: m.moderationStatus,
        moderationReason: m.moderationReason,
        createdAt: m.createdAt,
      })),
    });
  }),
);

/** GET /api/admin/matches/:id/state - inspect match state and simulator memory */
adminRouter.get(
  '/matches/:id/state',
  asyncHandler(async (req, res) => {
    const ctx = await loadMatchContext(String(req.params.id));
    if (!ctx) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');
    res.json({
      match: matchSummary(ctx.match),
      engineState: ctx.match.engineState,
      scorecard: ctx.scorecard,
      summaries: ctx.summaries,
      ballCount: ctx.balls.length,
    });
  }),
);

/** GET /api/admin/health - system health for the admin dashboard */
adminRouter.get(
  '/health',
  asyncHandler(async (_req, res) => {
    let db: 'ok' | 'error' = 'ok';
    let dbLatencyMs: number | null = null;
    try {
      const started = Date.now();
      await prisma.$queryRaw`SELECT 1`;
      dbLatencyMs = Date.now() - started;
    } catch {
      db = 'error';
    }
    const [users, matches, balls, predictions, chatMessages, rejectedMessages, summaries] = await Promise.all([
      prisma.user.count(),
      prisma.match.count(),
      prisma.ball.count(),
      prisma.prediction.count(),
      prisma.chatMessage.count(),
      prisma.chatMessage.count({ where: { moderationStatus: 'REJECTED' } }),
      prisma.inningsSummary.count(),
    ]);
    res.json({
      status: db === 'ok' ? 'ok' : 'degraded',
      db,
      dbLatencyMs,
      redis: redisManager.mode,
      ai: { provider: getAiProvider().name, available: getAiProvider().available, queue: aiQueueStats() },
      simulator: simulatorWorker.status(),
      uptimeSec: Math.round(process.uptime()),
      counts: { users, matches, balls, predictions, chatMessages, rejectedMessages, summaries },
    });
  }),
);
