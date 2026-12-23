import dotenv from 'dotenv';
import path from 'node:path';

// backend/.env regardless of whether we run from src/ (tsx) or dist/ (node)
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function int(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isTest: process.env.NODE_ENV === 'test',
  port: int(process.env.PORT, 4000),
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:3000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  databaseUrl: process.env.DATABASE_URL ?? '',
  redisUrl: (process.env.REDIS_URL ?? '').trim(),
  jwtSecret: process.env.JWT_SECRET ?? 'krikbuzz-dev-secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  adminEmail: (process.env.ADMIN_EMAIL ?? 'admin@krikbuzz.local').toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD ?? 'admin12345',
  simulatorAutostart: (process.env.SIMULATOR_AUTOSTART ?? 'true') !== 'false',
  simulatorIntervalMs: Math.min(int(process.env.SIMULATOR_INTERVAL_MS, 2500), 3000),
  ai: {
    provider: (process.env.AI_PROVIDER ?? '').toLowerCase(),
    groqApiKey: process.env.GROQ_API_KEY ?? '',
    groqModel: process.env.GROQ_MODEL ?? 'llama-3.1-8b-instant',
    geminiApiKey: process.env.GEMINI_API_KEY ?? '',
    geminiModel: process.env.GEMINI_MODEL ?? 'gemini-2.0-flash',
    timeoutMs: int(process.env.AI_TIMEOUT_MS, 4000),
  },
  demoMatchId: 'demo',
  demoMatchName: 'Mumbai Titans vs Chennai Chargers',
  demoTteamA: 'Mumbai Titans',
  demoTeamB: 'Chennai Chargers',
  demoOvers: 20,
};

export function safeRedisUrl(): string {
  if (!env.redisUrl) return '';
  try {
    const u = new URL(env.redisUrl);
    return `${u.protocol}//${u.hostname}:${u.port || '6379'}`;
  } catch {
    return 'invalid';
  }
}

export { trimSlash };
