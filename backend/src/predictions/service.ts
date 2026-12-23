import { z } from 'zod';
import type { Match } from '@prisma/client';
import { prisma } from '../config/prisma';
import { BUCKETS, scorePrediction, type Bucket } from '../cricket/engine';
import { HttpError } from '../middleware/error';

export const createPredictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(0).max(49),
  bucket: z.enum(BUCKETS),
});

export interface PredictionView {
  id: string;
  userId: string;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: string;
  points: number;
  scored: boolean;
  createdAt: Date;
}

export interface PredictionWindow {
  innings: number;
  over: number | null;
  open: boolean;
  /** Human readable hint for the UI */
  reason: string;
}

/** The next over that can still be predicted (0-indexed, same as Ball.over). */
export function computePredictionWindow(
  match: Pick<Match, 'status' | 'currentInnings' | 'legalBalls' | 'oversPerInnings' | 'cycle'>,
  currentInningsBalls: Array<{ over: number; innings: number }>,
): PredictionWindow {
  if (match.status !== 'LIVE' || (match.currentInnings !== 1 && match.currentInnings !== 2)) {
    return { innings: match.currentInnings || 1, over: null, open: false, reason: 'Match is not live' };
  }
  const innings = match.currentInnings;
  const currentOver = Math.floor(match.legalBalls / 6);
  const overInProgress = currentInningsBalls.some((b) => b.innings === innings && b.over === currentOver);
  const nextOver = overInProgress ? currentOver + 1 : currentOver;
  if (nextOver >= match.oversPerInnings) {
    return { innings, over: null, open: false, reason: 'Innings is complete' };
  }
  return { innings, over: nextOver, open: true, reason: `Predict runs in over ${nextOver + 1}` };
}

function toView(p: PredictionView): PredictionView {
  return {
    id: p.id,
    userId: p.userId,
    matchId: p.matchId,
    cycle: p.cycle,
    innings: p.innings,
    over: p.over,
    bucket: p.bucket,
    points: p.points,
    scored: p.scored,
    createdAt: p.createdAt,
  };
}

/**
 * Create an over prediction. Locking, duplicate checks and innings checks all run
 * inside a transaction that locks the match row, so a prediction cannot sneak in
 * while the same over's first ball is being persisted.
 */
export async function createPrediction(
  userId: string,
  matchId: string,
  input: z.infer<typeof createPredictionSchema>,
): Promise<PredictionView> {
  try {
    const created = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Match" WHERE id = ${matchId} FOR UPDATE`;
        const match = await tx.match.findUnique({ where: { id: matchId } });
        if (!match) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');
        if (match.status !== 'LIVE') throw new HttpError(409, 'Predictions are closed because the match is not live', 'MATCH_NOT_LIVE');
        if (match.currentInnings !== input.innings) {
          throw new HttpError(409, `Innings ${input.innings} is not the active innings`, 'INNINGS_NOT_ACTIVE');
        }
        if (input.over >= match.oversPerInnings) {
          throw new HttpError(400, `Over must be between 0 and ${match.oversPerInnings - 1}`, 'INVALID_OVER');
        }

        const existing = await tx.prediction.findUnique({
          where: {
            userId_matchId_cycle_innings_over: {
              userId,
              matchId,
              cycle: match.cycle,
              innings: input.innings,
              over: input.over,
            },
          },
        });
        if (existing) throw new HttpError(409, 'You already made a prediction for this over', 'ALREADY_PREDICTED');

        // Locked once any delivery of this over (or a later over) has been persisted.
        const started = await tx.ball.findFirst({
          where: { matchId, cycle: match.cycle, innings: input.innings, over: { gte: input.over } },
          select: { seq: true },
        });
        if (started) {
          throw new HttpError(409, `Over ${input.over + 1} has already started. Predictions are locked.`, 'OVER_LOCKED');
        }

        const nextOver = Math.floor(match.legalBalls / 6) + (await tx.ball.findFirst({
          where: { matchId, cycle: match.cycle, innings: input.innings, over: Math.floor(match.legalBalls / 6) },
          select: { id: true },
        }) ? 1 : 0);
        if (input.over < nextOver) {
          throw new HttpError(409, 'This over has already started. Predictions are locked.', 'OVER_LOCKED');
        }

        return tx.prediction.create({
          data: {
            userId,
            matchId,
            cycle: match.cycle,
            innings: input.innings,
            over: input.over,
            bucket: input.bucket,
          },
        });
      },
      { timeout: 15000, maxWait: 10000 },
    );
    return toView(created as PredictionView);
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === 'P2002') throw new HttpError(409, 'You already made a prediction for this over', 'ALREADY_PREDICTED');
    throw err;
  }
}

