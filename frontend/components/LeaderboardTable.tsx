'use client';

import { Crown, Trophy } from 'lucide-react';
import { cn } from '@/lib/format';
import type { LeaderboardEntry } from '@/lib/types';
import { EmptyState } from '@/components/ui';

export function LeaderboardTable({
  entries,
  highlightUserId,
  limit,
  emptyTitle = 'No predictions yet',
  emptyDescription = 'Make an over prediction to appear on the leaderboard.',
}: {
  entries: LeaderboardEntry[];
  highlightUserId?: string | null;
  limit?: number;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  const rows = limit ? entries.slice(0, limit) : entries;
  if (rows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} icon={<Trophy className="h-5 w-5" />} />;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-left text-sm">
        <thead>
          <tr className="border-b border-white/[0.06] text-[11px] uppercase tracking-wider text-ink-faint">
            <th scope="col" className="px-3 py-2 font-semibold">Rank</th>
            <th scope="col" className="px-3 py-2 font-semibold">Fan</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Points</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Correct</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Accuracy</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((e) => {
            const me = highlightUserId === e.userId;
            return (
              <tr key={e.userId} className={cn('border-b border-white/[0.04] last:border-0', me && 'bg-electric/[0.08]')}>
                <td className="px-3 py-2.5">
                  <span
                    className={cn(
                      'tabular inline-flex h-6 min-w-[26px] items-center justify-center rounded-md px-1.5 text-xs font-bold',
                      e.rank === 1 && 'bg-lime/20 text-lime',
                      e.rank === 2 && 'bg-white/10 text-ink',
                      e.rank === 3 && 'bg-warn/15 text-warn',
                      e.rank > 3 && 'text-ink-muted',
                    )}
                  >
                    {e.rank === 1 ? <Crown className="h-3.5 w-3.5" aria-label="Rank 1" /> : e.rank}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <span className="font-medium text-ink">{e.name}</span>
                  {me && <span className="ml-2 rounded bg-electric/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-electric-400">You</span>}
                </td>
                <td className="tabular px-3 py-2.5 text-right font-bold text-lime">{e.totalPoints}</td>
                <td className="tabular px-3 py-2.5 text-right text-ink-muted">
                  {e.correctPredictions}<span className="text-ink-faint">/{e.totalPredictions}</span>
                </td>
                <td className="tabular px-3 py-2.5 text-right text-ink-muted">{e.totalPredictions > 0 ? `${e.accuracy}%` : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
