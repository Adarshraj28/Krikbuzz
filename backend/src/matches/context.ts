import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../config/prisma';
import { buildInningsScorecard, buildMatchScorecard, parseEngineState, type MatchLike, type ScoreBall } from '../cricket/scorecard';
import type { EngineState } from '../cricket/scorecard';

type Db = PrismaClient | Prisma.TransactionClient;

export interface MatchContext {
  match: NonNullable<Awaited<ReturnType<PrismaClient['match']['findUnique']>>>;
  balls: ScoreBall[];
  summaries: Array<{ id: string; innings: number; summary: string; highlights: string[]; source: string; createdAt: Date }>;
  scorecard: ReturnType<typeof buildMatchScorecard>;
}

export async function loadMatchContext(matchId: string, db: Db = prisma): Promise<MatchContext | null> {
  const match = await db.match.findUnique({ where: { id: matchId } });
  if (!match) return null;
  const [balls, summaries] = await Promise.all([
    db.ball.findMany({
      where: { matchId, cycle: match.cycle },
      orderBy: { seq: 'asc' },
      select: {
        seq: true,
        innings: true,
        over: true,
        ball: true,
        batsman: true,
        bowler: true,
        batsmanRuns: true,
        extras: true,
        extraType: true,
        totalRuns: true,
        wicket: true,
        wicketType: true,
        commentary: true,
        createdAt: true,
      },
    }),
    db.inningsSummary.findMany({
      where: { matchId, cycle: match.cycle },
      orderBy: { innings: 'asc' },
      select: { id: true, innings: true, summary: true, highlights: true, source: true, createdAt: true },
    }),
  ]);
  const scorecard = buildMatchScorecard(match as unknown as MatchLike, balls as ScoreBall[]);
  return { match, balls: balls as ScoreBall[], summaries, scorecard };
}

export function matchSummary(match: {
  id: string;
  name: string;
  teamA: string;
  teamB: string;
  status: string;
  currentInnings: number;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  cycle: number;
  lastSeq: number;
  firstInningsRuns: number | null;
  target: number | null;
  oversPerInnings: number;
  maxWickets: number;
  simulatorRunning: boolean;
  resultText: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  const overs = `${Math.floor(match.legalBalls / 6)}.${match.legalBalls % 6}`;
  return {
    id: match.id,
    name: match.name,
    teamA: match.teamA,
    teamB: match.teamB,
    status: match.status,
    currentInnings: match.currentInnings,
    totalRuns: match.totalRuns,
    wickets: match.wickets,
    legalBalls: match.legalBalls,
    overs,
    runRate: match.legalBalls > 0 ? Math.round((match.totalRuns / (match.legalBalls / 6)) * 100) / 100 : 0,
    cycle: match.cycle,
    lastSeq: match.lastSeq,
    firstInningsRuns: match.firstInningsRuns,
    target: match.target,
    oversPerInnings: match.oversPerInnings,
    maxWickets: match.maxWickets,
    simulatorRunning: match.simulatorRunning,
    resultText: match.resultText,
    createdAt: match.createdAt,
    updatedAt: match.updatedAt,
  };
}

export type MatchSummary = ReturnType<typeof matchSummary>;

export function parseStateOrNull(raw: unknown): EngineState {
  return parseEngineState(raw);
}

export { buildInningsScorecard };
