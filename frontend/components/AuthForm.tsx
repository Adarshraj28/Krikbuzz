'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Lock, Mail, User as UserIcon } from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/api';
import type { AuthResponse } from '@/lib/types';
import { useAuthStore } from '@/stores/authStore';
import { toast } from '@/stores/toastStore';
import { FormError, Logo, Spinner } from '@/components/ui';

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get('next');
  const setSession = useAuthStore((s) => s.setSession);
  const token = useAuthStore((s) => s.token);
  const hydrated = useAuthStore((s) => s.hydrated);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';

  useEffect(() => {
    if (hydrated && token) router.replace(safeNext);
  }, [hydrated, token, router, safeNext]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'signup' && name.trim().length < 2) {
      setError('Enter your name (at least 2 characters).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < (mode === 'signup' ? 8 : 1)) {
      setError(mode === 'signup' ? 'Password must be at least 8 characters.' : 'Enter your password.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch<AuthResponse>(mode === 'signup' ? '/api/auth/signup' : '/api/auth/login', {
        method: 'POST',
        token: null,
        body: mode === 'signup' ? { name: name.trim(), email: email.trim(), password } : { email: email.trim(), password },
      });
      setSession(res);
      toast.success(mode === 'signup' ? `Welcome to Krikbuzz, ${res.user.name}!` : `Welcome back, ${res.user.name}!`);
      router.replace(safeNext);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6 flex justify-center">
        <Logo />
      </div>
      <div className="card-pad sm:p-6">
        <h1 className="text-xl font-bold tracking-tight text-ink">{mode === 'signup' ? 'Create your fan account' : 'Welcome back'}</h1>
        <p className="mt-1 text-sm text-ink-muted">
          {mode === 'signup' ? 'Predict overs, chat with fans and follow every ball live.' : 'Log in to predict, chat and track your rank.'}
        </p>

        <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
          {mode === 'signup' && (
            <div>
              <label htmlFor="name" className="label">
                Full name
              </label>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden="true" />
                <input id="name" name="name" type="text" className="input pl-9" placeholder="Cricket Fan" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={60} required />
              </div>
            </div>
          )}
          <div>
            <label htmlFor="email" className="label">
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden="true" />
              <input id="email" name="email" type="email" className="input pl-9" placeholder="fan@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            </div>
          </div>
          <div>
            <label htmlFor="password" className="label">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden="true" />
              <input
                id="password"
                name="password"
                type="password"
                className="input pl-9"
                placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                minLength={mode === 'signup' ? 8 : 1}
                required
              />
            </div>
          </div>

          <FormError message={error} />

          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy ? <Spinner /> : null}
            {mode === 'signup' ? 'Create account' : 'Log in'}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-ink-muted">
          {mode === 'signup' ? (
            <>
              Already have an account?{' '}
              <Link href="/login" className="font-semibold text-electric-400 hover:underline">
                Log in
              </Link>
            </>
          ) : (
            <>
              New to Krikbuzz?{' '}
              <Link href="/signup" className="font-semibold text-electric-400 hover:underline">
                Create an account
              </Link>
            </>
          )}
        </p>
      </div>
      <p className="mt-5 text-center text-xs text-ink-faint">
        <Link href="/" className="hover:text-ink-muted">
          ← Back to home
        </Link>
      </p>
    </div>
  );
}
