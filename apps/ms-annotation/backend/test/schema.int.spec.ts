import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, inject, it } from 'vitest';

/** apps/ms-annotation: where prisma/ lives. */
const serviceRoot = resolve(import.meta.dirname, '../..');

describe('prisma/schema.prisma', () => {
  it('matches the database built by the SQL migrations (run `nx run ms-annotation-backend:db-pull` after adding one)', () => {
    const introspected = execFileSync(
      'pnpm',
      ['exec', 'prisma', 'db', 'pull', '--print', '--config', 'prisma/prisma.config.ts'],
      { cwd: serviceRoot, env: { ...process.env, DATABASE_URL: inject('databaseUrl') }, encoding: 'utf8' },
    );
    const committed = readFileSync(resolve(serviceRoot, 'prisma/schema.prisma'), 'utf8');
    const normalize = (text: string) => text.replace(/\r\n/g, '\n').trim();
    expect(normalize(introspected)).toBe(normalize(committed));
  });
});
