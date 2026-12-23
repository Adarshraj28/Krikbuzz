'use client';

import Link from 'next/link';
import { ArrowRight, CalendarClock, Trophy } from 'lucide-react';
import { cn, matchTimeLabel, timeAgo } from '@/lib/format';
import type { MatchSummary } from '@/lib/types';
import { LiveDot } from '@/components/ui';

function TeamRow({ name, score, active }: { name: string; score?: string; active?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[11px] font-bold', active ? 'bg-electric/20 text-electric-400' : 'bg-white/[0.06] text-ink-muted')}>
          {name
            .split(' ')
            .map((w) => w[0])
            .slice(0, 2)
            .join('')}
        </span>
        <span className={cn('truncate text-sm font-semibold', active ? 'text-ink' : 'text-ink-muted')}>{name}</span>
      </div>
      {score && <span className="tabular shrink-0 text-sm font-bold text-ink">{score}</span>}
    </div>
  );
}

export function MatchCard({ match, compact = false }: { match: MatchSummary; compact?: boolean }) {
  const chasing = match.currentInnings === 2;
  const battingTeam = chasing ? match.teamB : match.teamA;
  const score = match.status === 'LIVE' || match.status === 'COMPLETED' ? `${match.totalRuns}/${match.wickets} (${match.overs})` : undefined;

  return (
    <Link
      href={`/matches/${match.id}`}
      className={cn(
        'card group block p-4 transition-colors hover:border-electric/40 hover:bg-navy-800',
        match.status === 'LIVE' && 'border-electric/20',
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        {match.status === 'LIVE' ? (
          <LiveDot />
        ) : match.status === 'UPCOMING' ? (
          <span className="badge border-white/10 bg-white/[0.04] text-ink-muted">Upcoming</span>
        ) : (
          <span className="badge border-lime/25 bg-lime/10 text-lime">Completed</span>
        )}
        <span className="flex items-center gap-1 text-[11px] text-ink-faint">
          {match.status === 'UPCOMING' ? (
            <>
              <CalendarClock className="h-3.5 w-3.5" /> {matchTimeLabel(match.createdAt)}
            </>
          ) : match.status === 'COMPLETED' ? (
            <>
              <Trophy className="h-3.5 w-3.5" /> {timeAgo(match.updatedAt)}
            </>
          ) : (
            `Over ${match.overs}`
          )}
        </span>
      </div>

      <div className="space-y-2.5">
        <TeamRow name={match.teamA} active={!chasing && match.status !== 'UPCOMING'} score={!chasing ? score : match.firstInningsRuns != null ? `${match.firstInningsRuns}` : undefined} />
        <TeamRow name={match.teamB} active={chasing && match.status !== 'UPCOMING'} score={chasing ? score : undefined} />
      </div>

      {match.status === 'LIVE' && !compact && (
        <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-3 text-xs text-ink-muted">
          <span>
            {battingTeam} batting · CRR <span className="tabular font-semibold text-ink">{match.runRate.toFixed(2)}</span>
            {match.target != null && (
              <>
                {' '}
                · Need <span className="tabular font-semibold text-lime">{Math.max(0, match.target - match.totalRuns)}</span>
              </>
            )}
          </span>
          <span className="flex items-center gap-1 font-semibold text-electric-400 transition-transform group-hover:translate-x-0.5">
            Watch <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </div>
      )}
      {match.status === 'LIVE' && compact && (
        <p className="mt-3 border-t border-white/[0.06] pt-2.5 text-xs text-ink-muted">
          {battingTeam} batting · CRR <span className="tabular font-semibold text-ink">{match.runRate.toFixed(2)}</span>
        </p>
      )}
      {match.status === 'COMPLETED' && match.resultText && (
        <p className="mt-3 border-t border-white/[0.06] pt-2.5 text-xs font-medium text-lime">{match.resultText}</p>
      )}
      {match.status === 'UPCOMING' && (
        <p className="mt-3 border-t border-white/[0.06] pt-2.5 text-xs text-ink-muted">{match.oversPerInnings} overs · Match preview</p>
      )}
    </Link>
  );
}
