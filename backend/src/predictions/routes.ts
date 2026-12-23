import { Router } from 'express';
import { asyncHandler } from '../middleware/error';
import { optionalAuth, requireAuth } from '../middleware/auth';
import { loadMatchContext } from '../matches/context';
import {
  computePredictionWindow,
  createPrediction,
  createPredictionSchema,
  getLeaderboard,
  getUserPredictions,
} from './service';

export const matchPredictionsRouter = Router({ mergeParams: true });

/** GET /api/matches/:id/predictions - my predictions for the current cycle + prediction window */
matchPredictionsRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const matchId = String(req.params.id);
    const ctx = await loadMatchContext(matchId);
    if (!ctx) {
      res.status(404).json({ error: 'MATCH_NOT_FOUND', message: 'Match not found' });
      return;
    }
    const predictions = await getUserPredictions(req.user!.id, matchId);
    res.json({
      predictions,
      window: computePredictionWindow(ctx.match, ctx.balls),
      cycle: ctx.match.cycle,
    });
  }),
);

/** POST /api/matches/:id/predictions */
matchPredictionsRouter.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const matchId = String(req.params.id);
    const input = createPredictionSchema.parse(req.body);
    const prediction = await createPrediction(req.user!.id, matchId, input);
    res.status(201).json({ prediction });
  }),
);

export const matchLeaderboardRouter = Router({ mergeParams: true });

/** GET /api/matches/:id/leaderboard */
matchLeaderboardRouter.get(
  '/',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const matchId = String(req.params.id);
    const result = await getLeaderboard(matchId, req.user?.id);
    res.json(result);
  }),
);
