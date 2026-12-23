import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { bus, type BusEvent } from '../realtime/bus';
import { userFromToken } from '../middleware/auth';
import { ballToEvent } from '../matches/serializers';

interface SocketState {
  matchId: string;
  replaying: boolean;
  buffer: BusEvent[];
  lastSeq: number;
  closed: boolean;
  deliver: (event: BusEvent) => void;
}

/**
 * Socket.IO server mounted at path `/ws`.
 * Connection URL: /ws?matchId=<id>&since=<seq> (optional token for authenticated sockets).
 *
 * Replay protocol (no missed or duplicated balls):
 *  1. Subscribe to live bus events for the match first.
 *  2. Buffer live events while replaying.
 *  3. Read persisted balls with seq > since from PostgreSQL and send them in order.
 *  4. Drain the buffer, skipping any seq <= lastSeq (dedupe).
 *  5. Switch to live mode and emit `replay_complete`.
 */
export function setupWebSocket(httpServer: HttpServer) {
  const io = new Server(httpServer, {
    path: '/ws',
    cors: { origin: env.corsOrigins, methods: ['GET', 'POST'] },
    pingInterval: 20000,
    pingTimeout: 15000,
    transports: ['websocket', 'polling'],
  });

  io.use(async (socket, next) => {
    try {
      const matchId = String(socket.handshake.query.matchId ?? '').trim();
      if (!matchId) return next(new Error('MATCH_ID_REQUIRED'));
      const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
      if (!match) return next(new Error('MATCH_NOT_FOUND'));

      const authToken = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
      const queryToken = typeof socket.handshake.query.token === 'string' ? socket.handshake.query.token : '';
      const token = authToken || queryToken;
      if (token) {
        const user = await userFromToken(token);
        if (!user) return next(new Error('UNAUTHORIZED'));
        socket.data.user = user;
      }
      socket.data.matchId = matchId;
      return next();
    } catch {
      return next(new Error('WS_AUTH_FAILED'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const matchId = String(socket.data.matchId);
    const rawSince = socket.handshake.query.since;
    const parsedSince = Number.parseInt(String(rawSince ?? '0'), 10);
    const since = Number.isFinite(parsedSince) && parsedSince > 0 ? parsedSince : 0;

    const state: SocketState = {
      matchId,
      replaying: true,
      buffer: [],
      lastSeq: since,
      closed: false,
      deliver: () => undefined,
    };
    state.deliver = (event: BusEvent) => {
      if (state.closed) return;
      if (event.type === 'ball') {
        const seq = typeof event.seq === 'number' ? event.seq : 0;
        if (seq <= state.lastSeq) return; // dedupe replay/live overlap
        state.lastSeq = seq;
      }
      socket.emit('event', event);
    };

    // 1. Subscribe to live events before reading persisted history.
    const unsubscribe = bus.onMatch(matchId, (event) => {
      if (state.closed) return;
      if (state.replaying) state.buffer.push(event);
      else state.deliver(event);
    });

    socket.on('disconnect', () => {
      state.closed = true;
      unsubscribe();
    });

    void (async () => {
      try {
        // 3. Replay persisted deliveries after `since`.
        const balls = await prisma.ball.findMany({
          where: { matchId, seq: { gt: since } },
          orderBy: { seq: 'asc' },
        });
        for (const ball of balls) {
          if (state.closed) return;
          state.deliver(ballToEvent(ball, matchId, true) as unknown as BusEvent);
        }
      } catch (err) {
        logger.warn({ err: (err as Error).message, matchId }, 'websocket replay failed');
      }
      if (state.closed) return;
      // 4. Drain events that arrived while replaying, in arrival order.
      const buffered = state.buffer.splice(0, state.buffer.length);
      for (const event of buffered) state.deliver(event);
      // 5. Live mode.
      state.replaying = false;
      socket.emit('event', {
        type: 'replay_complete',
        matchId,
        since,
        lastSeq: state.lastSeq,
        missed: Math.max(0, state.lastSeq - since),
      });
    })();
  });

  return io;
}
