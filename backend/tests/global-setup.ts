import { execSync } from 'node:child_process';
import path from 'node:path';

export default function globalSetup(): void {
  const cwd = path.resolve(__dirname, '..');
  const databaseUrl = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:5432/krikbuzz_test?schema=public';
  execSync('npx prisma db push --force-reset --skip-generate', {
    cwd,
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
}
