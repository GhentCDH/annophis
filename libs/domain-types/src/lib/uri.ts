import { z } from 'zod';

/** A scheme followed by a non-empty rest: covers https:// URLs and urn: identifiers. */
const ABSOLUTE_URI = /^[a-z][a-z0-9+.-]*:\S+$/i;

export const AbsoluteUri = z.string().max(2048).regex(ABSOLUTE_URI, 'must be an absolute URI (https://… or urn:…)');
export type AbsoluteUri = z.infer<typeof AbsoluteUri>;
