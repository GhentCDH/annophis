import { defineConfig } from 'vitest/config';

// Relations load check (design §8) against a throwaway, seeded Postgres: nx run ms-annotation-backend:load-check
export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/apps/ms-annotation/backend-load',
  resolve: { tsconfigPaths: true },
  test: {
    name: 'ms-annotation-load',
    environment: 'node',
    include: ['test/load/**/*.load.spec.ts'],
    globalSetup: ['test/setup/global-setup.ts'],
    setupFiles: ['test/setup/test-env.ts'],
    fileParallelism: false,
    testTimeout: 300_000,
    hookTimeout: 300_000,
  },
});
