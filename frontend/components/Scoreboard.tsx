'use client';

import { motion } from 'framer-motion';
import { Flag, Sparkles, Target } from 'lucide-react';
import { ballChipClass, cn } from '@/lib/format';
import type { InningsSummaryRow, MatchScorecard, MatchSummary } from '@/lib/types';
import { LiveDot } from '@/components/ui';

interface Props {
  match: MatchSummary;
  scorecard: MatchScorecard;
  summaries: InningsSummaryRow[];
}

export function Scoreboard({ match, scorecard, summaries }: Props) {
  const card = scorecard;
  const isLive = match.status === 'LIVE';
  const chasing = match.currentInnings === 2;
  const battingShort = card.battingTeam;
  const recent = card.recentBalls;

  return (
    <section className="space-y-4" aria-label="Live scoreboard">
      <div className="card relative overflow-hidden">
        {/* Team header strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-3">
            {isLive ? (
              <LiveDot />
            ) : match.status === 'COMPLETED' ? (
              <span className="badge border-lime/25 bg-lime/10 text-lime">Final</span>
            ) : (
              <span className="badge border-white/10 bg-white/[0.04] text-ink-muted">Upcoming</span>
            )}
            <span className="text-xs font-medium text-ink-muted">
              {match.currentInnings === 2 ? '2nd innings' : '1st innings'} · {match.oversPerInnings} overs
            </span>
          </div>
          <span className="text-xs text-ink-muted">
            {match.name}
          </span>
        </div>

        <div className="grid gap-5 px-4 py-5 sm:px-5 md:grid-cols-[1fr_auto] md:items-end">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-electric/15 text-sm font-bold text-electric-400">
                {card.battingTeam
                  .split(' ')
                  .map((w) => w[0])
                  .slice(0, 2)
                  .join('')}
              </span>
              <div>
                <p className="text-sm font-semibold text-ink">{card.battingTeam}</p>
                <p className="text-xs text-ink-muted">vs {card.bowlingTeam}</p>
              </div>
            </div>

            <motion.div
              key={`${match.cycle}-${match.lastSeq}-${match.totalRuns}-${match.wickets}`}
              initial={{ opacity: 0.55, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1"
            >
              <span className="tabular text-5xl font-bold leading-none tracking-tight text-ink sm:text-6xl" aria-label={`Score ${match.totalRuns} for ${match.wickets}`}>
                {match.totalRuns}
                <span className="text-ink-faint">/</span>
                {match.wickets}
              </span>
              <span className="tabular text-base font-medium text-ink-muted">
                ({match.overs} <span className="text-ink-faint">ov</span>)
              </span>
            </motion.div>

            {match.status === 'COMPLETED' && match.resultText && (
              <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-lime">
                <Flag className="h-4 w-4" /> {match.resultText}
              </p>
            )}
            {isLive && chasing && card.runsNeeded != null && card.target != null && (
              <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
                <Target className="h-4 w-4 text-lime" />
                <span>
                  Need <span className="tabular font-bold text-lime">{card.runsNeeded}</span> runs from{' '}
                  <span className="tabular font-semibold">{card.ballsRemaining}</span> balls
                </span>
                <span className="text-ink-muted">
                  · Target {card.target} · RRR <span className="tabular font-semibold text-ink">{card.requiredRunRate.toFixed(2)}</span>
                </span>
              </p>
            )}
            {isLive && !chasing && (
              <p className="mt-3 text-sm text-ink-muted">
                {battingShort} batting first · {match.wickets} down · CRR <span className="tabular font-semibold text-ink">{match.runRate.toFixed(2)}</span>
              </p>
            )}
            {match.status === 'COMPLETED' && card.firstInningsRuns != null && card.inningsList.length > 0 && (
              <p className="tabular mt-2 text-sm text-ink-muted">
                {card.inningsList.map((inn) => `${inn.battingTeam} ${inn.totalRuns}/${inn.wickets} (${inn.overs})`).join('  ·  ')}
              </p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 md:w-[300px]">
            <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-faint">Run rate</p>
              <p className="tabular mt-1 text-lg font-bold text-ink">{match.runRate.toFixed(2)}</p>
            </div>
            <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-faint">Extras</p>
              <p className="tabular mt-1 text-lg font-bold text-ink">{card.extras.total}</p>
            </div>
            <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-faint">{chasing ? 'Req. rate' : 'Balls left'}</p>
              <p className="tabular mt-1 text-lg font-bold text-ink">{chasing ? card.requiredRunRate.toFixed(2) : card.ballsRemaining}</p>
            </div>
          </div>
        </div>

        {/* Recent overs */}
        <div className="border-t border-white/[0.06] px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Recent balls</span>
            {recent.length === 0 ? (
              <span className="text-xs text-ink-faint">No deliveries yet</span>
            ) : (
              recent.map((b) => (
                <motion.span
                  key={b.seq}
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.2 }}
                  title={`${b.bowler} to ${b.batsman} · over ${b.over}.${b.ball}`}
                  className={cn(
                    'tabular inline-flex h-7 min-w-[30px] items-center justify-center rounded-md border px-1.5 text-xs font-bold',
                    ballChipClass(b.label, b.wicket),
                  )}
                >
                  {b.label}
                </motion.span>
              ))
            )}
            {card.lastWicket && (
              <span className="ml-auto text-[11px] text-ink-faint">
                Last wicket: {card.lastWicket.batsman} ({card.lastWicket.runs}) · {card.lastWicket.wicketType} · {card.lastWicket.over} ov
              </span>
            )}
          </div>
        </div>
      </div>

      {summaries.length > 0 && (
        <div className="space-y-3">
          {[...summaries].reverse().slice(0, 2).map((s) => (
            <div key={s.id} className="card border-lime/15 p-4 sm:p-5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Sparkles className="h-4 w-4 text-lime" /> Innings {s.innings} summary
                </h2>
                <span className="badge border-white/10 bg-white/[0.04] text-ink-muted">{s.source === 'ai' ? 'AI insights' : 'Match report'}</span>
              </div>
              <p className="text-sm leading-relaxed text-ink-muted">{s.summary}</p>
              {s.highlights.length > 0 && (
                <ul className="mt-3 grid gap-1.5 sm:grid-cols-3">
                  {s.highlights.map((h, i) => (
                    <li key={i} className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs leading-relaxed text-ink">
                      <span className="mr-1.5 font-bold text-lime">{i + 1}</span>
                      {h}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
