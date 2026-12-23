import type { Match } from '@prisma/client';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import {
  applyDelivery,
  scorePrediction,
  shouldSwapStrike,
  validateDelivery,
  type Bucket,
  type DeliveryInput,
  type ExtraType,
} from '../cricket/engine';
import {
  computeResultText,
  defaultEngineState,
  parseEngineState,
  type EngineState,
  type ScoreBall,
} from '../cricket/scorecard';
import { BOWLER_ORDER, squadFor } from '../cricket/teams';
import { HttpError } from '../middleware/error';
import { bus } from '../realtime/bus';
import { buildFallbackCommentary, generateAiCommentary, type CommentaryInput } from '../ai/commentary';
import { buildFallbackSummary, buildSummaryFacts, generateInningsSummary } from '../ai/summary';
import { enqueueAiJob } from '../workers/aiQueue';
import { matchSummary, type MatchSummary } from '../matches/context';

export interface ProcessResult {
  ball: {
    id: string;
    seq: number;
    innings: number;
    over: number;
    ball: number;
    batsman: string;
    bowler: string;
    batsmanRuns: number;
    extras: number;
    extraType: string;
    totalRuns: number;
    wicket: boolean;
    wicketType: string | null;
    commentary: string;
    commentarySource: string;
    createdAt: Date;
  };
  match: MatchSummary;
  events: string[];
  inningEnded: boolean;
  matchEnded: boolean;
  overCompleted: boolean;
  overRuns: number | null;
  predictionsScored: number;
}

function toScoreAfter(applied: { totalRuns: number; wickets: number; legalBalls: number }) {
  return { totalRuns: applied.totalRuns, wickets: applied.wickets, legalBalls: applied.legalBalls };
}

function ballRowToScoreBall(b: {
  seq: number;
  innings: number;
  over: number;
  ball: number;
  batsman: string;
  bowler: string;
  batsmanRuns: number;
  extras: number;
  extraType: string;
  totalRuns: number;
  wicket: boolean;
  wicketType: string | null;
  commentary: string;
  createdAt: Date;
}): ScoreBall {
  return { ...b };
}

/**
 * Core delivery pipeline.
 *
 * Transaction: lock match row -> validate -> assign seq -> persist ball ->
 * update match state -> score over predictions -> build innings summary.
 * After commit: broadcast ball (Redis pub/sub), then AI commentary async.
 */
