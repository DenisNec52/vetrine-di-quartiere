import { defineConfig } from 'vitest/config';

// I test non leggono .env e non toccano Atlas: MongoDB in memoria (tests/global-setup.ts) e segreti fittizi.
export default defineConfig({
  test: {
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-secret-only-for-vitest-0123456789abcdef',
      ALLOWED_ORIGINS: 'http://localhost:5173',
      LOGIN_RATE_LIMIT_MAX: '30',
      ORDER_RATE_LIMIT_MAX: '1000',
      JAIL_MAX_STRIKES: '100000',
      MONGODB_DB_NAME: 'vetrine_test',
    },
    globalSetup: ['./tests/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 120000,
  },
});
