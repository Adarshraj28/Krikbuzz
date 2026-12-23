import { env } from './config/env';
import { logger } from './config/logger';
import { prisma } from './config/prisma';
import { createApp, disconnectAll } from './app';
import { seedDatabase } from './seed';
import { simulatorWorker } from './simulator/worker';

async function main(): Promise<void> {
  await seedDatabase();
  const instance = await createApp();

  await new Promise<void>((resolve) => {
    instance.httpServer.listen(env.port, () => resolve());
  });
  logger.info({ port: env.port, env: env.nodeEnv }, `Krikbuzz Live backend listening on http://localhost:${env.port}`);

  if (env.simulatorAutostart) {
    simulatorWorker.start();
  }

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    simulatorWorker.stop();
    try {
      await instance.close();
      await disconnectAll();
      await prisma.$disconnect();
    } catch (err) {
      logger.warn({ err: (err as Error).message }, 'error during shutdown');
    }
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.error({ err: (err as Error).message, stack: (err as Error).stack }, 'fatal startup error');
  process.exit(1);
});
