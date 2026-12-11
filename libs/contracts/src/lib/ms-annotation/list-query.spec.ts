import { describe, expect, it } from 'vitest';

import { listAnnotationsQuerySchema } from './list-query';

describe('listAnnotationsQuerySchema', () => {
  it('coerces query-string values and applies the default limit', () => {
    expect(listAnnotationsQuerySchema.parse({ project: 'https://p.example/1', schemaPrefix: 'true', limit: '20' })).toEqual({
      project: 'https://p.example/1',
      schemaPrefix: true,
      limit: 20,
    });
    expect(listAnnotationsQuerySchema.parse({}).limit).toBe(100);
  });

  it('caps the limit at 1000', () => {
    expect(listAnnotationsQuerySchema.safeParse({ limit: '1001' }).success).toBe(false);
  });
});
