'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { ArrowRight, BarChart3, Bot, Brain, MessageSquare, Radio, ShieldCheck, Target, Trophy, Zap } from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/api';
import type { MatchSummary } from '@/lib/types';
import { useAuthStore } from '@/stores/authStore';
import { LivePreview } from '@/components/LivePreview';
import { MatchCard } from '@/components/MatchCard';
import { EmptyState, ErrorState, Logo } from '@/components/ui';

const FEATURES = [
  { icon: Radio, title: 'Ball-by-ball, in real time', text: 'Every delivery reaches your screen in under a second with a live scoreboard and instant commentary.' },
  { icon: Target, title: 'Predict the next over', text: 'Pick 0–5, 6–10 or 11+ runs. Exact calls earn 10 points, adjacent calls earn 3.' },
  { icon: Trophy, title: 'Live leaderboard', text: 'Compete with every fan. Rankings update the moment each over is completed.' },
  { icon: Brain, title: 'AI commentary', text: 'Short, grounded commentary for every ball, generated asynchronously so the score never waits.' },
  { icon: Bot, title: 'Ask the Match', text: 'Ask who is scoring, the run rate or the target. Answers come from stored match data only.' },
  { icon: MessageSquare, title: 'Fan chat', text: 'Match-night conversation with AI moderation, rate limiting and instant delivery.' },
];

