import { NotFoundException } from '@nestjs/common';

import { Uuid } from '@annophis/contracts';
import { ZodPipe } from '@annophis/service-kit';

export const UuidPipe = new ZodPipe(Uuid);

/** Awaits a lookup and throws 404 when it found nothing. */
export const orNotFound = async <T>(lookup: Promise<T | null>, what: string): Promise<T> => {
  const found = await lookup;
  if (found === null) throw new NotFoundException(`${what} not found`);
  return found;
};