export async function processDelivery(matchId: string, input: DeliveryInput): Promise<ProcessResult> {
  const validationError = validateDelivery(input);
  if (validationError) throw new HttpError(400, validationError, 'INVALID_DELIVERY');

  const outcome = await prisma.$transaction(
    async (tx) => {
      // Row-level lock serialises concurrent deliveries for this match.
      await tx.$queryRaw`SELECT id FROM "Match" WHERE id = ${matchId} FOR UPDATE`;
      const match = await tx.match.findUnique({ where: { id: matchId } });
      if (!match) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');
      if (match.status !== 'LIVE') throw new HttpError(409, 'Match is not live', 'MATCH_NOT_LIVE');

      const innings = match.currentInnings;
      if (innings !== 1 && innings !== 2) throw new HttpError(409, 'Match has no active innings', 'NO_INNINGS');

      const state = parseEngineState(match.engineState);
      const battingTeam = innings === 1 ? match.teamA : match.teamB;
      const bowlingTeam = innings === 1 ? match.teamB : match.teamA;
      const battingSquad = squadFor(battingTeam);
      const bowlingSquad = squadFor(bowlingTeam);

      const striker = battingSquad[state.strikerIndex];
      const nonStriker = battingSquad[state.nonStrikerIndex];
      const bowler = bowlingSquad[BOWLER_ORDER[state.bowlerIndex % BOWLER_ORDER.length]];
      if (!striker || !nonStriker || !bowler) throw new HttpError(409, 'Invalid simulator state', 'BAD_ENGINE_STATE');

      const over = Math.floor(match.legalBalls / 6);
      const ballInOver = (match.legalBalls % 6) + 1;
      const seq = match.lastSeq + 1;

      const applied = applyDelivery(
        { totalRuns: match.totalRuns, wickets: match.wickets, legalBalls: match.legalBalls },
        input,
        { oversPerInnings: match.oversPerInnings, maxWickets: match.maxWickets, target: innings === 2 ? match.target : null },
      );

      // --- next engine state ---
      const next: EngineState = { ...state };
      if (input.wicket && !applied.inningsEnded) {
        next.strikerIndex = state.nextBatsmanIndex;
        next.nextBatsmanIndex = state.nextBatsmanIndex + 1;
      } else if (shouldSwapStrike(input)) {
        next.strikerIndex = state.nonStrikerIndex;
        next.nonStrikerIndex = state.strikerIndex;
      }
      if (applied.overCompleted) {
        const tmp = next.strikerIndex;
        next.strikerIndex = next.nonStrikerIndex;
        next.nonStrikerIndex = tmp;
        next.bowlerIndex = (state.bowlerIndex + 1) % BOWLER_ORDER.length;
      }

      const commentaryInput: CommentaryInput = {
        seq,
        innings,
        over,
        ball: ballInOver,
        batsman: striker,
        bowler,
        batsmanRuns: input.batsmanRuns,
        extras: input.extras,
        extraType: input.extraType,
        totalRuns: applied.runsOnBall,
        wicket: input.wicket,
        wicketType: input.wicket ? (input.wicketType ?? 'out') : null,
        scoreAfter: toScoreAfter(applied),
        battingTeam,
        bowlingTeam,
        target: match.target,
      };
      const fallbackCommentary = buildFallbackCommentary(commentaryInput);

      // --- match update ---
      let matchData: Record<string, unknown>;
      let resultText: string | null = null;
      if (applied.inningsEnded && innings === 1) {
        matchData = {
          totalRuns: 0,
          wickets: 0,
          legalBalls: 0,
          currentInnings: 2,
          firstInningsRuns: applied.totalRuns,
          target: applied.totalRuns + 1,
          engineState: defaultEngineState(),
          lastSeq: seq,
        };
      } else if (applied.matchEnded) {
        resultText = computeResultText(match.teamA, match.teamB, {
          chasingRuns: applied.totalRuns,
          chasingWickets: applied.wickets,
          target: match.target as number,
          maxWickets: match.maxWickets,
        });
        matchData = {
          totalRuns: applied.totalRuns,
          wickets: applied.wickets,
          legalBalls: applied.legalBalls,
          status: 'COMPLETED',
          resultText,
          engineState: next,
          lastSeq: seq,
        };
      } else {
        matchData = {
          totalRuns: applied.totalRuns,
          wickets: applied.wickets,
          legalBalls: applied.legalBalls,
          engineState: next,
          lastSeq: seq,
        };
      }

      // --- persist ball (immutable delivery record) ---
      const ball = await tx.ball.create({
        data: {
          matchId,
          cycle: match.cycle,
          seq,
          innings,
          over,
          ball: ballInOver,
          batsman: striker,
          bowler,
          batsmanRuns: input.batsmanRuns,
          extras: input.extras,
          extraType: input.extraType,
          totalRuns: applied.runsOnBall,
          wicket: input.wicket,
          wicketType: input.wicket ? (input.wicketType ?? 'out') : null,
          commentary: fallbackCommentary,
          commentarySource: 'fallback',
          commentaryStatus: 'pending',
        },
      });

      const updated = await tx.match.update({ where: { id: matchId }, data: matchData as never });

      // --- score predictions for the over that just finished ---
      let overRuns: number | null = null;
      let predictionsScored = 0;
      if (applied.overCompleted || applied.inningsEnded) {
        const agg = await tx.ball.aggregate({
          _sum: { totalRuns: true },
          where: { matchId, cycle: match.cycle, innings, over },
        });
        overRuns = agg._sum.totalRuns ?? 0;
        const preds = await tx.prediction.findMany({
          where: { matchId, cycle: match.cycle, innings, over, scored: false },
        });
        for (const p of preds) {
          const scored = scorePrediction(p.bucket as Bucket, overRuns);
          await tx.prediction.update({ where: { id: p.id }, data: { points: scored.points, scored: true } });
          predictionsScored += 1;
        }
      }

      // --- innings summary (deterministic first; refined by AI after commit) ---
      let summaryRow: { id: string; innings: number; summary: string; highlights: string[]; source: string; createdAt: Date } | null = null;
      let summaryFacts: ReturnType<typeof buildSummaryFacts> | null = null;
      if (applied.inningsEnded) {
        const inningsBalls = await tx.ball.findMany({ where: { matchId, cycle: match.cycle, innings }, orderBy: { seq: 'asc' } });
        summaryFacts = buildSummaryFacts(match, innings, inningsBalls.map((b) => ballRowToScoreBall(b)), resultText);
        const fallback = buildFallbackSummary(summaryFacts);
        summaryRow = await tx.inningsSummary.upsert({
          where: { matchId_cycle_innings: { matchId, cycle: match.cycle, innings } },
          create: {
            matchId,
            cycle: match.cycle,
            innings,
            summary: fallback.summary,
            highlights: fallback.highlights,
            source: 'fallback',
          },
          update: { summary: fallback.summary, highlights: fallback.highlights, source: 'fallback' },
        });
      }

      return {
        ball,
        updated,
        previousMatch: match,
        applied,
        commentaryInput,
        overRuns,
        predictionsScored,
        summaryRow,
        summaryFacts,
        resultText,
        inningEnded: applied.inningsEnded,
        matchEnded: applied.matchEnded,
        overCompleted: applied.overCompleted,
        nextMatch: updated,
      };
    },
    { timeout: 20000, maxWait: 10000 },
  );

  // -------------------------------------------------------------------------
  // Post-commit: broadcast immediately, never waiting for AI.
  // -------------------------------------------------------------------------
  const { ball } = outcome;
  const events: string[] = ['ball'];

  await bus.publish(matchId, {
    type: 'ball',
    seq: ball.seq,
    matchId,
    innings: ball.innings,
    over: ball.over,
    ball: ball.ball,
    totalRuns: ball.totalRuns,
    batsmanRuns: ball.batsmanRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    wicket: ball.wicket,
    wicketType: ball.wicketType,
    batsman: ball.batsman,
    bowler: ball.bowler,
    commentary: ball.commentary,
    commentarySource: ball.commentarySource,
    createdAt: ball.createdAt.toISOString(),
    score: {
      totalRuns: outcome.updated.totalRuns,
      wickets: outcome.updated.wickets,
      legalBalls: outcome.updated.legalBalls,
      overs: `${Math.floor(outcome.updated.legalBalls / 6)}.${outcome.updated.legalBalls % 6}`,
      currentInnings: outcome.updated.currentInnings,
      status: outcome.updated.status,
      cycle: outcome.updated.cycle,
    },
  });

  if (outcome.overRuns != null) {
    events.push('over_complete');
    await bus.publish(matchId, {
      type: 'over_complete',
      matchId,
      innings: ball.innings,
      over: ball.over,
      runs: outcome.overRuns,
      predictionsScored: outcome.predictionsScored,
      cycle: ball.cycle,
    });
  }

  if (outcome.summaryRow) {
    events.push('innings_end');
    await bus.publish(matchId, {
      type: 'innings_end',
      matchId,
      innings: outcome.summaryRow.innings,
      cycle: ball.cycle,
      summary: {
        id: outcome.summaryRow.id,
        innings: outcome.summaryRow.innings,
        summary: outcome.summaryRow.summary,
        highlights: outcome.summaryRow.highlights,
        source: outcome.summaryRow.source,
      },
      matchEnded: outcome.matchEnded,
    });
  }

  if (outcome.matchEnded) {
    events.push('match_end');
    await bus.publish(matchId, {
      type: 'match_end',
      matchId,
      cycle: ball.cycle,
      resultText: outcome.resultText,
    });
  }

  // Async AI commentary (does not delay the ball broadcast).
  const commentaryJob = {
    ballId: ball.id,
    seq: ball.seq,
    commentaryInput: outcome.commentaryInput,
  };
  enqueueAiJob(`commentary:${matchId}:${ball.seq}`, async () => {
    const { commentary, source } = await generateAiCommentary(commentaryJob.commentaryInput);
    await prisma.ball.update({
      where: { id: commentaryJob.ballId },
      data: { commentary, commentarySource: source, commentaryStatus: 'done' },
    });
    await bus.publish(matchId, {
      type: 'commentary',
      matchId,
      seq: commentaryJob.seq,
      commentary,
      commentarySource: source,
    });
  });

  // Async AI refinement of the innings summary.
  if (outcome.summaryRow && outcome.summaryFacts) {
    const rowId = outcome.summaryRow.id;
    const facts = outcome.summaryFacts;
    const inningsNo = outcome.summaryRow.innings;
    enqueueAiJob(`summary:${matchId}:${inningsNo}`, async () => {
      const refined = await generateInningsSummary(facts);
      if (refined.source !== 'ai') return;
      await prisma.inningsSummary.update({
        where: { id: rowId },
        data: { summary: refined.summary, highlights: refined.highlights, source: 'ai' },
      });
      await bus.publish(matchId, {
        type: 'innings_summary',
        matchId,
        innings: inningsNo,
        summary: { id: rowId, innings: inningsNo, summary: refined.summary, highlights: refined.highlights, source: refined.source },
      });
    });
  }

  logger.info(
    { matchId, seq: ball.seq, innings: ball.innings, over: ball.over, ball: ball.ball, runs: ball.totalRuns, wicket: ball.wicket, overCompleted: outcome.overCompleted, inningEnded: outcome.inningEnded },
    'delivery processed',
  );

  return {
    ball: {
      id: ball.id,
      seq: ball.seq,
      innings: ball.innings,
      over: ball.over,
      ball: ball.ball,
      batsman: ball.batsman,
      bowler: ball.bowler,
      batsmanRuns: ball.batsmanRuns,
      extras: ball.extras,
      extraType: ball.extraType as ExtraType,
      totalRuns: ball.totalRuns,
      wicket: ball.wicket,
      wicketType: ball.wicketType,
      commentary: ball.commentary,
      commentarySource: ball.commentarySource,
      createdAt: ball.createdAt,
    },
    match: matchSummary(outcome.updated),
    events,
    inningEnded: outcome.inningEnded,
    matchEnded: outcome.matchEnded,
    overCompleted: outcome.overCompleted,
    overRuns: outcome.overRuns,
    predictionsScored: outcome.predictionsScored,
  };
}