export default function LandingPage() {
  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ matches: MatchSummary[] }>('/api/matches');
      setMatches(res.matches);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const liveMatches = matches.filter((m) => m.status === 'LIVE');
  const featured = liveMatches[0] ?? matches.find((m) => m.id === 'demo') ?? null;
  const upcoming = matches.filter((m) => m.status === 'UPCOMING');
  const completed = matches.filter((m) => m.status === 'COMPLETED');

  return (
    <div className="min-h-dvh">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-navy-950/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Logo />
          <nav className="hidden items-center gap-1 md:flex" aria-label="Landing navigation">
            <Link href="/matches/demo" className="nav-link py-2">
              Live match
            </Link>
            <Link href="#features" className="nav-link py-2">
              Features
            </Link>
            <Link href="/leaderboard" className="nav-link py-2">
              Leaderboard
            </Link>
          </nav>
          <div className="flex items-center gap-2">
            {hydrated && user ? (
              <Link href="/dashboard" className="btn-primary btn-sm sm:px-4 sm:py-2.5">
                Dashboard <ArrowRight className="hidden h-3.5 w-3.5 sm:block" />
              </Link>
            ) : (
              <>
                <Link href="/login" className="btn-ghost btn-sm sm:px-4 sm:py-2.5">
                  Log in
                </Link>
                <Link href="/signup" className="btn-primary btn-sm sm:px-4 sm:py-2.5">
                  Sign up
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-4 pb-12 pt-10 sm:px-6 sm:pt-16">
          <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
            <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: 'easeOut' }}>
              <span className="badge border-electric/25 bg-electric/10 text-electric-400">
                <Zap className="h-3 w-3" /> Live cricket, reimagined
              </span>
              <h1 className="mt-4 text-4xl font-bold leading-[1.08] tracking-tight text-ink sm:text-5xl lg:text-6xl">
                Every ball. Every roar. <span className="text-electric-400">In real time.</span>
              </h1>
              <p className="mt-4 max-w-xl text-base leading-relaxed text-ink-muted sm:text-lg">
                Krikbuzz Live brings the match centre to your pocket: instant ball-by-ball scores, over predictions, a live leaderboard, fan chat and an AI assistant that answers from real match data.
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link href="/matches/demo" className="btn-primary px-5 py-3">
                  <Radio className="h-4 w-4" /> Open live match centre
                </Link>
                <Link href="/signup" className="btn-ghost px-5 py-3">
                  Create free account
                </Link>
              </div>
              <dl className="mt-8 grid max-w-md grid-cols-3 gap-3">
                {[
                  { k: '< 1s', v: 'Ball delivery target' },
                  { k: '10 / 3', v: 'Points for exact / adjacent' },
                  { k: '100%', v: 'Answers from real data' },
                ].map((s) => (
                  <div key={s.v} className="rounded-lg border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
                    <dt className="tabular text-lg font-bold text-ink">{s.k}</dt>
                    <dd className="mt-0.5 text-[11px] leading-snug text-ink-muted">{s.v}</dd>
                  </div>
                ))}
              </dl>
            </motion.div>

            <div>
              {loading ? (
                <div className="card overflow-hidden p-5 sm:p-6">
                  <div className="skeleton mb-4 h-5 w-24" />
                  <div className="skeleton mb-3 h-10 w-44" />
                  <div className="skeleton mb-6 h-4 w-56" />
                  <div className="skeleton h-9 w-full" />
                </div>
              ) : error ? (
                <ErrorState message={error} onRetry={() => void load()} />
              ) : featured ? (
                <>
                  <LivePreview initial={featured} />
                  <p className="mt-2 text-center text-[11px] text-ink-faint">Demo match runs automatically · scores update live</p>
                </>
              ) : (
                <EmptyState title="No live match right now" description="Check back soon for the next match." />
              )}
            </div>
          </div>
        </section>

        {/* Featured live match */}
        <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6" aria-label="Featured live match">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <h2 className="section-title">Featured live match</h2>
              <p className="mt-1 text-sm text-ink-muted">Follow the demo match from the first ball to the last.</p>
            </div>
            <Link href="/matches/demo" className="hidden items-center gap-1 text-sm font-semibold text-electric-400 hover:underline sm:flex">
              Match centre <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          {loading ? (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="skeleton h-44 w-full" />
              <div className="skeleton h-44 w-full" />
            </div>
          ) : error ? null : liveMatches.length === 0 ? (
            <EmptyState title="No live matches now" description="The demo match starts automatically when the simulator runs." />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {liveMatches.map((m) => (
                <MatchCard key={m.id} match={m} />
              ))}
            </div>
          )}
        </section>

        {/* Upcoming + recent */}
        <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <div className="grid gap-8 lg:grid-cols-2">
            <div>
              <h2 className="section-title mb-4">Upcoming matches</h2>
              {loading ? (
                <div className="space-y-3">
                  <div className="skeleton h-32 w-full" />
                  <div className="skeleton h-32 w-full" />
                </div>
              ) : upcoming.length === 0 ? (
                <EmptyState title="No upcoming matches scheduled" description="New fixtures will appear here." />
              ) : (
                <div className="space-y-3">
                  {upcoming.map((m) => (
                    <MatchCard key={m.id} match={m} compact />
                  ))}
                </div>
              )}
            </div>
            <div>
              <h2 className="section-title mb-4">Recent results</h2>
              {loading ? (
                <div className="space-y-3">
                  <div className="skeleton h-32 w-full" />
                  <div className="skeleton h-32 w-full" />
                </div>
              ) : completed.length === 0 ? (
                <EmptyState title="No completed matches" description="Results will show here after matches finish." />
              ) : (
                <div className="space-y-3">
                  {completed.map((m) => (
                    <MatchCard key={m.id} match={m} compact />
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <div className="mb-8 max-w-2xl">
            <h2 className="section-title text-2xl sm:text-3xl">Built for fans who never want to miss a ball</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">
              A real-time engine behind a clean match centre. Reliable reconnects replay every missed delivery, and all statistics are backed by PostgreSQL.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="card p-5 transition-colors hover:border-white/15">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-electric/15 text-electric-400">
                  <f.icon className="h-[18px] w-[18px]" />
                </span>
                <h3 className="mt-4 text-sm font-semibold text-ink">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{f.text}</p>
              </div>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3 rounded-xl border border-lime/15 bg-lime/[0.04] px-4 py-3.5 text-sm">
            <ShieldCheck className="h-4 w-4 shrink-0 text-lime" />
            <span className="text-ink-muted">
              Secure accounts, server-side prediction locking, chat rate limits and AI moderation are enforced on the backend.
            </span>
            <Link href="/signup" className="ml-auto inline-flex items-center gap-1 font-semibold text-lime hover:underline">
              Join free <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.07] py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-sm text-ink-muted sm:flex-row sm:px-6">
          <Logo />
          <p className="text-xs text-ink-faint">Real-time cricket match centre with AI · {new Date().getFullYear()}</p>
          <div className="flex items-center gap-4 text-xs">
            <Link href="/matches/demo" className="hover:text-ink">
              Live match
            </Link>
            <Link href="/leaderboard" className="hover:text-ink">
              Leaderboard
            </Link>
            <Link href="/login" className="hover:text-ink">
              Log in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
