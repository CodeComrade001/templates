import { defineConfig } from 'vitest/config';

// Runs tests that need real services (see docker-compose.yml). Opt-in: `npm run test:integration`.
export default defineConfig({
  test: { include: ['tests/**/*.integration.test.ts'], testTimeout: 30_000, hookTimeout: 30_000 },
});
