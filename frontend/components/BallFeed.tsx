'use client';

import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Radio, Sparkles } from 'lucide-react';
import { ballChipClass, cn, formatTime } from '@/lib/format';
import type { BallItem } from '@/lib/types';
import { EmptyState } from '@/components/ui';

function labelFor(ball: BallItem): string {
  if (ball.wicket) return 'W';
  switch (ball.extraType) {
    case 'wide':
      return ball.extras > 1 ? `${ball.extras}wd` : 'wd';
    case 'noball':
      return ball.batsmanRuns > 0 ? `${ball.batsmanRuns}nb` : 'nb';
    case 'bye':
      return `${ball.extras}b`;
    case 'legbye':
      return `${ball.extras}lb`;
    default:
      return String(ball.batsmanRuns);
  }
}

export function BallFeed({ balls, compactLimit = 120 }: { balls: BallItem[]; compactLimit?: number }) {
  const scroller = useRef<HTMLDivElement>(null);
  const list = balls.slice(-compactLimit).reverse();
  const latestSeq = balls.length > 0 ? balls[balls.length - 1].seq : 0;

  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [latestSeq]);

  return (
    <section className="card overflow-hidden" aria-label="Ball-by-ball commentary">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3 sm:px-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Radio className="h-4 w-4 text-electric-400" /> Ball-by-ball
        </h2>
        <span className="tabular text-xs text-ink-muted">{balls.length} deliveries</span>
      </div>

      <div ref={scroller} className="max-h-[560px] overflow-y-auto">
        {list.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState title="Waiting for the first ball" description="Every delivery will appear here with commentary the moment it is bowled." icon={<Radio className="h-5 w-5" />} />
          </div>
        ) : (
          <ol className="divide-y divide-white/[0.04]">
            <AnimatePresence initial={false}>
              {list.map((ball, index) => {
                const label = labelFor(ball);
                return (
                  <motion.li
                    key={ball.seq}
                    initial={index === 0 ? { opacity: 0, y: -8 } : false}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, ease: 'easeOut' }}
                    className="flex gap-3 px-4 py-3 sm:px-5"
                  >
                    <span
                      className={cn(
                        'tabular mt-0.5 inline-flex h-8 w-9 shrink-0 items-center justify-center rounded-lg border text-xs font-bold',
                        ballChipClass(label, ball.wicket),
                      )}
                    >
                      {label}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-faint">
                        <span className="tabular font-semibold text-ink-muted">
                          {ball.over}.{ball.ball}
                        </span>
                        <span className="tabular">#{ball.seq}</span>
                        <span>· {ball.bowler} to {ball.batsman}</span>
                        <span>· {formatTime(ball.createdAt)}</span>
                        {ball.commentarySource === 'ai' && (
                          <span className="inline-flex items-center gap-1 rounded bg-lime/10 px-1.5 py-0.5 text-[10px] font-semibold text-lime">
                            <Sparkles className="h-2.5 w-2.5" /> AI
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-ink">{ball.commentary || '—'}</p>
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ol>
        )}
      </div>
    </section>
  );
}
