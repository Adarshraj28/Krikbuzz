'use client';

import { useCallback, useEffect, useState } from 'react';
import { Activity, Bot, Database, MessageSquare, Play, RotateCcw, Square, StepForward, Users } from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/api';
import { cn, formatDateTime } from '@/lib/format';
import type { AdminHealth, ChatMessage, MatchScorecard, MatchSummary, User } from '@/lib/types';
import { useAuthStore } from '@/stores/authStore';
import { toast } from '@/stores/toastStore';
import { RequireAuth } from '@/components/RequireAuth';
import { EmptyState, ErrorState, FormError, PageSkeleton, Spinner } from '@/components/ui';

interface MatchStateResponse {
  match: MatchSummary;
  engineState: Record<string, unknown>;
  scorecard: MatchScorecard;
  summaries: Array<{ id: string; innings: number; summary: string; highlights: string[]; source: string }>;
  ballCount: number;
}

interface AdminChatRow extends ChatMessage {
  email: string;
  moderationReason: string | null;
}

function HealthCard({ label, value, hint, tone = 'default' }: { label: string; value: string; hint?: string; tone?: 'default' | 'good' | 'bad' }) {
  return (
    <div className="card p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{label}</p>
      <p className={cn('tabular mt-1.5 text-xl font-bold', tone === 'good' && 'text-lime', tone === 'bad' && 'text-danger', tone === 'default' && 'text-ink')}>{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

function AdminContent() {
  const token = useAuthStore((s) => s.token);
  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [state, setState] = useState<MatchStateResponse | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [chat, setChat] = useState<AdminChatRow[]>([]);
  const [chatFilter, setChatFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadAll = useCallback(
    async (silent = false) => {
      if (!token) return;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const [healthRes, stateRes, usersRes, chatRes] = await Promise.all([
          apiFetch<AdminHealth>('/api/admin/health', { token }),
          apiFetch<MatchStateResponse>('/api/admin/matches/demo/state', { token }),
          apiFetch<{ users: User[] }>('/api/admin/users', { token }),
          apiFetch<{ messages: AdminChatRow[] }>(`/api/admin/chat${chatFilter ? `?status=${chatFilter}` : ''}`, { token }),
        ]);
        setHealth(healthRes);
        setState(stateRes);
        setUsers(usersRes.users);
        setChat(chatRes.messages);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setLoading(false);
      }
    },
    [token, chatFilter],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const timer = setInterval(() => void loadAll(true), 5000);
    return () => clearInterval(timer);
  }, [loadAll]);

  const simulate = async (action: 'start' | 'stop' | 'reset' | 'tick') => {
    if (!token) return;
    setActionBusy(action);
    setActionError(null);
    try {
      const res = await apiFetch<{ ok: boolean; simulatorRunning?: boolean; match?: MatchSummary }>('/api/matches/demo/simulate', {
        method: 'POST',
        token,
        body: { action },
      });
      toast.success(
        action === 'tick'
          ? 'One delivery bowled'
          : action === 'reset'
            ? 'Match reset — fresh innings started'
            : action === 'start'
              ? 'Simulator started'
              : 'Simulator stopped',
      );
      void res;
      await loadAll(true);
    } catch (err) {
      const message = errorMessage(err);
      setActionError(message);
      toast.error(message);
    } finally {
      setActionBusy(null);
    }
  };

  if (loading) return <PageSkeleton />;
  if (error && !health) return <ErrorState message={error} onRetry={() => void loadAll()} />;

  const sim = health?.simulator;
  const running = state?.match.simulatorRunning ?? false;

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-electric-400">Operations</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Admin dashboard</h1>
          <p className="mt-1 text-sm text-ink-muted">Simulator controls, match inspection, users, moderation and system health.</p>
        </div>
        <button type="button" onClick={() => void loadAll(true)} className="btn-ghost btn-sm">
          Refresh
        </button>
      </div>

      {error && <ErrorState message={error} onRetry={() => void loadAll()} />}

      {/* System health */}
      <section aria-label="System health" className="space-y-3">
        <h2 className="section-title flex items-center gap-2">
          <Activity className="h-4 w-4 text-lime" /> System health
        </h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <HealthCard label="API status" value={health?.status === 'ok' ? 'Healthy' : 'Degraded'} hint={`Uptime ${Math.floor((health?.uptimeSec ?? 0) / 60)}m ${(health?.uptimeSec ?? 0) % 60}s`} tone={health?.status === 'ok' ? 'good' : 'bad'} />
          <HealthCard label="PostgreSQL" value={health?.db === 'ok' ? 'Connected' : 'Error'} hint={health?.dbLatencyMs != null ? `${health.dbLatencyMs} ms query` : undefined} tone={health?.db === 'ok' ? 'good' : 'bad'} />
          <HealthCard label="Redis pub/sub" value={health?.redis === 'redis' ? 'Connected' : 'In-process fallback'} hint={health?.redis === 'redis' ? 'Multi-instance broadcasting active' : 'Single instance mode'} tone={health?.redis === 'redis' ? 'good' : 'bad'} />
          <HealthCard label="AI provider" value={health?.ai.available ? health.ai.provider : 'Not configured'} hint={health?.ai.available ? `Queue ${health.ai.queue.pending} pending · ${health.ai.queue.processed} done` : 'Using deterministic fallbacks'} />
        </div>
        {health && (
          <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5 text-xs text-ink-muted">
            <span>Users: <span className="tabular font-semibold text-ink">{health.counts.users}</span></span>
            <span>Matches: <span className="tabular font-semibold text-ink">{health.counts.matches}</span></span>
            <span>Balls stored: <span className="tabular font-semibold text-ink">{health.counts.balls}</span></span>
            <span>Predictions: <span className="tabular font-semibold text-ink">{health.counts.predictions}</span></span>
            <span>Chat: <span className="tabular font-semibold text-ink">{health.counts.chatMessages}</span></span>
            <span>Rejected: <span className="tabular font-semibold text-danger">{health.counts.rejectedMessages}</span></span>
            <span>Summaries: <span className="tabular font-semibold text-ink">{health.counts.summaries}</span></span>
          </div>
        )}
      </section>

      {/* Simulator controls */}
      <section aria-label="Simulator controls" className="card-pad space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="section-title flex items-center gap-2">
            <Bot className="h-4 w-4 text-electric-400" /> Demo simulator
          </h2>
          <span className={cn('badge', running ? 'border-lime/25 bg-lime/10 text-lime' : 'border-white/10 bg-white/[0.04] text-ink-muted')}>
            {running ? 'Running' : 'Stopped'}
          </span>
        </div>
        <div className="grid gap-2 text-xs text-ink-muted sm:grid-cols-3">
          <p>Worker: <span className="font-semibold text-ink">{sim?.running ? (sim.leader ? 'active leader' : 'standby') : 'not started'}</span></p>
          <p>Interval: <span className="tabular font-semibold text-ink">{sim?.intervalMs ?? 0} ms</span></p>
          <p>Last ball seq: <span className="tabular font-semibold text-ink">{sim?.lastBallSeq ?? '—'}</span></p>
          <p>Cycle: <span className="tabular font-semibold text-ink">{state?.match.cycle ?? '—'}</span></p>
          <p>Last tick: <span className="font-semibold text-ink">{sim?.lastTickAt ? formatDateTime(sim.lastTickAt) : '—'}</span></p>
          <p>Leader lock: <span className="font-semibold text-ink">{sim?.leader ? 'held' : 'not held'}</span></p>
        </div>
        {sim?.lastError && <p className="text-xs text-warn">Last simulator error: {sim.lastError}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void simulate('start')} disabled={actionBusy !== null} className="btn-lime btn-sm">
            {actionBusy === 'start' ? <Spinner /> : <Play className="h-3.5 w-3.5" />} Start simulator
          </button>
          <button type="button" onClick={() => void simulate('stop')} disabled={actionBusy !== null} className="btn-ghost btn-sm">
            {actionBusy === 'stop' ? <Spinner /> : <Square className="h-3.5 w-3.5" />} Stop simulator
          </button>
          <button type="button" onClick={() => void simulate('tick')} disabled={actionBusy !== null} className="btn-primary btn-sm">
            {actionBusy === 'tick' ? <Spinner /> : <StepForward className="h-3.5 w-3.5" />} Bowl one ball
          </button>
          <button type="button" onClick={() => void simulate('reset')} disabled={actionBusy !== null} className="btn-danger btn-sm">
            {actionBusy === 'reset' ? <Spinner /> : <RotateCcw className="h-3.5 w-3.5" />} Reset match
          </button>
        </div>
        {actionError && <FormError message={actionError} />}
        <p className="text-[11px] leading-relaxed text-ink-faint">
          Controls are authorised on the backend with an admin JWT. Only one backend instance simulates at a time via a database lease.
        </p>
      </section>

      {/* Match state */}
      <section aria-label="Match state inspector" className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3 sm:px-5">
          <h2 className="section-title flex items-center gap-2">
            <Database className="h-4 w-4 text-electric-400" /> Match state — demo
          </h2>
          {state && <span className="text-xs text-ink-muted">{state.ballCount} balls in this cycle</span>}
        </div>
        {state ? (
          <div className="grid gap-4 p-4 sm:p-5 md:grid-cols-2">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
              {[
                ['Status', state.match.status],
                ['Score', `${state.match.totalRuns}/${state.match.wickets}`],
                ['Overs', `${state.match.overs} (${state.match.legalBalls} legal balls)`],
                ['Innings', String(state.match.currentInnings)],
                ['Target', state.match.target != null ? String(state.match.target) : '—'],
                ['First innings', state.match.firstInningsRuns != null ? String(state.match.firstInningsRuns) : '—'],
                ['Run rate', state.match.runRate.toFixed(2)],
                ['Last seq', String(state.match.lastSeq)],
                ['Cycle', String(state.match.cycle)],
                ['Result', state.match.resultText ?? '—'],
              ].map(([k, v]) => (
                <div key={k} className="flex flex-col border-b border-white/[0.04] pb-1.5">
                  <dt className="text-[10px] font-semibold uppercase tracking-wider text-ink-faint">{k}</dt>
                  <dd className="tabular mt-0.5 font-semibold text-ink">{v}</dd>
                </div>
              ))}
            </dl>
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-faint">Persistent engine state</p>
              <pre className="overflow-x-auto rounded-lg border border-white/[0.06] bg-navy-950/70 p-3 text-xs leading-relaxed text-electric-400">
                {JSON.stringify(state.engineState, null, 2)}
              </pre>
              <p className="mt-2 text-xs text-ink-muted">
                Striker: <span className="font-semibold text-ink">{state.scorecard.striker ?? '—'}</span> · Non-striker:{' '}
                <span className="font-semibold text-ink">{state.scorecard.nonStriker ?? '—'}</span> · Bowler:{' '}
                <span className="font-semibold text-ink">{state.scorecard.currentBowler ?? '—'}</span>
              </p>
            </div>
          </div>
        ) : (
          <div className="p-4">
            <EmptyState title="No match state available" />
          </div>
        )}
      </section>

      <div className="grid gap-7 xl:grid-cols-2">
        {/* Users */}
        <section aria-label="Users" className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3 sm:px-5">
            <h2 className="section-title flex items-center gap-2">
              <Users className="h-4 w-4 text-electric-400" /> Users
            </h2>
            <span className="tabular text-xs text-ink-muted">{users.length}</span>
          </div>
          {users.length === 0 ? (
            <div className="p-4">
              <EmptyState title="No users yet" description="New fan signups will appear here." />
            </div>
          ) : (
            <div className="max-h-[360px] overflow-auto">
              <table className="w-full min-w-[420px] text-left text-sm">
                <thead className="sticky top-0 bg-navy-850">
                  <tr className="border-b border-white/[0.06] text-[11px] uppercase tracking-wider text-ink-faint">
                    <th scope="col" className="px-4 py-2 font-semibold">Name</th>
                    <th scope="col" className="px-4 py-2 font-semibold">Email</th>
                    <th scope="col" className="px-4 py-2 font-semibold">Role</th>
                    <th scope="col" className="px-4 py-2 font-semibold">Joined</th>
                  </tr>
                </thead>
                <tbody>
                  {users.slice(0, 100).map((u) => (
                    <tr key={u.id} className="border-b border-white/[0.04] last:border-0">
                      <td className="px-4 py-2.5 font-medium text-ink">{u.name}</td>
                      <td className="px-4 py-2.5 text-ink-muted">{u.email}</td>
                      <td className="px-4 py-2.5">
                        <span className={cn('badge', u.role === 'ADMIN' ? 'border-lime/25 bg-lime/10 text-lime' : 'border-white/10 bg-white/[0.04] text-ink-muted')}>{u.role}</span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-ink-muted">{formatDateTime(u.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Moderation log */}
        <section aria-label="Chat moderation" className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3 sm:px-5">
            <h2 className="section-title flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-electric-400" /> Chat moderation
            </h2>
            <label htmlFor="mod-filter" className="sr-only">
              Filter by moderation status
            </label>
            <select id="mod-filter" value={chatFilter} onChange={(e) => setChatFilter(e.target.value)} className="rounded-lg border border-white/10 bg-navy-900 px-2.5 py-1.5 text-xs text-ink">
              <option value="">All messages</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
            </select>
          </div>
          {chat.length === 0 ? (
            <div className="p-4">
              <EmptyState title="No chat messages" description="Fan messages and moderation decisions will show here." />
            </div>
          ) : (
            <ul className="max-h-[360px] divide-y divide-white/[0.04] overflow-auto">
              {chat.map((m) => (
                <li key={m.id} className="px-4 py-3 sm:px-5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-ink">{m.name}</span>
                    <span className={cn('badge', m.moderationStatus === 'APPROVED' ? 'border-lime/25 bg-lime/10 text-lime' : 'border-danger/25 bg-danger/10 text-danger')}>
                      {m.moderationStatus}
                    </span>
                    <span className="text-ink-faint">{formatDateTime(m.createdAt)}</span>
                    {m.moderationStatus === 'REJECTED' && m.moderationReason && <span className="text-danger">· {m.moderationReason}</span>}
                  </div>
                  <p className="mt-1 break-words text-sm text-ink-muted">{m.text}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

export default function AdminPage() {
  return (
    <RequireAuth adminOnly>
      <AdminContent />
    </RequireAuth>
  );
}
