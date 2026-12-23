'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, WifiOff } from 'lucide-react';
import { cn } from '@/lib/format';
import { useMatchStore } from '@/stores/matchStore';
import { useMatchSocket } from '@/hooks/useMatchSocket';
import { AppShell } from '@/components/AppShell';
import { Scoreboard } from '@/components/Scoreboard';
import { ScorecardTables } from '@/components/ScorecardTables';
import { BallFeed } from '@/components/BallFeed';
import { PredictionPanel } from '@/components/PredictionPanel';
import { AskPanel } from '@/components/AskPanel';
import { ChatPanel } from '@/components/ChatPanel';
import { LeaderboardPanel } from '@/components/LeaderboardPanel';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui';

export default function MatchCentrePage() {
  const params = useParams<{ id: string }>();
  const matchId = typeof params?.id === 'string' ? params.id : Array.isArray(params?.id) ? params.id[0] : '';

  const match = useMatchStore((s) => s.match);
  const scorecard = useMatchStore((s) => s.scorecard);
  const summaries = useMatchStore((s) => s.summaries);
  const balls = useMatchStore((s) => s.balls);
  const loading = useMatchStore((s) => s.loading);
  const error = useMatchStore((s) => s.error);
  const connected = useMatchStore((s) => s.connected);
  const connectionError = useMatchStore((s) => s.connectionError);

  useMatchSocket(matchId);

  useEffect(() => {
    if (!matchId) return;
    const store = useMatchStore.getState();
    store.reset();
    void store.loadDetail(matchId);
    void store.loadChat(matchId);
    return () => {
      useMatchStore.getState().reset();
    };
  }, [matchId]);

  const live = match?.status === 'LIVE';

  return (
    <AppShell>
      <div className="space-y-5">
        {/* Page header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/dashboard" className="btn-ghost btn-sm px-2.5" aria-label="Back to dashboard">
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-electric-400">Match centre</p>
              <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">{match?.name ?? 'Live match'}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {match && (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold',
                  connected
                    ? 'border-lime/25 bg-lime/10 text-lime'
                    : live
                      ? 'border-warn/25 bg-warn/10 text-warn'
                      : 'border-white/10 bg-white/[0.04] text-ink-muted',
                )}
                role="status"
                aria-live="polite"
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', connected ? 'bg-lime' : live ? 'animate-pulseDot bg-warn' : 'bg-ink-faint')} />
                {connected ? 'Live updates on' : live ? 'Reconnecting…' : 'Not connected'}
              </span>
            )}
          </div>
        </div>

        {connectionError && live && (
          <div className="flex items-center gap-2 rounded-lg border border-warn/25 bg-warn/[0.07] px-3.5 py-2.5 text-sm text-warn" role="status">
            <WifiOff className="h-4 w-4 shrink-0" /> {connectionError} Missed balls will be replayed automatically.
          </div>
        )}

        {loading && !match ? (
          <PageSkeleton />
        ) : error && !match ? (
          <ErrorState message={error} onRetry={() => void useMatchStore.getState().loadDetail(matchId)} />
        ) : !match || !scorecard ? (
          <EmptyState title="Match not available" description="This match could not be found or has no data yet." />
        ) : (
          <div className="space-y-5">
            <Scoreboard match={match} scorecard={scorecard} summaries={summaries} />

            <div className="grid gap-5 xl:grid-cols-3">
              <div className="space-y-5 xl:col-span-2">
                <PredictionPanel matchId={match.id} />
                <ScorecardTables scorecard={scorecard} />
                <BallFeed balls={balls} />
              </div>
              <div className="space-y-5">
                <AskPanel matchId={match.id} />
                <ChatPanel matchId={match.id} />
                <LeaderboardPanel matchId={match.id} limit={10} />
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
