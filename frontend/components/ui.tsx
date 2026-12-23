'use client';

import Link from 'next/link';
import { AlertCircle, CheckCircle2, Info, Inbox, Loader2, X } from 'lucide-react';
import { cn, initials } from '@/lib/format';
import { useToastStore } from '@/stores/toastStore';

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="group inline-flex items-center gap-2.5" aria-label="Krikbuzz Live home">
      <span className="relative flex h-8 w-8 items-center justify-center rounded-lg bg-electric text-white shadow-glow">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path d="M5 19L19 5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="7.5" cy="16.5" r="2.4" fill="currentColor" />
          <circle cx="12" cy="12" r="1.4" fill="#C6FF3D" />
          <circle cx="16.5" cy="7.5" r="2.4" fill="#C6FF3D" />
        </svg>
      </span>
      {!compact && (
        <span className="text-[17px] font-bold tracking-tight text-ink">
          Krikbuzz<span className="ml-1 font-semibold text-lime">Live</span>
        </span>
      )}
    </Link>
  );
}

export function LiveDot({ label = 'LIVE', className }: { label?: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-danger', className)}>
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-danger opacity-60" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-danger" />
      </span>
      {label}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('h-4 w-4 animate-spin', className)} aria-hidden="true" />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <div className="skeleton h-8 w-56" />
      <div className="skeleton h-40 w-full" />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="skeleton h-44 w-full" />
        <div className="skeleton h-44 w-full" />
      </div>
    </div>
  );
}

export function EmptyState({ title, description, icon, action }: { title: string; description?: string; icon?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-white/10 px-4 py-10 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-white/[0.04] text-ink-muted">{icon ?? <Inbox className="h-5 w-5" />}</div>
      <p className="text-sm font-semibold text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-ink-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center rounded-lg border border-danger/25 bg-danger/[0.06] px-4 py-8 text-center">
      <AlertCircle className="mb-2 h-6 w-6 text-danger" aria-hidden="true" />
      <p className="text-sm font-semibold text-ink">Something went wrong</p>
      <p className="mt-1 max-w-md text-sm text-ink-muted">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn-ghost btn-sm mt-4">
          Try again
        </button>
      )}
    </div>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-electric/20 text-xs font-bold text-electric-400', className)}
    >
      {initials(name)}
    </span>
  );
}

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger/25 bg-danger/10 px-3 py-2.5 text-sm text-danger">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function ToastHost() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[100] flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:items-end sm:px-6" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={cn(
            'pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm shadow-2xl backdrop-blur',
            t.kind === 'success' && 'border-lime/30 bg-[#0d1a0d]/95 text-ink',
            t.kind === 'error' && 'border-danger/35 bg-[#1d0d11]/95 text-ink',
            t.kind === 'info' && 'border-electric/30 bg-navy-800/95 text-ink',
          )}
        >
          {t.kind === 'success' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-lime" aria-hidden="true" />}
          {t.kind === 'error' && <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />}
          {t.kind === 'info' && <Info className="mt-0.5 h-4 w-4 shrink-0 text-electric-400" aria-hidden="true" />}
          <span className="flex-1 leading-snug">{t.message}</span>
          <button type="button" onClick={() => dismiss(t.id)} className="rounded p-0.5 text-ink-muted hover:text-ink" aria-label="Dismiss notification">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function StatusMessage({ kind, children }: { kind: 'error' | 'success' | 'info'; children: React.ReactNode }) {
  return (
    <p
      role={kind === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-lg border px-3 py-2 text-sm',
        kind === 'error' && 'border-danger/25 bg-danger/10 text-danger',
        kind === 'success' && 'border-lime/25 bg-lime/10 text-lime',
        kind === 'info' && 'border-electric/25 bg-electric/10 text-electric-400',
      )}
    >
      {children}
    </p>
  );
}
