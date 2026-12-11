import { defineConfig } from 'vitest/config';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../../node_modules/.vite/apps/ms-annotation/backend',
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    name: 'ms-annotation-backend',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    // *.int.spec.ts run against a throwaway Postgres: nx run ms-annotation-backend:integration
    exclude: ['**/*.int.spec.ts', '**/node_modules/**'],
    passWithNoTests: true,
    reporters: ['default'],
    coverage: {
      reportsDirectory: '../../../coverage/apps/ms-annotation/backend',
      provider: 'v8' as const,
    },
  },
}));
