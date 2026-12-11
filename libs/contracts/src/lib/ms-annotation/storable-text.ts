import type { z } from 'zod';

/** A high surrogate without a low one after it, or a low surrogate without a high one before it. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** PostgreSQL text and jsonb can't hold NUL characters or unpaired UTF-16 surrogates. */
export const isStorableText = (text: string): boolean => !text.includes('\u0000') && !LONE_SURROGATE.test(text);

/**
 * Adds an issue for every string (object keys included) anywhere in `value` that PostgreSQL can't store,
 * so such input is a 422 with its path instead of a database error.
 */
export const checkStorableText = (value: unknown, ctx: z.RefinementCtx, path: PropertyKey[] = []): void => {
  if (typeof value === 'string') {
    if (!isStorableText(value)) {
      ctx.addIssue({ code: 'custom', path, message: 'text contains a NUL character or an unpaired surrogate' });
    }
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => checkStorableText(item, ctx, [...path, index]));
  } else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (!isStorableText(key)) {
        ctx.addIssue({ code: 'custom', path: [...path, key], message: 'key contains a NUL character or an unpaired surrogate' });
      }
      checkStorableText(item, ctx, [...path, key]);
    }
  }
};
