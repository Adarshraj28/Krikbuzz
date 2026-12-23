'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Globe2, Trophy } from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/api';
import type { LeaderboardResponse, MatchSummary } from '@/lib/types';
import { useAuthStore } from '@/stores/authStore';
import { AppShell } from '@/components/AppShell';
import { LeaderboardTable } from '@/components/LeaderboardTable';
import { EmptyState, ErrorState, PageSkeleton, Spinner } from '@/components/ui';
import { cn } from '@/lib/format';

export default function LeaderboardPage() {
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const [boards, setBoards] = useState<Array<{ match: MatchSummary; board: LeaderboardResponse }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'match' | 'global'>('match');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const matchesRes = await apiFetch<{ matches: MatchSummary[] }>('/api/matches');
      const demo = matchesRes.matches.find((m) => m.id === 'demo') ?? matchesRes.matches[0];
      if (!demo) {
        setBoards([]);
        return;
      }
      const board = await apiFetch<LeaderboardResponse>(`/api/matches/${encodeURIComponent(demo.id)}/leaderboard`, { token });
      setBoards([{ match: demo, board }]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 10000);
    return () => clearInterval(timer);
  }, [load]);

  const current = boards[0];
  const entries = tab === 'match' ? current?.board.leaderboard ?? [] : current?.board.global ?? [];

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-electric-400">Rankings</p>
            <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
              <Trophy className="h-6 w-6 text-lime" /> Leaderboard
            </h1>
            <p className="mt-1 text-sm text-ink-muted">Exact bucket = 10 points. Adjacent bucket = 3 points. Rankings update when each over ends.</p>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] p-1" role="tablist" aria-label="Leaderboard scope">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'match'}
              onClick={() => setTab('match')}
              className={cn('rounded-md px-3 py-1.5 text-xs font-semibold transition-colors', tab === 'match' ? 'bg-electric text-white' : 'text-ink-muted hover:text-ink')}
            >
              Demo match
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'global'}
              onClick={() => setTab('global')}
              className={cn('flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors', tab === 'global' ? 'bg-electric text-white' : 'text-ink-muted hover:text-ink')}
            >
              <Globe2 className="h-3.5 w-3.5" /> Global
            </button>
          </div>
        </div>

        {loading && !current ? (
          <PageSkeleton />
        ) : error && !current ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : !current ? (
          <EmptyState title="No leaderboard data" description="No matches are available yet." />
        ) : (
          <>
            {current.board.userRank && tab === 'match' && (
              <div className="card flex flex-wrap items-center justify-between gap-3 border-lime/20 bg-lime/[0.04] px-4 py-3.5">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Your rank — demo match</p>
                  <p className="tabular mt-1 text-2xl font-bold text-ink">
                    #{current.board.userRank.rank}
                    <span className="ml-2 text-sm font-medium text-ink-muted">{current.board.userRank.name}</span>
                  </p>
                </div>
                <div className="flex gap-5 text-sm">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-ink-faint">Points</p>
                    <p className="tabular text-lg font-bold text-lime">{current.board.userRank.totalPoints}</p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-ink-faint">Correct</p>
                    <p className="tabular text-lg font-bold text-ink">{current.board.userRank.correctPredictions}/{current.board.userRank.totalPredictions}</p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-ink-faint">Accuracy</p>
                    <p className="tabular text-lg font-bold text-ink">{current.board.userRank.totalPredictions > 0 ? `${current.board.userRank.accuracy}%` : '—'}</p>
                  </div>
                </div>
              </div>
            )}

            {!token && (
              <div className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="text-ink-muted">Log in to make predictions and get your own rank.</span>
                <Link href="/login?next=%2Fleaderboard" className="btn-primary btn-sm">
                  Log in
                </Link>
              </div>
            )}

            <div className="card overflow-hidden">
              <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
                <h2 className="text-sm font-semibold">
                  {tab === 'match' ? `${current.match.name} — match rankings` : 'Global rankings — all matches'}
                </h2>
                {loading && <Spinner className="h-4 w-4 text-ink-faint" />}
              </div>
              <div className="p-2 sm:p-3">
                {error ? (
                  <ErrorState message={error} onRetry={() => void load()} />
                ) : (
                  <LeaderboardTable
                    entries={entries}
                    highlightUserId={user?.id}
                    limit={100}
                    emptyTitle={tab === 'match' ? 'No predictions yet in this match' : 'No global rankings yet'}
                    emptyDescription="Predict the next over in the live match to get on the board."
                  />
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
