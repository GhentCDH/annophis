import { z } from 'zod';

/**
 * Body of POST /annotations:batch: create bodies, validated one by one by the service (a bad item fails that
 * item, not the request). The item-count limit is configuration (LIMIT_BATCH_ITEMS, 413).
 */
export const batchRequestSchema = z.strictObject({ items: z.array(z.unknown()).min(1) });
export type BatchRequest = z.output<typeof batchRequestSchema>;

/** One item's outcome: created, exists (D32 retry), or failed with the problem the single endpoint would give. */
export const batchItemResultSchema = z.strictObject({
  index: z.number().int().nonnegative(),
  status: z.enum(['created', 'exists', 'failed']),
  id: z.uuid().optional(),
  revision: z.number().int().positive().optional(),
  problem: z.looseObject({ type: z.string(), title: z.string(), status: z.number().int() }).optional(),
});
export type BatchItemResult = z.output<typeof batchItemResultSchema>;

export const batchResponseSchema = z.strictObject({ results: z.array(batchItemResultSchema) });
export type BatchResponse = z.output<typeof batchResponseSchema>;
