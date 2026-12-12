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

  it('accepts ref (a uuid) and refTarget (an absolute URI)', () => {
    expect(listAnnotationsQuerySchema.safeParse({ ref: 'x' }).success).toBe(false);
    expect(listAnnotationsQuerySchema.safeParse({ refTarget: 'x' }).success).toBe(false);
    expect(
      listAnnotationsQuerySchema.parse({ ref: '0199b0a0-0000-7000-8000-00000000000a', refTarget: 'https://t.example/1', kind: 'chain' }),
    ).toMatchObject({ ref: '0199b0a0-0000-7000-8000-00000000000a', refTarget: 'https://t.example/1', kind: 'chain' });
  });
});
