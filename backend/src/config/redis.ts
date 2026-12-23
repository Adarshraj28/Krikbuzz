import Redis from 'ioredis';
import { env, safeRedisUrl } from './env';
import { logger } from './logger';

/**
 * Shared Redis connection manager.
 * If Redis is not configured or unreachable, callers fall back to in-process behaviour
 * (single backend instance only). The mode is exposed as `redisMode`.
 */
class RedisManager {
  private pub: Redis | null = null;
  private sub: Redis | null = null;
  private ready = false;
  mode: 'redis' | 'memory' = 'memory';

  async init(): Promise<void> {
    if (this.ready && this.pub?.status === 'ready') return;
    if (!env.redisUrl) {
      logger.warn('REDIS_URL not set - using in-process bus and rate limiter (single instance only)');
      return;
    }
    try {
      this.pub = new Redis(env.redisUrl, {
        maxRetriesPerRequest: 1,
        connectTimeout: 2500,
        enableReadyCheck: true,
        lazyConnect: true,
        retryStrategy: (times) => (times > 3 ? null : Math.min(times * 200, 1000)),
      });
      this.sub = new Redis(env.redisUrl, {
        maxRetriesPerRequest: 1,
        connectTimeout: 2500,
        enableReadyCheck: true,
        lazyConnect: true,
        retryStrategy: (times) => (times > 3 ? null : Math.min(times * 200, 1000)),
      });
      this.pub.on('error', (err) => logger.warn({ err: err.message }, 'redis publisher error'));
      this.sub.on('error', (err) => logger.warn({ err: err.message }, 'redis subscriber error'));
      await Promise.all([this.pub.connect(), this.sub.connect()]);
      await this.pub.ping();
      this.ready = true;
      this.mode = 'redis';
      logger.info({ redis: safeRedisUrl() }, 'connected to Redis');
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'Redis unavailable - falling back to in-process mode');
      this.ready = false;
      this.mode = 'memory';
      try {
        this.pub?.disconnect();
        this.sub?.disconnect();
      } catch {}
      this.pub = null;
      this.sub = null;
    }
  }

  get isReady(): boolean {
    return this.ready && !!this.pub && this.pub.status === 'ready';
  }

  getPublisher(): Redis {
    if (!this.pub) throw new Error('Redis not available');
    return this.pub;
  }

  getSubscriber(): Redis {
    if (!this.sub) throw new Error('Redis not available');
    return this.sub;
  }

  async close(): Promise<void> {
    this.ready = false;
    try {
      this.pub?.disconnect();
      this.sub?.disconnect();
    } catch {}
    this.pub = null;
    this.sub = null;
    this.mode = 'memory';
  }
}

export const redisManager = new RedisManager();