export async function getUserPredictions(userId: string, matchId: string): Promise<PredictionView[]> {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { cycle: true } });
  if (!match) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');
  const rows = await prisma.prediction.findMany({
    where: { userId, matchId, cycle: match.cycle },
    orderBy: [{ innings: 'asc' }, { over: 'asc' }],
  });
  return rows.map((r) => toView(r as PredictionView));
}

// ---------------------------------------------------------------------------
// Leaderboard
// ---------------------------------------------------------------------------

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  correctPredictions: number;
  exactPredictions: number;
  totalPredictions: number;
  scoredPredictions: number;
  accuracy: number;
}

async function buildLeaderboard(where: { matchId?: string; cycle?: number }): Promise<LeaderboardEntry[]> {
  const base = { ...where };
  const [totals, scored, correct, exact] = await Promise.all([
    prisma.prediction.groupBy({ by: ['userId'], where: base, _sum: { points: true }, _count: { _all: true } }),
    prisma.prediction.groupBy({ by: ['userId'], where: { ...base, scored: true }, _count: { _all: true } }),
    prisma.prediction.groupBy({ by: ['userId'], where: { ...base, scored: true, points: { gt: 0 } }, _count: { _all: true } }),
    prisma.prediction.groupBy({ by: ['userId'], where: { ...base, scored: true, points: 10 }, _count: { _all: true } }),
  ]);

  const userIds = totals.map((t) => t.userId);
  if (userIds.length === 0) return [];
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
  const nameById = new Map(users.map((u) => [u.id, u.name]));

  const scoredMap = new Map(scored.map((s) => [s.userId, s._count._all]));
  const correctMap = new Map(correct.map((s) => [s.userId, s._count._all]));
  const exactMap = new Map(exact.map((s) => [s.userId, s._count._all]));

  const entries = totals.map((t) => {
    const scoredCount = scoredMap.get(t.userId) ?? 0;
    const correctCount = correctMap.get(t.userId) ?? 0;
    return {
      userId: t.userId,
      name: nameById.get(t.userId) ?? 'Cricket Fan',
      totalPoints: t._sum.points ?? 0,
      correctPredictions: correctCount,
      exactPredictions: exactMap.get(t.userId) ?? 0,
      totalPredictions: t._count._all,
      scoredPredictions: scoredCount,
      accuracy: scoredCount > 0 ? Math.round((correctCount / scoredCount) * 10000) / 100 : 0,
      rank: 0,
    };
  });

  entries.sort((a, b) => b.totalPoints - a.totalPoints || b.correctPredictions - a.correctPredictions || a.name.localeCompare(b.name));
  let lastPoints: number | null = null;
  let lastRank = 0;
  entries.forEach((e, idx) => {
    if (lastPoints === null || e.totalPoints !== lastPoints) {
      lastRank = idx + 1;
      lastPoints = e.totalPoints;
    }
    e.rank = lastRank;
  });
  return entries;
}

export interface LeaderboardResult {
  matchId: string;
  cycle: number;
  leaderboard: LeaderboardEntry[];
  global: LeaderboardEntry[];
  userRank: LeaderboardEntry | null;
  updatedAt: Date;
}

export async function getLeaderboard(matchId: string, userId?: string): Promise<LeaderboardResult> {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true, cycle: true } });
  if (!match) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');
  const [matchEntries, globalEntries] = await Promise.all([
    buildLeaderboard({ matchId, cycle: match.cycle }),
    buildLeaderboard({}),
  ]);
  const userRank = userId ? (matchEntries.find((e) => e.userId === userId) ?? null) : null;
  return {
    matchId,
    cycle: match.cycle,
    leaderboard: matchEntries.slice(0, 100),
    global: globalEntries.slice(0, 50),
    userRank,
    updatedAt: new Date(),
  };
}

export { scorePrediction };
export type { Bucket };
