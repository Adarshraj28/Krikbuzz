'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { MessageSquare, Send, ShieldCheck } from 'lucide-react';
import { apiFetch, ApiError, errorMessage } from '@/lib/api';
import { cn, formatTime } from '@/lib/format';
import type { ChatMessage } from '@/lib/types';
import { useAuthStore } from '@/stores/authStore';
import { useMatchStore } from '@/stores/matchStore';
import { toast } from '@/stores/toastStore';
import { Avatar, EmptyState, FormError, Spinner } from '@/components/ui';

const MAX_LEN = 280;

export function ChatPanel({ matchId }: { matchId: string }) {
  const token = useAuthStore((s) => s.token);
  const hydrated = useAuthStore((s) => s.hydrated);
  const user = useAuthStore((s) => s.user);
  const messages = useMatchStore((s) => s.chatMessages);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    if (!token) return;
    if (sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await apiFetch<{ message: ChatMessage }>(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
        method: 'POST',
        token,
        body: { text: clean },
      });
      setText('');
      // Show immediately; the socket broadcast dedupes by message id.
      useMatchStore.getState().applyEvent(matchId, { type: 'chat', matchId, message: res.message });
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        const message = 'Message blocked by moderation. Keep it respectful.';
        setError(message);
        toast.error(message);
      } else if (err instanceof ApiError && err.status === 429) {
        const message = 'Slow down — you can send 5 messages every 10 seconds.';
        setError(message);
        toast.error(message);
      } else if (err instanceof ApiError && err.status === 401) {
        setError('Your session expired. Log in again to chat.');
      } else {
        const message = errorMessage(err);
        setError(message);
        toast.error(message);
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="card flex flex-col overflow-hidden" aria-label="Fan chat">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <MessageSquare className="h-4 w-4 text-electric-400" /> Fan chat
        </h2>
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-ink-faint" title="Messages are checked by AI moderation">
          <ShieldCheck className="h-3.5 w-3.5 text-lime" /> AI moderated
        </span>
      </div>

      <div ref={listRef} className="flex max-h-[300px] min-h-[180px] flex-1 flex-col gap-3 overflow-y-auto px-4 py-3" aria-live="polite">
        {messages.length === 0 ? (
          <div className="my-auto">
            <EmptyState title="No messages yet" description="Be the first fan to react to the action." icon={<MessageSquare className="h-5 w-5" />} />
          </div>
        ) : (
          messages.map((m) => {
            const mine = user?.id === m.userId;
            return (
              <div key={m.id} className={cn('flex gap-2.5', mine && 'flex-row-reverse')}>
                <Avatar name={m.name} className="h-7 w-7 text-[10px]" />
                <div className={cn('max-w-[82%]', mine && 'text-right')}>
                  <div className={cn('flex items-baseline gap-2 text-[11px]', mine && 'flex-row-reverse')}>
                    <span className="font-semibold text-ink">{mine ? 'You' : m.name}</span>
                    <span className="tabular text-ink-faint">{formatTime(m.createdAt)}</span>
                  </div>
                  <p
                    className={cn(
                      'mt-1 inline-block break-words rounded-xl px-3 py-2 text-sm leading-relaxed',
                      mine ? 'bg-electric/20 text-ink' : 'bg-white/[0.05] text-ink',
                    )}
                  >
                    {m.text}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-white/[0.06] p-3">
        {!hydrated ? (
          <div className="skeleton h-10 w-full" />
        ) : !token ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-white/10 px-3 py-2.5">
            <p className="text-xs text-ink-muted">Log in to join the fan chat.</p>
            <Link href={`/login?next=${encodeURIComponent(`/matches/${matchId}`)}`} className="btn-primary btn-sm shrink-0">
              Log in
            </Link>
          </div>
        ) : (
          <form onSubmit={send}>
            <div className="flex gap-2">
              <label htmlFor="chat-input" className="sr-only">
                Chat message
              </label>
              <input
                id="chat-input"
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, MAX_LEN))}
                placeholder="Share your reaction…"
                className="input flex-1"
                maxLength={MAX_LEN}
                autoComplete="off"
                disabled={sending}
              />
              <button type="submit" className="btn-primary shrink-0 px-3.5" disabled={sending || text.trim().length === 0} aria-label="Send message">
                {sending ? <Spinner /> : <Send className="h-4 w-4" />}
              </button>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-ink-faint">
              <span>Max 5 messages per 10 seconds</span>
              <span className="tabular">{text.length}/{MAX_LEN}</span>
            </div>
            {error && (
              <div className="mt-2">
                <FormError message={error} />
              </div>
            )}
          </form>
        )}
      </div>
    </section>
  );
}
