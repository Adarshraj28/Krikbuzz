'use client';

import { create } from 'zustand';
import { apiFetch, setApiToken } from '@/lib/api';
import type { AuthResponse, User } from '@/lib/types';

const STORAGE_KEY = 'krikbuzz.session';

interface AuthState {
  token: string | null;
  user: User | null;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setSession: (session: AuthResponse) => void;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  token: null,
  user: null,
  hydrated: false,

  hydrate: async () => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { token?: string; user?: User };
        if (parsed.token && parsed.user) {
          setApiToken(parsed.token);
          set({ token: parsed.token, user: parsed.user });
        }
      }
    } catch {
      // ignore corrupt storage
    }
    set({ hydrated: true });
    const token = get().token;
    if (token) {
      try {
        const me = await apiFetch<{ user: User }>('/api/auth/me', { token });
        set({ user: me.user });
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ token, user: me.user }));
      } catch (err) {
        // Keep the stored session on network errors; clear only on auth failures.
        if ((err as { status?: number }).status === 401) {
          setApiToken(null);
          set({ token: null, user: null });
          window.localStorage.removeItem(STORAGE_KEY);
        }
      }
    }
  },

  setSession: (session) => {
    setApiToken(session.token);
    set({ token: session.token, user: session.user, hydrated: true });
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    }
  },

  logout: () => {
    setApiToken(null);
    set({ token: null, user: null });
    if (typeof window !== 'undefined') window.localStorage.removeItem(STORAGE_KEY);
  },

  refreshUser: async () => {
    const token = get().token;
    if (!token) return;
    try {
      const me = await apiFetch<{ user: User }>('/api/auth/me', { token });
      set({ user: me.user });
    } catch {
      // ignore
    }
  },
}));
