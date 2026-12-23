'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Lock, Target, Trophy } from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/api';
import { cn } from '@/lib/format';
import type { Bucket, Prediction, PredictionWindow } from '@/lib/types';
import { useAuthStore } from '@/stores/authStore';
import { useMatchStore } from '@/stores/matchStore';
import { toast } from '@/stores/toastStore';
import { FormError, Spinner } from '@/components/ui';

const BUCKETS: Array<{ value: Bucket; hint: string }> = [
  { value: '0-5', hint: 'Tight over' },
  { value: '6-10', hint: 'Steady scoring' },
  { value: '11+', hint: 'Big over' },
];

function pointsStyle(points: number): string {
  if (points === 10) return 'border-lime/30 bg-lime/10 text-lime';
  if (points === 3) return 'border-electric/30 bg-electric/10 text-electric-400';
  return 'border-white/10 bg-white/[0.04] text-ink-muted';
}

interface Props {
  matchId: string;
}

export function PredictionPanel({ matchId }: Props) {
  const token = useAuthStore((s) => s.token);
  const hydrated = useAuthStore((s) => s.hydrated);
  const windowInfo = useMatchStore((s) => s.predictionWindow);
  const leaderboardVersion = useMatchStore((s) => s.leaderboardVersion);
  const matchStatus = useMatchStore((s) => s.match?.status);

  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<Bucket | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) {
      setPredictions([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ predictions: Prediction[]; window: PredictionWindow }>(`/api/matches/${encodeURIComponent(matchId)}/predictions`, { token });
      setPredictions(data.predictions);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [matchId, token]);

  useEffect(() => {
    void load();
  }, [load, leaderboardVersion]);

  const currentWindow = windowInfo;
  const open = !!currentWindow?.open && currentWindow.over != null;
  const existing = currentWindow && currentWindow.over != null
    ? predictions.find((p) => p.innings === currentWindow.innings && p.over === currentWindow.over)
    : undefined;

  const submit = async (bucket: Bucket) => {
    if (!currentWindow || currentWindow.over == null) return;
    setSubmitting(bucket);
    setSubmitError(null);
    try {
      const res = await apiFetch<{ prediction: Prediction }>(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
        method: 'POST',
        token,
        body: { innings: currentWindow.innings, over: currentWindow.over, bucket },
      });
      setPredictions((prev) => [...prev.filter((p) => !(p.innings === res.prediction.innings && p.over === res.prediction.over)), res.prediction]);
      toast.success(`Prediction locked: ${bucket} runs in over ${currentWindow.over + 1}`);
    } catch (err) {
      const message = errorMessage(err);
      setSubmitError(message);
      toast.error(message);
      void load();
    } finally {
      setSubmitting(null);
    }
  };

  const scored = predictions.filter((p) => p.scored).sort((a, b) => b.innings - a.innings || b.over - a.over);
  const totalPoints = predictions.reduce((sum, p) => sum + p.points, 0);

  return (
    <section className="card-pad" aria-label="Over predictions">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Target className="h-4 w-4 text-lime" /> Next over prediction
        </h2>
        {token && (
          <span className="tabular flex items-center gap-1 text-xs font-semibold text-lime">
            <Trophy className="h-3.5 w-3.5" /> {totalPoints} pts
          </span>
        )}
      </div>

      {!hydrated ? (
        <div className="skeleton h-24 w-full" />
      ) : !token ? (
        <div className="rounded-lg border border-dashed border-white/10 px-4 py-5 text-center">
          <p className="text-sm text-ink">Log in to predict the next over and climb the leaderboard.</p>
          <Link href={`/login?next=${encodeURIComponent(`/matches/${matchId}`)}`} className="btn-primary btn-sm mt-3">
            Log in to play
          </Link>
        </div>
      ) : !open ? (
        <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3.5 py-3 text-sm text-ink-muted">
          <Lock className="h-4 w-4 shrink-0" />
          {matchStatus === 'COMPLETED' ? 'Match finished — predictions are closed.' : currentWindow?.reason ?? 'Predictions are closed right now.'}
        </div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-ink">
              How many runs in <span className="font-semibold text-electric-400">over {currentWindow.over! + 1}</span>?
            </p>
            {existing && (
              <span className="badge border-lime/25 bg-lime/10 text-lime">
                <Lock className="h-3 w-3" /> Locked: {existing.bucket}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Choose runs bucket for the next over">
            {BUCKETS.map((b) => {
              const chosen = existing?.bucket === b.value;
              const disabled = !!existing || submitting !== null;
              return (
                <button
                  key={b.value}
                  type="button"
                  onClick={() => submit(b.value)}
                  disabled={disabled}
                  aria-pressed={chosen}
                  className={cn(
                    'group relative flex flex-col items-center rounded-lg border px-2 py-3 text-center transition-all',
                    chosen
                      ? 'border-lime bg-lime/15 text-ink'
                      : 'border-white/10 bg-white/[0.03] text-ink hover:border-electric/50 hover:bg-electric/10',
                    disabled && !chosen && 'cursor-not-allowed opacity-45 hover:border-white/10 hover:bg-white/[0.03]',
                  )}
                >
                  <span className="tabular text-xl font-bold leading-none">
                    {submitting === b.value ? <Spinner className="h-5 w-5" /> : b.value}
                  </span>
                  <span className="mt-1.5 text-[10px] font-medium uppercase tracking-wide text-ink-muted">{b.hint}</span>
                  {chosen && <Check className="absolute right-1.5 top-1.5 h-3.5 w-3.5 text-lime" aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          <p className="mt-3 text-[11px] leading-relaxed text-ink-faint">
            Exact bucket = <span className="font-semibold text-lime">10 pts</span> · adjacent bucket ={' '}
            <span className="font-semibold text-electric-400">3 pts</span> · wrong = 0. One prediction per over. It locks automatically when the over starts.
          </p>
          {submitError && (
            <div className="mt-3">
              <FormError message={submitError} />
            </div>
          )}
        </>
      )}

      {error && (
        <div className="mt-3">
          <FormError message={error} />
        </div>
      )}

      {token && (
        <div className="mt-4 border-t border-white/[0.06] pt-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Your recent predictions</p>
            {loading && <Spinner className="h-3.5 w-3.5 text-ink-faint" />}
          </div>
          {scored.length === 0 && !loading ? (
            <p className="text-xs text-ink-faint">No scored predictions yet in this match. Your first over result will show here.</p>
          ) : (
            <ul className="space-y-1.5">
              {scored.slice(0, 4).map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-ink-muted">
                    Inn {p.innings} · Over {p.over + 1} · <span className="font-semibold text-ink">{p.bucket}</span>
                  </span>
                  <span className={cn('tabular rounded-md border px-1.5 py-0.5 text-[11px] font-bold', pointsStyle(p.points))}>
                    {p.points > 0 ? `+${p.points}` : '0'} pts
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
