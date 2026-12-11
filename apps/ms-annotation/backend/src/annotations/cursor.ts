import { z } from 'zod';

import { Problems } from './problems';

/** Opaque page cursor: base64url of the last id of the previous page. */
export const encodeCursor = (id: string): string => Buffer.from(id, 'utf8').toString('base64url');

export const decodeCursor = (cursor: string): string => {
  const id = Buffer.from(cursor, 'base64url').toString('utf8');
  if (!z.uuid().safeParse(id).success) throw Problems.invalidCursor();
  return id;
};
