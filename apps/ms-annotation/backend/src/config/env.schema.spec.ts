import { describe, expect, it } from 'vitest';

import { envSchema } from './env.schema';

describe('envSchema', () => {
  it('fills in defaults', () => {
    expect(envSchema.parse({ DATABASE_URL: 'postgresql://u:p@h:5432/db' })).toEqual({
      NODE_ENV: 'development',
      HOST: '0.0.0.0',
      BACKEND_PORT: 3000,
      SERVICE_NAME: 'ms-annotation',
      DATABASE_URL: 'postgresql://u:p@h:5432/db',
    });
  });

  it('rejects a non-numeric port', () => {
    expect(envSchema.safeParse({ BACKEND_PORT: 'eighty', DATABASE_URL: 'postgresql://u:p@h/db' }).success).toBe(false);
  });

  it('requires a postgres DATABASE_URL', () => {
    expect(envSchema.safeParse({}).success).toBe(false);
    expect(envSchema.safeParse({ DATABASE_URL: 'mysql://x' }).success).toBe(false);
    expect(envSchema.parse({ DATABASE_URL: 'postgresql://u:p@h:5432/db' }).DATABASE_URL).toBe('postgresql://u:p@h:5432/db');
  });
});
