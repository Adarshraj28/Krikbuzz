/**
 * Starts project-local PostgreSQL (embedded-postgres) and Redis (tools/redis)
 * for development and tests. Not used in production; production uses managed
 * PostgreSQL and Redis via DATABASE_URL and REDIS_URL.
 *
 *   node scripts/local-services.mjs
 */
import EmbeddedPostgres from 'embedded-postgres';
import { Client } from 'pg';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'tools', 'pgdata');
const redisBin = path.join(root, 'tools', 'redis', 'redis-server.exe');
const DATABASES = ['krikbuzz', 'krikbuzz_test'];

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'postgres',
  password: 'postgres',
  port: 5432,
  persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

let redisProc = null;
let stopping = false;

async function ensureDatabases() {
  const client = new Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:5432/postgres' });
  await client.connect();
  for (const name of DATABASES) {
    const res = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (res.rowCount === 0) {
      await client.query(`CREATE DATABASE "${name}"`);
      console.log(`[pg] created database ${name}`);
    }
  }
  await client.end();
}

async function main() {
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true });
  if (!fs.existsSync(path.join(dataDir, 'PG_VERSION'))) {
    console.log('[pg] initialising cluster...');
    await pg.initialise();
  }
  await pg.start();
  await ensureDatabases();
  console.log('[pg] ready on 127.0.0.1:5432 (user postgres, password postgres; dbs: krikbuzz, krikbuzz_test)');

  if (fs.existsSync(redisBin)) {
    redisProc = spawn(redisBin, ['--port', '6379', '--save', '', '--appendonly', 'no'], {
      cwd: path.dirname(redisBin),
      stdio: 'ignore',
    });
    redisProc.on('error', (err) => console.error('[redis] failed to start:', err.message));
    console.log('[redis] ready on 127.0.0.1:6379');
  } else {
    console.warn('[redis] binary not found at tools/redis/redis-server.exe - backend will use in-process fallback');
  }

  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    try {
      if (redisProc) redisProc.kill();
    } catch {}
    try {
      await pg.stop();
    } catch {}
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
