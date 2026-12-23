'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Bot, Send, Sparkles } from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/api';
import { cn } from '@/lib/format';
import { FormError, Spinner } from '@/components/ui';

const SUGGESTIONS = [
  'Who is the top scorer?',
  'What is the current run rate?',
  'How many wickets have fallen?',
  'Who has taken the most wickets?',
  'How many runs are needed to win?',
  'Who is batting?',
];

const REFUSAL = 'The match data does not contain the answer to that question.';

interface Answer {
  question: string;
  answer: string;
  source: string;
}

export function AskPanel({ matchId }: { matchId: string }) {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<Answer[]>([]);

  const ask = async (q: string) => {
    const text = q.trim();
    if (text.length < 2) {
      setError('Type a question about this match.');
      return;
    }
    setAsking(true);
    setError(null);
    try {
      const res = await apiFetch<{ answer: string; source: string }>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
        method: 'POST',
        body: { question: text },
      });
      setHistory((prev) => [{ question: text, answer: res.answer, source: res.source }, ...prev].slice(0, 6));
      setQuestion('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAsking(false);
    }
  };

  return (
    <section className="card-pad" aria-label="Ask the Match AI">
      <div className="mb-1 flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-electric/15 text-electric-400">
          <Bot className="h-4 w-4" />
        </span>
        <h2 className="text-sm font-semibold text-ink">Ask the Match</h2>
      </div>
      <p className="mb-3 text-xs text-ink-muted">Answers come from verified match statistics stored in the database — never invented.</p>

      <div className="mb-3 flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => void ask(s)}
            disabled={asking}
            className="rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-ink-muted transition-colors hover:border-electric/40 hover:text-ink disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
        className="flex gap-2"
      >
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-input"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={300}
          placeholder="Ask about runs, wickets, run rate…"
          className="input flex-1"
          autoComplete="off"
        />
        <button type="submit" disabled={asking} className="btn-primary shrink-0 px-3.5" aria-label="Ask the Match">
          {asking ? <Spinner /> : <Send className="h-4 w-4" />}
        </button>
      </form>

      {error && (
        <div className="mt-3">
          <FormError message={error} />
        </div>
      )}

      {history.length > 0 && (
        <ul className="mt-4 space-y-2.5 border-t border-white/[0.06] pt-3">
          {history.map((item, i) => {
            const refused = item.answer === REFUSAL || /does not contain/i.test(item.answer);
            return (
              <motion.li key={`${item.question}-${i}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
                <p className="text-xs font-semibold text-ink-muted">{item.question}</p>
                <div className={cn('mt-1 rounded-lg border px-3 py-2.5', refused ? 'border-white/[0.06] bg-white/[0.02]' : 'border-electric/20 bg-electric/[0.06]')}>
                  <p className={cn('text-sm leading-relaxed', refused ? 'text-ink-muted' : 'text-ink')}>{item.answer}</p>
                  {!refused && (
                    <p className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-ink-faint">
                      <Sparkles className="h-3 w-3 text-lime" />
                      {item.source === 'ai' ? 'AI phrasing · verified facts' : 'Verified match data'}
                    </p>
                  )}
                </div>
              </motion.li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
