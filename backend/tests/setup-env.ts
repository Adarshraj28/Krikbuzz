/**
 * Test environment - loaded before any application module.
 * Tests run against the dedicated `krikbuzz_test` database and local Redis.
 */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:5432/krikbuzz_test?schema=public';
process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379';
process.env.JWT_SECRET = 'krikbuzz-test-secret';
process.env.JWT_EXPIRES_IN = '1h';
process.env.CORS_ORIGINS = 'http://localhost:3000';
process.env.ADMIN_EMAIL = 'admin@krikbuzz.local';
process.env.ADMIN_PASSWORD = 'admin12345';
process.env.SIMULATOR_AUTOSTART = 'false';
process.env.AI_PROVIDER = 'none';
process.env.GROQ_API_KEY = '';
process.env.GEMINI_API_KEY = '';
process.env.AI_TIMEOUT_MS = '1500';
