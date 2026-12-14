import { z } from 'zod';

export const Uuid = z.uuid();

/** `?limit=&offset=` on list endpoints. */
export const PageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(1000).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});
export type PageQuery = z.infer<typeof PageQuery>;

/** A page of a list endpoint: `items` plus the `total` count without limit/offset. */
export const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), total: z.number().int().nonnegative() });
