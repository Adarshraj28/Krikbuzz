'use client';

import { useCallback, useEffect, useState } from 'react';
import { Globe2, RefreshCw, Trophy } from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/api';
import { cn } from '@/lib/format';
import type { LeaderboardResponse } from '@/lib/types';
import { useAuthStore } from '@/stores/authStore';
import { useMatchStore } from '@/stores/matchStore';
import { LeaderboardTable } from '@/components/LeaderboardTable';
import { ErrorState, Spinner } from '@/components/ui';

export function LeaderboardPanel({ matchId, title = 'Leaderboard', limit = 10 }: { matchId: string; title?: string; limit?: number }) {
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const version = useMatchStore((s) => s.leaderboardVersion);
  const [tab, setTab] = useState<'match' | 'global'>('match');
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch<LeaderboardResponse>(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`, { token });
      setData(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [matchId, token]);

  useEffect(() => {
    void load();
  }, [load, version]);

  const entries = tab === 'match' ? data?.leaderboard ?? [] : data?.global ?? [];

  return (
    <section className="card overflow-hidden" aria-label={title}>
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Trophy className="h-4 w-4 text-lime" /> {title}
        </h2>
        <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] p-0.5" role="tablist" aria-label="Leaderboard scope">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'match'}
            onClick={() => setTab('match')}
            className={cn('flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors', tab === 'match' ? 'bg-electric text-white' : 'text-ink-muted hover:text-ink')}
          >
            Match
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'global'}
            onClick={() => setTab('global')}
            className={cn('flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors', tab === 'global' ? 'bg-electric text-white' : 'text-ink-muted hover:text-ink')}
          >
            <Globe2 className="h-3 w-3" /> Global
          </button>
        </div>
      </div>

      {data?.userRank && tab === 'match' && (
        <div className="flex items-center justify-between border-b border-white/[0.06] bg-electric/[0.05] px-4 py-2.5 text-xs">
          <span className="text-ink-muted">Your rank</span>
          <span className="font-semibold text-ink">
            #{data.userRank.rank} · <span className="tabular text-lime">{data.userRank.totalPoints} pts</span> ·{' '}
            <span className="tabular">{data.userRank.correctPredictions} correct</span>
          </span>
        </div>
      )}

      <div className="p-2 sm:p-3">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-ink-muted">
            <Spinner /> Loading leaderboard…
          </div>
        ) : error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : (
          <LeaderboardTable
            entries={entries}
            highlightUserId={user?.id}
            limit={limit}
            emptyTitle={tab === 'global' ? 'No rankings yet' : 'No predictions yet'}
            emptyDescription={tab === 'global' ? 'Predictions from every match will build the global board.' : 'Be the first fan on the board by predicting the next over.'}
          />
        )}
      </div>

      <div className="flex items-center justify-between border-t border-white/[0.06] px-4 py-2 text-[11px] text-ink-faint">
        <span>Exact = 10 pts · Adjacent = 3 pts</span>
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1 hover:text-ink" aria-label="Refresh leaderboard">
          <RefreshCw className={cn('h-3 w-3', loading && 'animate-spin')} /> Refresh
        </button>
      </div>
    </section>
  );
}
