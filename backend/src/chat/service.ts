import { z } from 'zod';
import { prisma } from '../config/prisma';
import { HttpError } from '../middleware/error';
import { rateLimiter } from '../middleware/rateLimit';
import { moderateMessage, sanitizeChatText } from '../ai/moderation';
import { bus } from '../realtime/bus';

export const CHAT_LIMIT = 5;
export const CHAT_WINDOW_MS = 10_000;

export const chatSchema = z.object({
  text: z.string().min(1, 'Message cannot be empty').max(400, 'Message is too long'),
});

export interface ChatView {
  id: string;
  matchId: string;
  userId: string;
  name: string;
  text: string;
  moderationStatus: string;
  createdAt: Date;
}

/**
 * Post a chat message: rate limit (5 per 10 s per user) -> AI/rule moderation ->
 * persist approved message -> broadcast over Redis pub/sub -> Socket.IO.
 * Rejected messages are persisted with status REJECTED for admin review and the
 * caller gets HTTP 422.
 */
export async function postChatMessage(
  user: { id: string; name: string },
  matchId: string,
  rawText: string,
): Promise<ChatView> {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
  if (!match) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');

  const text = sanitizeChatText(rawText);
  if (text.length === 0) throw new HttpError(400, 'Message cannot be empty', 'EMPTY_MESSAGE');
  if (text.length > 280) throw new HttpError(400, 'Message must be 280 characters or fewer', 'MESSAGE_TOO_LONG');

  const limited = await rateLimiter.consume(`chat:${user.id}`, CHAT_LIMIT, CHAT_WINDOW_MS);
  if (!limited.allowed) {
    throw new HttpError(429, `Slow down! You can send ${CHAT_LIMIT} messages every ${CHAT_WINDOW_MS / 1000} seconds.`, 'RATE_LIMITED', {
      retryAfterMs: limited.retryAfterMs,
    });
  }

  const verdict = await moderateMessage(text);
  if (!verdict.allowed) {
    await prisma.chatMessage.create({
      data: {
        matchId,
        userId: user.id,
        text,
        moderationStatus: 'REJECTED',
        moderationReason: verdict.reason ?? 'rejected',
      },
    });
    throw new HttpError(422, `Message rejected: ${verdict.reason ?? 'abusive content'}`, 'MESSAGE_REJECTED', {
      reason: verdict.reason ?? 'abusive content',
    });
  }

  const saved = await prisma.chatMessage.create({
    data: { matchId, userId: user.id, text, moderationStatus: 'APPROVED' },
  });
  const view: ChatView = {
    id: saved.id,
    matchId: saved.matchId,
    userId: saved.userId,
    name: user.name,
    text: saved.text,
    moderationStatus: saved.moderationStatus,
    createdAt: saved.createdAt,
  };

  await bus.publish(matchId, { type: 'chat', matchId, message: view });
  return view;
}

export async function getChatHistory(matchId: string, limit = 50): Promise<ChatView[]> {
  const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
  if (!match) throw new HttpError(404, 'Match not found', 'MATCH_NOT_FOUND');
  const rows = await prisma.chatMessage.findMany({
    where: { matchId, moderationStatus: 'APPROVED' },
    orderBy: { createdAt: 'desc' },
    take: Math.min(Math.max(limit, 1), 200),
    include: { user: { select: { name: true } } },
  });
  return rows.reverse().map((m) => ({
    id: m.id,
    matchId: m.matchId,
    userId: m.userId,
    name: m.user.name,
    text: m.text,
    moderationStatus: m.moderationStatus,
    createdAt: m.createdAt,
  }));
}
