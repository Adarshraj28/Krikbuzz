'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { ArrowRight, Radio } from 'lucide-react';
import { io } from 'socket.io-client';
import { wsUrl } from '@/lib/api';
import type { LiveEvent, MatchSummary } from '@/lib/types';
import { LiveDot } from '@/components/ui';

/** Hero preview that updates live from the demo match WebSocket (no auth needed to watch). */
export function LivePreview({ initial }: { initial: MatchSummary | null }) {
  const [match, setMatch] = useState<MatchSummary | null>(initial);

  useEffect(() => {
    setMatch(initial);
  }, [initial]);

  useEffect(() => {
    if (!initial) return;
    const socket = io(wsUrl(), {
      path: '/ws',
      transports: ['websocket', 'polling'],
      query: { matchId: initial.id, since: String(initial.lastSeq) },
      reconnection: true,
      reconnectionDelay: 800,
      reconnectionDelayMax: 4000,
      forceNew: true,
    });
    socket.on('event', (ev: LiveEvent) => {
      setMatch((prev) => {
        if (!prev) return prev;
        if (ev.type === 'ball') {
          const score = ev.score as { totalRuns: number; wickets: number; legalBalls: number; overs: string; currentInnings: number; status: MatchSummary['status'] } | undefined;
          if (!score) return prev;
          return {
            ...prev,
            totalRuns: score.totalRuns,
            wickets: score.wickets,
            legalBalls: score.legalBalls,
            overs: score.overs,
            currentInnings: score.currentInnings,
            status: score.status,
            lastSeq: Number(ev.seq),
            runRate: score.legalBalls > 0 ? Math.round((score.totalRuns / (score.legalBalls / 6)) * 100) / 100 : 0,
          };
        }
        if (ev.type === 'reset' && ev.match) return ev.match as MatchSummary;
        return prev;
      });
    });
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [initial]);

  if (!match) {
    return (
      <div className="card overflow-hidden p-5">
        <div className="skeleton mb-4 h-5 w-24" />
        <div className="skeleton mb-3 h-9 w-40" />
        <div className="skeleton h-4 w-52" />
      </div>
    );
  }

  const chasing = match.currentInnings === 2;
  const battingTeam = chasing ? match.teamB : match.teamA;
  const bowlingTeam = chasing ? match.teamA : match.teamB;
  const isLive = match.status === 'LIVE';

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }} className="card relative overflow-hidden border-electric/20 p-5 shadow-glow sm:p-6">
      <div className="flex items-center justify-between">
        {isLive ? <LiveDot /> : <span className="badge border-white/10 bg-white/[0.04] text-ink-muted">{match.status}</span>}
        <span className="text-xs font-medium text-ink-muted">{match.oversPerInnings} overs · Demo match</span>
      </div>

      <div className="mt-4 flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">{battingTeam}</p>
          <motion.p
            key={`${match.totalRuns}-${match.wickets}`}
            initial={{ opacity: 0.5, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="tabular mt-1 text-4xl font-bold leading-none tracking-tight text-ink sm:text-5xl"
          >
            {match.totalRuns}<span className="text-ink-faint">/</span>{match.wickets}
          </motion.p>
          <p className="tabular mt-2 text-sm text-ink-muted">
            ({match.overs} ov) · CRR {match.runRate.toFixed(2)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-ink-faint">vs</p>
          <p className="mt-1 text-sm font-semibold text-ink-muted">{bowlingTeam}</p>
          {match.target != null && (
            <p className="tabular mt-2 text-xs text-lime">
              Need {Math.max(0, match.target - match.totalRuns)} from {Math.max(0, match.oversPerInnings * 6 - match.legalBalls)} balls
            </p>
          )}
        </div>
      </div>

      <div className="mt-5 flex items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
        <span className="flex items-center gap-1.5 text-xs text-ink-muted">
          <Radio className="h-3.5 w-3.5 text-electric-400" /> Ball-by-ball · AI commentary
        </span>
        <Link href={`/matches/${match.id}`} className="btn-primary btn-sm">
          Open match centre <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </motion.div>
  );
}
