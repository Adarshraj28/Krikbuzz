'use client';

import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getApiToken, wsUrl } from '@/lib/api';
import { useMatchStore } from '@/stores/matchStore';
import type { LiveEvent } from '@/lib/types';

/**
 * Connects to the match WebSocket with reliable reconnect + missed-ball replay.
 * The server replays every ball with seq > since, then streams live events.
 * The store deduplicates by seq, so replay/live overlap can never duplicate balls.
 */
export function useMatchSocket(matchId: string): void {
  const ready = useMatchStore((s) => s.matchId === matchId && s.match !== null && !s.loading);

  useEffect(() => {
    if (!matchId || !ready) return;
    const since = useMatchStore.getState().lastSeq;
    const socket: Socket = io(wsUrl(), {
      path: '/ws',
      transports: ['websocket', 'polling'],
      query: { matchId, since: String(since) },
      auth: { token: getApiToken() ?? '' },
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 400,
      reconnectionDelayMax: 3000,
      timeout: 8000,
      forceNew: true,
    });

    const { setConnection, applyEvent } = useMatchStore.getState();
    const store = useMatchStore;

    socket.on('connect', () => {
      store.getState().setConnection(true, null);
    });
    socket.on('disconnect', (reason) => {
      store.getState().setConnection(false, reason === 'io client disconnect' ? null : 'Connection lost. Reconnecting…');
    });
    socket.on('connect_error', (err) => {
      store.getState().setConnection(false, err.message === 'MATCH_NOT_FOUND' ? 'Match not found.' : 'Live connection unavailable. Retrying…');
    });
    socket.on('event', (event: LiveEvent) => {
      applyEvent(matchId, event);
    });

    // On reconnect, resume from the newest seq the client has already applied.
    const manager = socket.io as unknown as { on?: (ev: string, cb: () => void) => void; opts?: { query?: Record<string, string> } };
    manager.on?.('reconnect_attempt', () => {
      if (manager.opts?.query) manager.opts.query.since = String(store.getState().lastSeq);
    });

    return () => {
      socket.removeAllListeners();
      socket.io.removeAllListeners();
      socket.disconnect();
      setConnection(false, null);
    };
  }, [matchId, ready]);
}
