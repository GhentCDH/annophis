import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { validateEnv } from './validate-env';

const schema = z.object({ PORT: z.coerce.number().int().positive().default(3000), NAME: z.string() });

describe('validateEnv', () => {
  it('returns parsed and defaulted values', () => {
    expect(validateEnv(schema)({ NAME: 'storage' })).toEqual({ PORT: 3000, NAME: 'storage' });
    expect(validateEnv(schema)({ NAME: 'storage', PORT: '8080' }).PORT).toBe(8080);
  });

  it('throws a readable error listing every invalid variable', () => {
    expect(() => validateEnv(schema)({ PORT: 'abc' })).toThrowError(/Invalid environment configuration[\s\S]*PORT[\s\S]*NAME/);
  });
});
