/** Prisma CLI seed entry (`npx prisma db seed`). Logic lives in src/seed.ts. */
import { seedDatabase } from '../src/seed';
import { prisma } from '../src/config/prisma';

seedDatabase()
  .then(async () => {
    console.log('Seed complete');
    await prisma.$disconnect();
  })
  .catch(async (err) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
