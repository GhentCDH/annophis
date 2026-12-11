import { describe, expect, it } from 'vitest';

import { envSchema } from './env.schema';

describe('envSchema', () => {
  it('fills in defaults', () => {
    expect(envSchema.parse({})).toEqual({
      NODE_ENV: 'development',
      HOST: '0.0.0.0',
      BACKEND_PORT: 3000,
      SERVICE_NAME: 'ms-annotation',
    });
  });

  it('rejects a non-numeric port', () => {
    expect(envSchema.safeParse({ BACKEND_PORT: 'eighty' }).success).toBe(false);
  });
});
