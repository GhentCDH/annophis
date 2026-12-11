import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

/** apps/ms-annotation: where prisma/ lives. */
const serviceRoot = resolve(import.meta.dirname, '../../..');
let container: StartedPostgreSqlContainer | undefined;

/** Starts one throwaway Postgres 18 for the whole integration run and applies the SQL migrations. */
export async function setup(project: TestProject): Promise<void> {
  container = await new PostgreSqlContainer('postgres:18-alpine').start();
  // Same layout as dev and production: the tables live in schema ms_annotation.
  const databaseUrl = `${container.getConnectionUri()}?schema=ms_annotation`;

  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy', '--config', 'prisma/prisma.config.ts'], {
    cwd: serviceRoot,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'inherit',
  });

  project.provide('databaseUrl', databaseUrl);
}

export async function teardown(): Promise<void> {
  await container?.stop();
}
