import bcrypt from 'bcryptjs';
import { prisma } from './config/prisma';
import { env } from './config/env';
import { defaultEngineState } from './cricket/scorecard';
import type { Prisma } from '@prisma/client';

/** Idempotent boot seed: demo match, admin account and sample listings. */
export async function seedDatabase(): Promise<void> {
  // --- Admin account ---
  const existingAdmin = await prisma.user.findUnique({ where: { email: env.adminEmail } });
  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash(env.adminPassword, 10);
    await prisma.user.create({
      data: { name: 'Krikbuzz Admin', email: env.adminEmail, passwordHash, role: 'ADMIN' },
    });
  }

  // --- Demo match (persistent; do not overwrite progress) ---
  const demo = await prisma.match.findUnique({ where: { id: env.demoMatchId } });
  if (!demo) {
    await prisma.match.create({
      data: {
        id: env.demoMatchId,
        name: env.demoMatchName,
        teamA: env.demoTteamA,
        teamB: env.demoTeamB,
        status: 'LIVE',
        currentInnings: 1,
        totalRuns: 0,
        wickets: 0,
        legalBalls: 0,
        oversPerInnings: env.demoOvers,
        maxWickets: 10,
        simulatorRunning: true,
        engineState: defaultEngineState() as unknown as Prisma.InputJsonValue,
      },
    });
  }

  // --- Listing content for landing/dashboard (created once) ---
  const upcoming = [
    {
      id: 'upcoming-ind-vs-aus',
      name: 'Bengaluru Blasters vs Delhi Dynamos',
      teamA: 'Bengaluru Blasters',
      teamB: 'Delhi Dynamos',
      startsInHours: 26,
    },
    {
      id: 'upcoming-raj-vs-punjab',
      name: 'Jaipur Jaguars vs Punjab Panthers',
      teamA: 'Jaipur Jaguars',
      teamB: 'Punjab Panthers',
      startsInHours: 50,
    },
  ];
  for (const m of upcoming) {
    const exists = await prisma.match.findUnique({ where: { id: m.id } });
    if (!exists) {
      const when = new Date(Date.now() + m.startsInHours * 3600 * 1000);
      await prisma.match.create({
        data: {
          id: m.id,
          name: m.name,
          teamA: m.teamA,
          teamB: m.teamB,
          status: 'UPCOMING',
          oversPerInnings: 20,
          createdAt: when,
        },
      });
    }
  }

  const completed = [
    {
      id: 'recent-kol-vs-hyd',
      name: 'Kolkata Kings vs Hyderabad Hawks',
      teamA: 'Kolkata Kings',
      teamB: 'Hyderabad Hawks',
      firstInningsRuns: 170,
      totalRuns: 174,
      wickets: 5,
      legalBalls: 118,
      resultText: 'Hyderabad Hawks won by 5 wickets',
    },
    {
      id: 'recent-goa-vs-kerala',
      name: 'Goa Gladiators vs Kerala Cobras',
      teamA: 'Goa Gladiators',
      teamB: 'Kerala Cobras',
      firstInningsRuns: 156,
      totalRuns: 142,
      wickets: 10,
      legalBalls: 116,
      resultText: 'Goa Gladiators won by 14 runs',
    },
  ];
  for (const m of completed) {
    const exists = await prisma.match.findUnique({ where: { id: m.id } });
    if (!exists) {
      await prisma.match.create({
        data: {
          id: m.id,
          name: m.name,
          teamA: m.teamA,
          teamB: m.teamB,
          status: 'COMPLETED',
          currentInnings: 2,
          totalRuns: m.totalRuns,
          wickets: m.wickets,
          legalBalls: m.legalBalls,
          firstInningsRuns: m.firstInningsRuns,
          target: m.firstInningsRuns + 1,
          resultText: m.resultText,
          oversPerInnings: 20,
          createdAt: new Date(Date.now() - 36 * 3600 * 1000),
        },
      });
    }
  }
}

if (require.main === module) {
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
}
