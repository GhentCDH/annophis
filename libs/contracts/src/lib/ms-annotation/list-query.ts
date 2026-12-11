import { z } from 'zod';

import { type Annotation, supportedKinds } from './annotation';
import { AbsoluteUri } from '@annophis/domain-types';

import { statusCode } from './status-code';

/** Query string of GET /annotations. At least one of project/target/schema/origin is required (checked by the service). */
export const listAnnotationsQuerySchema = z.strictObject({
  project: AbsoluteUri.optional(),
  target: AbsoluteUri.optional(),
  schema: AbsoluteUri.optional(),
  schemaPrefix: z.stringbool().optional(),
  layer: AbsoluteUri.optional(),
  kind: z.enum(supportedKinds).optional(),
  status: statusCode.optional(),
  creator: AbsoluteUri.optional(),
  generator: AbsoluteUri.optional(),
  origin: AbsoluteUri.optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
  cursor: z.string().min(1).optional(),
});
export type ListAnnotationsQuery = z.output<typeof listAnnotationsQuerySchema>;

export type AnnotationPage = {
  items: Annotation[];
  /** Opaque; pass as `cursor` to get the next page. Null on the last page. */
  nextCursor: string | null;
};
