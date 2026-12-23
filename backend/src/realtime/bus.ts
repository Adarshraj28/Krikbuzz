import { EventEmitter } from 'node:events';
import { redisManager } from '../config/redis';
import { logger } from '../config/logger';

/**
 * Realtime event bus.
 *
 * With Redis: events are published to `krikbuzz:events:<matchId>` and every backend
 * instance receives them through a single pattern subscription. This lets Socket.IO
 * clients connected to different instances see the same live stream.
 *
 * Without Redis: an in-process EventEmitter is used (works for a single instance only).
 */
export interface BusEvent {
  type: string;
  matchId: string;
  seq?: number;
  [key: string]: unknown;
}

type Handler = (event: BusEvent) => void;

const CHANNEL_PREFIX = 'krikbuzz:events:';

class EventBus {
  private emitter = new EventEmitter();
  private subscribed = false;

  constructor() {
    this.emitter.setMaxListeners(0);
  }

  async init(): Promise<void> {
    if (this.subscribed) return;
    this.subscribed = true;
    if (redisManager.mode === 'redis' && redisManager.isReady) {
      const sub = redisManager.getSubscriber();
      await sub.psubscribe(`${CHANNEL_PREFIX}*`);
      sub.on('pmessage', (_pattern, _channel, message) => {
        try {
          const event = JSON.parse(message) as BusEvent;
          this.dispatch(event);
        } catch (err) {
          logger.warn({ err: (err as Error).message }, 'failed to parse bus message');
        }
      });
    }
  }

  private dispatch(event: BusEvent): void {
    this.emitter.emit('event', event);
    this.emitter.emit(`match:${event.matchId}`, event);
  }

  /** Publish to all instances (including this one). */
  async publish(matchId: string, event: Omit<BusEvent, 'matchId'> & { matchId?: string }): Promise<void> {
    const payload: BusEvent = { ...event, matchId } as BusEvent;
    if (redisManager.mode === 'redis' && redisManager.isReady) {
      try {
        await redisManager.getPublisher().publish(`${CHANNEL_PREFIX}${matchId}`, JSON.stringify(payload));
        return;
      } catch (err) {
        logger.warn({ err: (err as Error).message }, 'redis publish failed - dispatching locally');
      }
    }
    this.dispatch(payload);
  }

  onMatch(matchId: string, handler: Handler): () => void {
    const key = `match:${matchId}`;
    this.emitter.on(key, handler);
    return () => this.emitter.off(key, handler);
  }

  removeAll(): void {
    this.emitter.removeAllListeners();
  }
}

export const bus = new EventBus();
