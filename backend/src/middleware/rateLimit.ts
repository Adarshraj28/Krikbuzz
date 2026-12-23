import { redisManager } from '../config/redis';

export interface RateResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

interface MemoryEntry {
  count: number;
  resetAt: number;
}

/**
 * Fixed-window rate limiter. Uses Redis when available so limits hold across
 * multiple backend instances; falls back to an in-process map otherwise.
 */
class RateLimiter {
  private memory = new Map<string, MemoryEntry>();

  async consume(key: string, limit: number, windowMs: number): Promise<RateResult> {
    if (redisManager.mode === 'redis' && redisManager.isReady) {
      try {
        const redisKey = `krikbuzz:rl:${key}`;
        const script = `
          local c = redis.call('INCR', KEYS[1])
          if c == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
          local ttl = redis.call('PTTL', KEYS[1])
          return {c, ttl}
        `;
        const [count, ttl] = (await redisManager.getPublisher().eval(script, 1, redisKey, String(windowMs))) as [number, number];
        return {
          allowed: count <= limit,
          remaining: Math.max(0, limit - count),
          retryAfterMs: count <= limit ? 0 : Math.max(0, ttl),
        };
      } catch {
        // fall through to in-memory
      }
    }
    return this.consumeMemory(key, limit, windowMs);
  }

  private consumeMemory(key: string, limit: number, windowMs: number): RateResult {
    const now = Date.now();
    const existing = this.memory.get(key);
    if (!existing || existing.resetAt <= now) {
      this.memory.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, remaining: limit - 1, retryAfterMs: 0 };
    }
    existing.count += 1;
    const allowed = existing.count <= limit;
    return {
      allowed,
      remaining: Math.max(0, limit - existing.count),
      retryAfterMs: allowed ? 0 : Math.max(0, existing.resetAt - now),
    };
  }

  reset(): void {
    this.memory.clear();
  }
}

export const rateLimiter = new RateLimiter();
