import { describe, expect, it } from 'vitest';

import { envSchema } from './env.schema';

describe('envSchema', () => {
  it('fills in defaults', () => {
    expect(envSchema.parse({ DATABASE_URL: 'postgresql://u:p@h:5432/db', INTERNAL_JWT_SECRET: 's' })).toEqual({
      NODE_ENV: 'development',
      HOST: '0.0.0.0',
      BACKEND_PORT: 3000,
      SERVICE_NAME: 'ms-annotation',
      DATABASE_URL: 'postgresql://u:p@h:5432/db',
      SERVICE_AUTH: 'on',
      INTERNAL_JWT_SECRET: 's',
      USER_URI_BASE: 'https://id.annophis.example/users/',
      SERVICE_CALLER_URI: 'urn:annophis:service:unknown',
      DEFAULT_USER_URI: 'urn:annophis:user:anonymous',
      LIMIT_BATCH_ITEMS: 1000,
      LIMIT_BODY_BYTES: 65536,
      LIMIT_TARGETS: 100,
      LIMIT_SELECTORS_PER_TARGET: 50,
      LIMIT_SELECTOR_BYTES: 65536,
      LIMIT_REFS: 1000,
      MAX_REQUEST_BYTES: '10mb',
    });
  });

  it('rejects a limit of zero', () => {
    expect(envSchema.safeParse({ DATABASE_URL: 'postgresql://u:p@h/db', INTERNAL_JWT_SECRET: 's', LIMIT_TARGETS: '0' }).success).toBe(false);
  });

  it('rejects a non-numeric port', () => {
    expect(envSchema.safeParse({ BACKEND_PORT: 'eighty', DATABASE_URL: 'postgresql://u:p@h/db', INTERNAL_JWT_SECRET: 's' }).success).toBe(false);
  });

  it('requires a postgres DATABASE_URL', () => {
    expect(envSchema.safeParse({}).success).toBe(false);
    expect(envSchema.safeParse({ DATABASE_URL: 'mysql://x', INTERNAL_JWT_SECRET: 's' }).success).toBe(false);
    expect(envSchema.parse({ DATABASE_URL: 'postgresql://u:p@h:5432/db', INTERNAL_JWT_SECRET: 's' }).DATABASE_URL).toBe('postgresql://u:p@h:5432/db');
  });

  it('reads the caller settings, with auth on by default', () => {
    const env = envSchema.parse({ DATABASE_URL: 'postgresql://u:p@h/db', INTERNAL_JWT_SECRET: 's' });
    expect(env).toMatchObject({
      SERVICE_AUTH: 'on',
      USER_URI_BASE: 'https://id.annophis.example/users/',
      SERVICE_CALLER_URI: 'urn:annophis:service:unknown',
      DEFAULT_USER_URI: 'urn:annophis:user:anonymous',
    });
  });

  it('requires INTERNAL_JWT_SECRET unless auth is off', () => {
    expect(envSchema.safeParse({ DATABASE_URL: 'postgresql://u:p@h/db' }).success).toBe(false);
    expect(envSchema.safeParse({ DATABASE_URL: 'postgresql://u:p@h/db', SERVICE_AUTH: 'off' }).success).toBe(true);
  });
});
