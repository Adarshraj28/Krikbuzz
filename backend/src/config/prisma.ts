import { PrismaClient } from '@prisma/client';
import { env } from './env';

const globalForPrisma = globalThis as unknown as { __krikbuzzPrisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.__krikbuzzPrisma ??
  new PrismaClient({
    log: env.isTest ? [] : ['warn', 'error'],
  });

if (!env.isTest) globalForPrisma.__krikbuzzPrisma = prisma;
