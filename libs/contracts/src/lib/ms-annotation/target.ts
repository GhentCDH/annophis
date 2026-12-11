import { z } from 'zod';

import { AbsoluteUri } from '@annophis/domain-types';

/** Any W3C (or custom) selector: storage only requires a string `type` and keeps the rest (D21). */
export const selectorSchema = z.looseObject({ type: z.string().min(1) });

export const targetSchema = z.strictObject({
  /** Normalized by the client: what the selectors apply to. */
  source: AbsoluteUri,
  /** Optional, unversioned identity of the text (O12). */
  documentUri: AbsoluteUri.optional(),
  /** Absent = the whole resource. Several = alternative descriptions of the same segment. */
  selectors: z.array(selectorSchema).min(1).optional(),
  /** Optional, supplied by the client (D21). */
  coveredText: z.string().optional(),
});

export type Target = z.output<typeof targetSchema>;
