import type { Ball } from '@prisma/client';

/** WebSocket / replay event for a persisted delivery. */
export function ballToEvent(ball: Ball, matchId: string, replayed = false) {
  return {
    type: 'ball' as const,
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
    cycle: ball.cycle,
    createdAt: ball.createdAt.toISOString(),
    ...(replayed ? { replayed: true } : {}),
  };
}

/** REST representation of a stored ball. */
export function ballToJson(ball: Ball) {
  return {
    id: ball.id,
    matchId: ball.matchId,
    cycle: ball.cycle,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    ball: ball.ball,
    batsman: ball.batsman,
    bowler: ball.bowler,
    batsmanRuns: ball.batsmanRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    wicket: ball.wicket,
    wicketType: ball.wicketType,
    commentary: ball.commentary,
    commentarySource: ball.commentarySource,
    createdAt: ball.createdAt.toISOString(),
  };
}
