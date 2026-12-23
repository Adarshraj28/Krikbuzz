'use client';

import { cn } from '@/lib/format';
import type { MatchScorecard } from '@/lib/types';

export function ScorecardTables({ scorecard }: { scorecard: MatchScorecard }) {
  const card = scorecard;
  const activeBatters = card.batsmen.filter((b) => b.balls > 0 || b.runs > 0 || b.name === card.striker || b.name === card.nonStriker);
  const bowlers = card.bowlers.filter((b) => b.balls > 0 || b.name === card.currentBowler);

  return (
    <section className="card overflow-hidden" aria-label="Scorecard">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3 sm:px-5">
        <h2 className="text-sm font-semibold text-ink">{card.battingTeam} — batting</h2>
        <span className="text-xs text-ink-muted">
          Partnership <span className="tabular font-semibold text-ink">{card.partnership.runs}</span> ({card.partnership.balls} balls)
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead>
            <tr className="border-b border-white/[0.06] text-[11px] uppercase tracking-wider text-ink-faint">
              <th scope="col" className="px-4 py-2 font-semibold sm:px-5">Batter</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">R</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">B</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">4s</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">6s</th>
              <th scope="col" className="px-4 py-2 text-right font-semibold sm:px-5">SR</th>
            </tr>
          </thead>
          <tbody>
            {activeBatters.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-5 text-center text-sm text-ink-muted sm:px-5">
                  No batter has faced a ball yet.
                </td>
              </tr>
            ) : (
              activeBatters.map((b) => {
                const isStriker = b.name === card.striker;
                const isNonStriker = b.name === card.nonStriker;
                const atCrease = isStriker || isNonStriker;
                return (
                  <tr key={b.name} className={cn('border-b border-white/[0.04] last:border-0', atCrease && 'bg-electric/[0.05]')}>
                    <td className="px-4 py-2.5 sm:px-5">
                      <div className="flex items-center gap-2">
                        <span className={cn('font-medium', atCrease ? 'text-ink' : 'text-ink-muted')}>{b.name}</span>
                        {isStriker && <span className="rounded bg-lime/20 px-1.5 py-0.5 text-[10px] font-bold text-lime">*</span>}
                        {!b.out && !atCrease && card.status === 'LIVE' && <span className="text-[10px] text-ink-faint">not out</span>}
                      </div>
                      {b.out && <p className="text-[11px] text-ink-faint">{b.dismissal}</p>}
                      {isStriker && <p className="text-[11px] text-electric-400">on strike</p>}
                    </td>
                    <td className="tabular px-2 py-2.5 text-right font-bold text-ink">{b.runs}</td>
                    <td className="tabular px-2 py-2.5 text-right text-ink-muted">{b.balls}</td>
                    <td className="tabular px-2 py-2.5 text-right text-ink-muted">{b.fours}</td>
                    <td className="tabular px-2 py-2.5 text-right text-ink-muted">{b.sixes}</td>
                    <td className="tabular px-4 py-2.5 text-right text-ink-muted sm:px-5">{b.strikeRate.toFixed(1)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-white/[0.06] px-4 py-2.5 text-xs text-ink-muted sm:px-5">
        <span>
          Extras <span className="tabular font-semibold text-ink">{card.extras.total}</span> (wd {card.extras.wides}, nb {card.extras.noBalls}, b {card.extras.byes}, lb {card.extras.legByes})
        </span>
        {card.yetToBat.length > 0 && (
          <span className="truncate">
            Yet to bat: <span className="text-ink">{card.yetToBat.slice(0, 4).join(', ')}{card.yetToBat.length > 4 ? '…' : ''}</span>
          </span>
        )}
      </div>

      <div className="border-t border-white/[0.06] px-4 py-3 sm:px-5">
        <h2 className="text-sm font-semibold text-ink">{card.bowlingTeam} — bowling</h2>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead>
            <tr className="border-b border-white/[0.06] text-[11px] uppercase tracking-wider text-ink-faint">
              <th scope="col" className="px-4 py-2 font-semibold sm:px-5">Bowler</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">O</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">R</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">W</th>
              <th scope="col" className="px-4 py-2 text-right font-semibold sm:px-5">Econ</th>
            </tr>
          </thead>
          <tbody>
            {bowlers.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-5 text-center text-sm text-ink-muted sm:px-5">
                  No balls bowled yet.
                </td>
              </tr>
            ) : (
              bowlers.map((b) => {
                const current = b.name === card.currentBowler && card.status === 'LIVE';
                return (
                  <tr key={b.name} className={cn('border-b border-white/[0.04] last:border-0', current && 'bg-electric/[0.05]')}>
                    <td className="px-4 py-2.5 sm:px-5">
                      <span className={cn('font-medium', current ? 'text-ink' : 'text-ink-muted')}>{b.name}</span>
                      {current && <span className="ml-2 text-[11px] text-electric-400">bowling</span>}
                    </td>
                    <td className="tabular px-2 py-2.5 text-right text-ink-muted">{b.overs}</td>
                    <td className="tabular px-2 py-2.5 text-right text-ink-muted">{b.runsConceded}</td>
                    <td className="tabular px-2 py-2.5 text-right font-bold text-ink">{b.wickets}</td>
                    <td className="tabular px-4 py-2.5 text-right text-ink-muted sm:px-5">{b.economy.toFixed(2)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
