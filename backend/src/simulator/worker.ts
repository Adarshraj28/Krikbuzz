import { randomUUID } from 'node:crypto';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { generateDelivery } from './generator';
import { processDelivery, resetMatchCycle } from './service';

const LEASE_MS = 6000;
const LOCK_NAME = 'demo-simulator';

/**
 * Continuous demo match simulator.
 *
 * - Runs a loop every SIMULATOR_INTERVAL_MS (<= 3000 ms) and generates one delivery per tick.
 * - Uses a database lease (SimulatorLock) so only one backend instance simulates at a time.
 * - Persists through processDelivery; never needs connected clients.
 * - When a match finishes it automatically starts a fresh cycle (keeping seq monotonic).
 */
export class SimulatorWorker {
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  private leader = false;
  private lastTickAt: Date | null = null;
  private lastBallSeq: number | null = null;
  private lastError: string | null = null;
  private readonly ownerId = randomUUID();
  private readonly matchId: string;

  constructor(matchId: string = env.demoMatchId) {
    this.matchId = matchId;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, env.simulatorIntervalMs);
    // Do not block process exit because of the interval.
    this.timer.unref?.();
    void this.tick();
    logger.info({ intervalMs: env.simulatorIntervalMs, ownerId: this.ownerId }, 'simulator worker started');
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    logger.info('simulator worker stopped');
  }

  private async acquireOrRenewLease(): Promise<boolean> {
    const now = new Date();
    const expiresAt = new Date(Date.now() + LEASE_MS);
    try {
      const rows = await prisma.$queryRaw<Array<{ name: string }>>`
        INSERT INTO "SimulatorLock" ("name", "ownerId", "expiresAt", "updatedAt")
        VALUES (${LOCK_NAME}, ${this.ownerId}, ${expiresAt}, ${now})
        ON CONFLICT ("name") DO UPDATE
          SET "ownerId" = EXCLUDED."ownerId",
              "expiresAt" = EXCLUDED."expiresAt",
              "updatedAt" = EXCLUDED."updatedAt"
          WHERE "SimulatorLock"."ownerId" = EXCLUDED."ownerId"
             OR "SimulatorLock"."expiresAt" < ${now}
        RETURNING "name"`;
      this.leader = rows.length > 0;
    } catch (err) {
      this.leader = false;
      this.lastError = (err as Error).message;
    }
    return this.leader;
  }

  /** One simulator step. Exposed for tests. */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const isLeader = await this.acquireOrRenewLease();
      if (!isLeader) return;

      const match = await prisma.match.findUnique({ where: { id: this.matchId } });
      if (!match) return;

      if (match.status === 'COMPLETED') {
        await resetMatchCycle(this.matchId);
        return;
      }
      if (match.status !== 'LIVE' || !match.simulatorRunning) return;

      const delivery = generateDelivery();
      const result = await processDelivery(this.matchId, delivery);
      this.lastTickAt = new Date();
      this.lastBallSeq = result.ball.seq;
      this.lastError = null;
    } catch (err) {
      this.lastError = (err as Error).message;
      logger.warn({ err: this.lastError }, 'simulator tick failed');
    } finally {
      this.ticking = false;
    }
  }

  status() {
    return {
      running: !!this.timer,
      leader: this.leader,
      ownerId: this.ownerId,
      matchId: this.matchId,
      intervalMs: env.simulatorIntervalMs,
      lastTickAt: this.lastTickAt,
      lastBallSeq: this.lastBallSeq,
      lastError: this.lastError,
    };
  }
}

export const simulatorWorker = new SimulatorWorker();
