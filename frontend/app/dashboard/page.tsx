'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, RefreshCw, Target, TrendingUp, Trophy, Zap } from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/api';
import type { LeaderboardResponse, MatchSummary, Prediction } from '@/lib/types';
import { useAuthStore } from '@/stores/authStore';
import { RequireAuth } from '@/components/RequireAuth';
import { MatchCard } from '@/components/MatchCard';
import { LeaderboardTable } from '@/components/LeaderboardTable';
import { EmptyState, ErrorState, PageSkeleton, Spinner } from '@/components/ui';
import { cn } from '@/lib/format';

interface PredictionStats {
  predictions: Prediction[];
  window: { innings: number; over: number | null; open: boolean; reason: string };
}

function StatTile({ icon: Icon, label, value, hint, accent }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; hint?: string; accent?: boolean }) {
  return (
    <div className={cn('card p-4', accent && 'border-lime/20 bg-lime/[0.04]')}>
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{label}</p>
        <Icon className={cn('h-4 w-4', accent ? 'text-lime' : 'text-electric-400')} />
      </div>
      <p className="tabular mt-2 text-2xl font-bold leading-none text-ink">{value}</p>
      {hint && <p className="mt-1.5 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

function DashboardContent() {
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [board, setBoard] = useState<LeaderboardResponse | null>(null);
  const [myPredictions, setMyPredictions] = useState<Prediction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!token) return;
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [matchesRes, boardRes, predsRes] = await Promise.all([
        apiFetch<{ matches: MatchSummary[] }>('/api/matches'),
        apiFetch<LeaderboardResponse>('/api/matches/demo/leaderboard', { token }),
        apiFetch<PredictionStats>('/api/matches/demo/predictions', { token }),
      ]);
      setMatches(matchesRes.matches);
      setBoard(boardRes);
      setMyPredictions(predsRes.predictions);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(true), 12000);
    return () => clearInterval(timer);
  }, [load]);

  if (loading) return <PageSkeleton />;
  if (error && matches.length === 0) return <ErrorState message={error} onRetry={() => void load()} />;

  const live = matches.filter((m) => m.status === 'LIVE');
  const upcoming = matches.filter((m) => m.status === 'UPCOMING');
  const completed = matches.filter((m) => m.status === 'COMPLETED');
  const featured = live[0] ?? matches.find((m) => m.id === 'demo') ?? null;

  const scored = myPredictions.filter((p) => p.scored);
  const totalPoints = scored.reduce((s, p) => s + p.points, 0);
  const correct = scored.filter((p) => p.points > 0).length;
  const accuracy = scored.length > 0 ? Math.round((correct / scored.length) * 100) : 0;
  const myRank = board?.userRank?.rank ?? null;

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-electric-400">Home dashboard</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">Welcome back, {user?.name.split(' ')[0]}</h1>
          <p className="mt-1 text-sm text-ink-muted">Your match night hub — live scores, predictions and rankings.</p>
        </div>
        <button type="button" onClick={() => void load(true)} className="btn-ghost btn-sm" disabled={refreshing}>
          <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} /> Refresh
        </button>
      </div>

      {error && <ErrorState message={error} onRetry={() => void load()} />}

      {/* Prediction stats */}
      <section aria-label="Your prediction statistics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={Trophy} label="Total points" value={String(totalPoints)} hint="Demo match, current cycle" accent />
        <StatTile icon={Target} label="Predictions" value={String(myPredictions.length)} hint={`${scored.length} scored`} />
        <StatTile icon={TrendingUp} label="Correct calls" value={String(correct)} hint={`${accuracy}% accuracy`} />
        <StatTile icon={Zap} label="Your rank" value={myRank ? `#${myRank}` : '—'} hint={myRank ? 'Match leaderboard' : 'Predict an over to rank'} />
      </section>

      {/* Featured */}
      {featured && (
        <section aria-label="Featured match" className="card relative overflow-hidden border-electric/20 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <span className="badge border-electric/25 bg-electric/10 text-electric-400">{featured.status === 'LIVE' ? 'Live now' : featured.status}</span>
              <h2 className="mt-3 text-xl font-bold tracking-tight text-ink">{featured.name}</h2>
              <p className="tabular mt-2 text-4xl font-bold text-ink">
                {featured.totalRuns}<span className="text-ink-faint">/</span>{featured.wickets}
                <span className="ml-2 text-base font-medium text-ink-muted">({featured.overs} ov)</span>
              </p>
              <p className="mt-1.5 text-sm text-ink-muted">
                {(featured.currentInnings === 2 ? featured.teamB : featured.teamA)} batting · CRR{' '}
                <span className="tabular font-semibold text-ink">{featured.runRate.toFixed(2)}</span>
                {featured.resultText ? ` · ${featured.resultText}` : featured.target != null ? ` · Need ${Math.max(0, featured.target - featured.totalRuns)} to win` : ''}
              </p>
            </div>
            <Link href={`/matches/${featured.id}`} className="btn-primary">
              Enter match centre <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>
      )}

      {/* Live matches */}
      <section aria-label="Live matches">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="section-title">Live matches</h2>
          {refreshing && <Spinner className="h-4 w-4 text-ink-faint" />}
        </div>
        {live.length === 0 ? (
          <EmptyState title="No live matches right now" description="The next match will appear here when it goes live." />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {live.map((m) => (
              <MatchCard key={m.id} match={m} />
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-7 lg:grid-cols-2">
        {/* Upcoming */}
        <section aria-label="Upcoming matches">
          <h2 className="section-title mb-3">Upcoming matches</h2>
          {upcoming.length === 0 ? (
            <EmptyState title="No upcoming matches" description="New fixtures will be listed here." />
          ) : (
            <div className="space-y-3">
              {upcoming.map((m) => (
                <MatchCard key={m.id} match={m} compact />
              ))}
            </div>
          )}
        </section>

        {/* Recent results */}
        <section aria-label="Recent results">
          <h2 className="section-title mb-3">Recent results</h2>
          {completed.filter((m) => m.id !== 'demo').length === 0 ? (
            <EmptyState title="No recent results" description="Completed matches will appear here." />
          ) : (
            <div className="space-y-3">
              {completed
                .filter((m) => m.id !== 'demo')
                .map((m) => (
                  <MatchCard key={m.id} match={m} compact />
                ))}
            </div>
          )}
        </section>
      </div>

      {/* Leaderboard preview */}
      <section aria-label="Leaderboard preview">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="section-title">Leaderboard preview</h2>
          <Link href="/leaderboard" className="inline-flex items-center gap-1 text-sm font-semibold text-electric-400 hover:underline">
            Full leaderboard <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="card overflow-hidden p-2 sm:p-3">
          {board ? (
            <LeaderboardTable entries={board.leaderboard} highlightUserId={user?.id} limit={5} />
          ) : (
            <div className="skeleton h-40 w-full" />
          )}
        </div>
      </section>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <RequireAuth>
      <DashboardContent />
    </RequireAuth>
  );
}
