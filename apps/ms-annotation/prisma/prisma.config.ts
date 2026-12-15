import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'schema.prisma',
  migrations: { path: 'migrations' },
  datasource: {
    // `prisma generate` doesn't connect, so a placeholder is fine there (CI, Docker build).
    // The other commands get the real URL from apps/ms-annotation/.env (the Nx targets'
    // envFile), the container environment, or the integration-test setup.
    url: process.env['DATABASE_URL'] ?? 'postgresql://placeholder@localhost:5432/placeholder',
  },
});
