import { describe, expect, it } from 'vitest';

import { batchRequestSchema, batchResponseSchema } from './batch';

describe('batchRequestSchema', () => {
  it('needs at least one item and leaves item validation to the service', () => {
    expect(batchRequestSchema.safeParse({ items: [] }).success).toBe(false);
    expect(batchRequestSchema.safeParse({}).success).toBe(false);
    expect(batchRequestSchema.safeParse({ items: [{}] }).success).toBe(true);
  });
});

describe('batchResponseSchema', () => {
  it('describes one result per item', () => {
    const response = {
      results: [
        { index: 0, status: 'created', id: '0199b0a0-0000-7000-8000-000000000001', revision: 1 },
        { index: 1, status: 'failed', problem: { type: 'urn:annophis:problem:validation-failed', title: 'Validation failed', status: 422, errors: [] } },
      ],
    };
    expect(batchResponseSchema.parse(response)).toEqual(response);
    expect(batchResponseSchema.safeParse({ results: [{ index: 0, status: 'done' }] }).success).toBe(false);
  });
});
