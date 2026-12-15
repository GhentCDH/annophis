import { defineConfig } from 'vitest/config';

// Integration tests against a throwaway Postgres (Testcontainers): nx run ms-annotation-backend:integration
export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/apps/ms-annotation/backend-integration',
  resolve: { tsconfigPaths: true },
  test: {
    name: 'ms-annotation-integration',
    environment: 'node',
    include: ['test/**/*.int.spec.ts'],
    globalSetup: ['test/setup/global-setup.ts'],
    setupFiles: ['test/setup/test-env.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
