'use client';

import { create } from 'zustand';
import { apiFetch } from '@/lib/api';
import type {
  BallItem,
  ChatMessage,
  InningsSummaryRow,
  LiveEvent,
  MatchDetailResponse,
  MatchScorecard,
  MatchSummary,
  PredictionWindow,
} from '@/lib/types';

interface MatchState {
  matchId: string | null;
  match: MatchSummary | null;
  scorecard: MatchScorecard | null;
  summaries: InningsSummaryRow[];
  balls: BallItem[];
  chatMessages: ChatMessage[];
  lastSeq: number;
  predictionWindow: PredictionWindow | null;
  loading: boolean;
  error: string | null;
  connected: boolean;
  connectionError: string | null;
  lastEventAt: number | null;
  /** Bumped whenever leaderboard-affecting events arrive (over complete, replay, reset). */
  leaderboardVersion: number;
  refreshing: boolean;

  loadDetail: (matchId: string, opts?: { silent?: boolean }) => Promise<void>;
  loadChat: (matchId: string) => Promise<void>;
  applyEvent: (matchId: string, event: LiveEvent) => void;
  setConnection: (connected: boolean, error?: string | null) => void;
  reset: () => void;
}

let refreshTimer: ReturnType<typeof setTimeout> | null = null;

export const useMatchStore = create<MatchState>((set, get) => ({
  matchId: null,
  match: null,
  scorecard: null,
  summaries: [],
  balls: [],
  chatMessages: [],
  lastSeq: 0,
  predictionWindow: null,
  loading: false,
  error: null,
  connected: false,
  connectionError: null,
  lastEventAt: null,
  leaderboardVersion: 0,
  refreshing: false,

  reset: () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = null;
    set({
      matchId: null,
      match: null,
      scorecard: null,
      summaries: [],
      balls: [],
      chatMessages: [],
      lastSeq: 0,
      predictionWindow: null,
      loading: false,
      error: null,
      connected: false,
      connectionError: null,
      lastEventAt: null,
      leaderboardVersion: 0,
      refreshing: false,
    });
  },

  loadDetail: async (matchId, opts = {}) => {
    const isInitial = get().matchId !== matchId || get().match === null;
    if (isInitial) {
      set({ matchId, loading: true, error: null, balls: [], chatMessages: [], lastSeq: 0, scorecard: null, summaries: [] });
    } else if (!opts.silent) {
      set({ refreshing: true });
    }
    try {
      const data = await apiFetch<MatchDetailResponse>(`/api/matches/${encodeURIComponent(matchId)}`);
      const state = get();
      if (state.matchId !== matchId) return;
      // Ignore a stale response that is behind live events already applied.
      if (!isInitial && data.lastSeq < state.lastSeq) {
        scheduleRefresh(matchId);
        return;
      }
      const existingBySeq = new Map(state.balls.map((b) => [b.seq, b]));
      for (const b of data.recentBalls) {
        if (!existingBySeq.has(b.seq)) existingBySeq.set(b.seq, b);
      }
      const mergedBalls = Array.from(existingBySeq.values()).sort((a, b) => a.seq - b.seq).slice(-250);
      set({
        loading: false,
        refreshing: false,
        error: null,
        match: data.match,
        scorecard: data.scorecard,
        summaries: data.summaries,
        predictionWindow: data.predictionWindow,
        lastSeq: Math.max(state.lastSeq, data.lastSeq),
        balls: isInitial ? data.recentBalls : mergedBalls,
      });
    } catch (err) {
      if (get().matchId !== matchId) return;
      const message = (err as Error).message || 'Could not load the match.';
      if (isInitial) set({ loading: false, error: message });
      else set({ refreshing: false });
    }
  },

  loadChat: async (matchId) => {
    try {
      const data = await apiFetch<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(matchId)}/chat?limit=60`);
      if (get().matchId !== matchId) return;
      const existing = get().chatMessages;
      const byId = new Map(existing.map((m) => [m.id, m]));
      for (const m of data.messages) byId.set(m.id, m);
      set({ chatMessages: Array.from(byId.values()).sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()).slice(-120) });
    } catch {
      // chat history is best-effort; the panel still works live
    }
  },

  applyEvent: (matchId, event) => {
    const state = get();
    if (state.matchId !== matchId) return;

    switch (event.type) {
      case 'ball': {
        const seq = Number(event.seq);
        if (!Number.isFinite(seq) || seq <= state.lastSeq) return; // dedupe replay/live overlap
        const ball: BallItem = {
          seq,
          innings: Number(event.innings),
          over: Number(event.over),
          ball: Number(event.ball),
          totalRuns: Number(event.totalRuns),
          batsmanRuns: Number(event.batsmanRuns ?? 0),
          extras: Number(event.extras ?? 0),
          extraType: String(event.extraType ?? 'none'),
          wicket: Boolean(event.wicket),
          wicketType: (event.wicketType as string | null) ?? null,
          batsman: String(event.batsman ?? ''),
          bowler: String(event.bowler ?? ''),
          commentary: String(event.commentary ?? ''),
          commentarySource: String(event.commentarySource ?? 'fallback'),
          createdAt: String(event.createdAt ?? new Date().toISOString()),
          replayed: Boolean(event.replayed),
        };
        const score = event.score as
          | { totalRuns: number; wickets: number; legalBalls: number; overs: string; currentInnings: number; status: MatchSummary['status']; cycle: number }
          | undefined;
        const nextMatch = state.match && score
          ? {
              ...state.match,
              totalRuns: score.totalRuns,
              wickets: score.wickets,
              legalBalls: score.legalBalls,
              overs: score.overs,
              currentInnings: score.currentInnings,
              status: score.status,
              cycle: score.cycle ?? state.match.cycle,
              lastSeq: seq,
              runRate: score.legalBalls > 0 ? Math.round((score.totalRuns / (score.legalBalls / 6)) * 100) / 100 : 0,
            }
          : state.match;
        set({
          balls: [...state.balls, ball].slice(-250),
          lastSeq: seq,
          lastEventAt: Date.now(),
          match: nextMatch,
        });
        // Refresh the full scorecard in the background so batting/bowling stats stay exact.
        scheduleRefresh(matchId);
        break;
      }
      case 'commentary': {
        const seq = Number(event.seq);
        set({
          balls: state.balls.map((b) =>
            b.seq === seq
              ? { ...b, commentary: String(event.commentary ?? b.commentary), commentarySource: String(event.commentarySource ?? b.commentarySource) }
              : b,
          ),
        });
        break;
      }
      case 'chat': {
        const msg = event.message as ChatMessage | undefined;
        if (!msg) return;
        if (state.chatMessages.some((m) => m.id === msg.id)) return;
        set({ chatMessages: [...state.chatMessages, msg].slice(-120) });
        break;
      }
      case 'over_complete':
      case 'innings_end':
      case 'match_end':
      case 'innings_summary': {
        set({ leaderboardVersion: state.leaderboardVersion + 1, lastEventAt: Date.now() });
        scheduleRefresh(matchId);
        break;
      }
      case 'reset': {
        const match = event.match as MatchSummary | undefined;
        set({
          balls: [],
          lastSeq: match ? Math.max(state.lastSeq, match.lastSeq) : state.lastSeq,
          match: match ?? state.match,
          lastEventAt: Date.now(),
          leaderboardVersion: state.leaderboardVersion + 1,
        });
        void get().loadDetail(matchId, { silent: true });
        break;
      }
      case 'replay_complete': {
        set({ leaderboardVersion: state.leaderboardVersion + 1 });
        void get().loadDetail(matchId, { silent: true });
        break;
      }
      default:
        break;
    }
  },

  setConnection: (connected, error = null) => set({ connected, connectionError: error }),
}));

function scheduleRefresh(matchId: string): void {
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    void useMatchStore.getState().loadDetail(matchId, { silent: true });
  }, 40);
}
