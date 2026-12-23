import { logger } from '../config/logger';

/**
 * Small in-process background queue for AI jobs (commentary, summary refinement).
 * Jobs run after the HTTP/WebSocket response so AI never blocks live ball delivery.
 */
type Job = { name: string; run: () => Promise<void> };

const CONCURRENCY = 2;
const queue: Job[] = [];
let active = 0;
let processed = 0;
let failed = 0;

function pump(): void {
  while (active < CONCURRENCY && queue.length > 0) {
    const job = queue.shift()!;
    active += 1;
    job
      .run()
      .catch((err) => {
        failed += 1;
        logger.warn({ job: job.name, err: (err as Error).message }, 'AI job failed');
      })
      .finally(() => {
        processed += 1;
        active -= 1;
        pump();
      });
  }
}

export function enqueueAiJob(name: string, run: () => Promise<void>): void {
  queue.push({ name, run });
  pump();
}

export function aiQueueStats(): { pending: number; active: number; processed: number; failed: number } {
  return { pending: queue.length, active, processed, failed };
}

export async function drainAiQueue(timeoutMs = 8000): Promise<void> {
  const started = Date.now();
  while ((queue.length > 0 || active > 0) && Date.now() - started < timeoutMs) {
    await new Promise((r) => setTimeout(r, 50));
  }
}
