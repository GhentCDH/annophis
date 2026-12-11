import { Problems } from './problems';

export const toEtag = (revision: number): string => `"${revision}"`;

/**
 * Reads the revision from an If-Match header. Returns null for a weak ETag (W/"3"):
 * If-Match uses strong comparison, so a weak ETag never matches (RFC 9110).
 */
export const parseIfMatch = (header: string | undefined): number | null => {
  const value = header?.trim();
  if (!value) throw Problems.preconditionRequired();
  if (value.startsWith('W/')) return null;
  const match = /^"(\d+)"$/.exec(value);
  if (!match) throw Problems.invalidIfMatch();
  return Number(match[1]);
};
