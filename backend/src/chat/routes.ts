import { Router } from 'express';
import { asyncHandler, HttpError } from '../middleware/error';
import { requireAuth } from '../middleware/auth';
import { chatSchema, getChatHistory, postChatMessage } from './service';

export const matchChatRouter = Router({ mergeParams: true });

/** GET /api/matches/:id/chat - recent approved messages */
matchChatRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const matchId = String(req.params.id);
    const limit = Number.parseInt(String(req.query.limit ?? '50'), 10);
    const messages = await getChatHistory(matchId, Number.isFinite(limit) ? limit : 50);
    res.json({ messages });
  }),
);

/** POST /api/matches/:id/chat - authenticated fans only; 422 for rejected messages; 429 for rate limit */
matchChatRouter.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const matchId = String(req.params.id);
    const { text } = chatSchema.parse(req.body);
    if (!req.user) throw new HttpError(401, 'Authentication required', 'UNAUTHORIZED');
    const message = await postChatMessage({ id: req.user.id, name: req.user.name }, matchId, text);
    res.status(201).json({ message });
  }),
);
