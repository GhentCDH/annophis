import { z } from 'zod';

/** A scheme followed by a non-empty rest: covers https:// URLs and urn: identifiers. */
const ABSOLUTE_URI = /^[a-z][a-z0-9+.-]*:\S+$/i;
/** A high surrogate without a low one after it, or a low surrogate without a high one before it. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export const AbsoluteUri = z
  .string()
  .max(2048)
  .regex(ABSOLUTE_URI, 'must be an absolute URI (https://… or urn:…)')
  // PostgreSQL text can't hold NUL characters or unpaired surrogates
  .refine((uri) => !uri.includes('\u0000') && !LONE_SURROGATE.test(uri), 'must not contain NUL characters or broken Unicode');
export type AbsoluteUri = z.infer<typeof AbsoluteUri>;