/**
 * Start a fresh demo cycle (new innings 1) while keeping the sequence counter
 * monotonic so reconnecting clients never regress.
 */
export async function resetMatchCycle(matchId: string): Promise<{ match: MatchSummary; reset: boolean }> {
  const result = await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Match" WHERE id = ${matchId} FOR UPDATE`;
      const match = await tx.match.findUnique({ where: { id: matchId } });
      if (!match) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');
      const ballCount = await tx.ball.count({ where: { matchId, cycle: match.cycle } });
      const isFresh = match.status === 'LIVE' && match.currentInnings === 1 && match.legalBalls === 0 && ballCount === 0;
      if (isFresh) return { match, reset: false };

      const updated = await tx.match.update({
        where: { id: matchId },
        data: {
          cycle: match.cycle + 1,
          status: 'LIVE',
          currentInnings: 1,
          totalRuns: 0,
          wickets: 0,
          legalBalls: 0,
          firstInningsRuns: null,
          target: null,
          resultText: null,
          engineState: defaultEngineState(),
        } as never,
      });
      return { match: updated, reset: true };
    },
    { timeout: 20000, maxWait: 10000 },
  );

  const summary = matchSummary(result.match);
  if (result.reset) {
    await bus.publish(matchId, { type: 'reset', matchId, match: summary });
    logger.info({ matchId, cycle: summary.cycle }, 'match cycle reset');
  }
  return { match: summary, reset: result.reset };
}

/** Make sure a match is fresh and ready before an admin tick. */
export async function ensureLiveForTick(matchId: string): Promise<Match> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');
  if (match.status === 'UPCOMING') {
    return prisma.match.update({
      where: { id: matchId },
      data: { status: 'LIVE', currentInnings: 1, engineState: defaultEngineState() } as never,
    });
  }
  if (match.status === 'COMPLETED') {
    await resetMatchCycle(matchId);
    const fresh = await prisma.match.findUnique({ where: { id: matchId } });
    return fresh as Match;
  }
  return match;
}
